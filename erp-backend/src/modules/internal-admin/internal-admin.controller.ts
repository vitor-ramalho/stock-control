import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Response } from 'express';
import { validationMessages } from '../../common/validation-messages';
import { BackofficeService } from '../backoffice/backoffice.service';
import { CreateTenantUserDto } from '../backoffice/dto/create-tenant-user.dto';
import { SetModuleDto } from '../backoffice/dto/set-module.dto';
import { UpdateTenantUserDto } from '../backoffice/dto/update-tenant-user.dto';
import { SOFTV_ADMIN_ACTOR_ID } from '../entitlements/admin-actor-context';
import { BackofficeAuditService } from '../entitlements/backoffice-audit.service';
import { SetSubscriptionDto } from '../entitlements/dto/subscription.dto';
import { CreatePlanDto, UpdatePlanDto } from '../entitlements/dto/plan.dto';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { isModuleKey } from '../entitlements/module-keys';
import { PlansService } from '../entitlements/plans.service';
import { SubscriptionService } from '../entitlements/subscription.service';
import { RecoverStuckEmissionsDto } from '../fiscal-documents/dto/recover-stuck-emissions.dto';
import { FiscalDocumentsService } from '../fiscal-documents/fiscal-documents.service';
import { IntegrationKeysService } from '../integrations/integration-keys.service';
import { InternalProgramDto } from '../loyalty/dto/loyalty.dto';
import { LoyaltyProgram } from '../loyalty/entities/loyalty-program.entity';
import { qrPdf, qrPng, qrScanUrl } from '../loyalty/loyalty-qr-print';
import {
  LoyaltyService,
  programNotConfigured,
} from '../loyalty/loyalty.service';
import { NfseService } from '../nfse/nfse.service';
import { AdminActorInterceptor } from './admin-actor.interceptor';
import {
  ApproveTenantDto,
  ListTenantsQuery,
  SuspendTenantDto,
  UserStatusDto,
} from './dto/internal-admin.dto';
import { InternalAdminErrorFilter } from './internal-admin-error.filter';
import { InternalAdminService } from './internal-admin.service';
import { InternalTokenGuard } from './internal-token.guard';

// CONTRACT v1.1: a malformed tenant id is a tenant that does not exist (404 TENANT_NOT_FOUND, not 400).
const Id = () =>
  Param(
    'id',
    new ParseUUIDPipe({
      exceptionFactory: () =>
        new NotFoundException({
          code: 'TENANT_NOT_FOUND',
          message: 'Empresa não encontrada',
        }),
    }),
  );
const PlanId = () => Param('id', ParseUUIDPipe); // plans: unchanged (400 on a malformed id)
// v1.2: a malformed document id is just a document that does not exist.
const DocumentId = () =>
  Param(
    'documentId',
    new ParseUUIDPipe({
      exceptionFactory: () =>
        new NotFoundException('Documento fiscal não encontrado'),
    }),
  );
const actor = SOFTV_ADMIN_ACTOR_ID; // the person is stamped by AdminActorInterceptor (audit actorEmail)

/**
 * softv-admin → Caixa (CONTRACT.md, backoffice-unificado). Reached only over the Docker `edge` network
 * (Caddy answers 404 for /internal/* on public domains). No JwtAuthGuard: there is no global auth guard,
 * and the global SubscriptionAccessInterceptor is a no-op without req.user. Same bodies/answers as /backoffice.
 */
@Controller('internal/admin/v1')
@UseGuards(InternalTokenGuard)
@UseInterceptors(AdminActorInterceptor)
@UseFilters(InternalAdminErrorFilter)
export class InternalAdminController {
  constructor(
    private readonly admin: InternalAdminService,
    private readonly backoffice: BackofficeService,
    private readonly subscriptions: SubscriptionService,
    private readonly entitlements: EntitlementsService,
    private readonly plans: PlansService,
    private readonly integrationKeys: IntegrationKeysService,
    private readonly nfse: NfseService,
    private readonly audit: BackofficeAuditService,
    private readonly fiscal: FiscalDocumentsService,
    private readonly loyalty: LoyaltyService,
  ) {}

  /** CONTRACT backoffice v1.3: the program as the admin edits it; the qrKey never leaves. */
  private async loyaltyProgram(id: string) {
    await this.admin.ensureTenant(id);
    const [program, slug] = await Promise.all([
      this.loyalty.getProgram(id),
      this.loyalty.tenantSlug(id),
    ]);
    return { program: program ? programView(program) : null, slug };
  }

  /** Printed-QR data, 404 PROGRAM_NOT_CONFIGURED before the first PUT. */
  private async qrSource(id: string) {
    await this.admin.ensureTenant(id);
    const [program, tenant] = await Promise.all([
      this.loyalty.programWithQrKey(id),
      this.loyalty.tenantInfo(id),
    ]);
    if (!program || !tenant?.slug) throw programNotConfigured();
    const { slug } = tenant;
    return { program, slug, url: qrScanUrl(slug, program.qrKey), tenant };
  }

  @Get('health')
  health() {
    return {
      ok: true,
      product: 'caixa',
      version: process.env.APP_VERSION || 'dev',
    };
  }

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  @Get('tenants')
  list(@Query() query: ListTenantsQuery) {
    return this.admin.list(query);
  }

  @Get('tenants/:id')
  detail(@Id() id: string) {
    return this.admin.detail(id);
  }

  @Post('tenants/:id/approve')
  @HttpCode(200)
  approve(@Id() id: string, @Body() dto: ApproveTenantDto) {
    return this.admin.transition(id, 'approve', { approve: dto });
  }

  @Post('tenants/:id/suspend')
  @HttpCode(200)
  suspend(@Id() id: string, @Body() dto: SuspendTenantDto) {
    return this.admin.transition(id, 'suspend', { reason: dto.reason });
  }

  @Post('tenants/:id/reactivate')
  @HttpCode(200)
  reactivate(@Id() id: string) {
    return this.admin.transition(id, 'reactivate');
  }

  @Get('tenants/:id/subscription')
  async getSubscription(@Id() id: string) {
    await this.admin.ensureTenant(id);
    return this.subscriptions.get(id);
  }

  @Put('tenants/:id/subscription')
  async setSubscription(@Id() id: string, @Body() dto: SetSubscriptionDto) {
    await this.admin.ensureTenant(id);
    return this.subscriptions.set(actor, id, dto);
  }

  @Get('tenants/:id/modules')
  async modules(@Id() id: string) {
    await this.admin.ensureTenant(id);
    return this.entitlements.listWithOverrides(id);
  }

  @Put('tenants/:id/modules/:module')
  async setModule(
    @Id() id: string,
    @Param('module') module: string,
    @Body() dto: SetModuleDto,
  ) {
    if (!isModuleKey(module)) {
      throw new BadRequestException({
        code: 'UNKNOWN_MODULE',
        message: `Módulo desconhecido: ${module}`,
      });
    }
    await this.admin.ensureTenant(id);
    return this.entitlements.set(actor, id, module, dto.enabled);
  }

  @Get('loyalty/overview')
  loyaltyOverview() {
    return this.admin.loyaltyOverview();
  }

  @Get('tenants/:id/loyalty/summary')
  loyaltySummary(@Id() id: string) {
    return this.admin.loyaltySummary(id);
  }

  @Get('tenants/:id/loyalty/program')
  getLoyaltyProgram(@Id() id: string) {
    return this.loyaltyProgram(id);
  }

  @Put('tenants/:id/loyalty/program')
  async putLoyaltyProgram(@Id() id: string, @Body() body: object) {
    await this.admin.ensureTenant(id);
    const dto = await validateProgram(body);
    await this.loyalty.upsertProgram(id, dto);
    return this.loyaltyProgram(id);
  }

  @Post('tenants/:id/loyalty/program/rotate-qr')
  @HttpCode(200)
  async rotateQr(@Id() id: string) {
    await this.admin.ensureTenant(id);
    return this.loyalty.rotateQr(id);
  }

  @Get('tenants/:id/loyalty/program/qr.png')
  async qrPng(@Id() id: string, @Res() res: Response) {
    const { slug, url } = await this.qrSource(id);
    res
      .set('Content-Type', 'image/png')
      .set('Content-Disposition', `attachment; filename="qr-${slug}.png"`)
      .set('Cache-Control', 'no-store')
      .send(await qrPng(url));
  }

  @Get('tenants/:id/loyalty/program/qr.pdf')
  async qrPdf(@Id() id: string, @Res() res: Response) {
    const { program, slug, url, tenant } = await this.qrSource(id);
    res
      .set('Content-Type', 'application/pdf')
      .set('Content-Disposition', `attachment; filename="qr-${slug}.pdf"`)
      .set('Cache-Control', 'no-store')
      .send(
        qrPdf({
          url,
          programName: program.name,
          tenantName: tenant.name,
          color: program.color,
        }),
      );
  }

  @Get('tenants/:id/users')
  async users(@Id() id: string) {
    await this.admin.ensureTenant(id);
    return this.backoffice.findTenantUsers(id);
  }

  @Post('tenants/:id/users')
  async createUser(@Id() id: string, @Body() dto: CreateTenantUserDto) {
    await this.admin.ensureTenant(id);
    return this.backoffice.createTenantUser(id, dto, actor);
  }

  @Patch('tenants/:id/users/:userId')
  async updateUser(
    @Id() id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateTenantUserDto,
  ) {
    await this.admin.ensureTenant(id);
    return this.backoffice.updateTenantUser(id, userId, dto, actor);
  }

  @Patch('tenants/:id/users/:userId/status')
  async updateUserStatus(
    @Id() id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UserStatusDto,
  ) {
    await this.admin.ensureTenant(id);
    return this.backoffice.updateTenantUserStatus(
      id,
      userId,
      dto.isActive,
      actor,
    );
  }

  /** IntegrationKeysService.list selects public columns only: prefix, never the key or its hash. */
  @Get('tenants/:id/integration-keys')
  async integrationKeysList(@Id() id: string) {
    await this.admin.ensureTenant(id);
    return this.integrationKeys.list(id);
  }

  @Get('tenants/:id/nfse-readiness')
  async nfseReadiness(@Id() id: string) {
    await this.admin.ensureTenant(id);
    return this.nfse.readinessOrMissingEstablishment(id);
  }

  @Get('tenants/:id/audit')
  async tenantAudit(
    @Id() id: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    await this.admin.ensureTenant(id);
    return this.audit.list(id, Number(page) || 1, Number(pageSize) || 20);
  }

  @Get('tenants/:id/fiscal/documents')
  async fiscalDocuments(@Id() id: string, @Query('limit') limit?: string) {
    await this.admin.ensureTenant(id);
    return this.fiscal.listDocuments(id, limit ? Number(limit) : 20);
  }

  @Get('tenants/:id/fiscal/queue/pending')
  async fiscalQueue(@Id() id: string) {
    await this.admin.ensureTenant(id);
    return this.fiscal.listPendingQueue(id);
  }

  @Get('tenants/:id/fiscal/documents/:documentId/xml')
  async fiscalXml(
    @Id() id: string,
    @DocumentId() documentId: string,
    @Res() res: Response,
  ) {
    await this.admin.ensureTenant(id);
    const { xml, fileName } = await this.fiscal.getAuthorizedXmlDownload(
      id,
      documentId,
    );
    res
      .set('Content-Type', 'application/xml; charset=utf-8')
      .set('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(xml);
  }

  @Get('tenants/:id/fiscal/documents/:documentId/danfe')
  async fiscalDanfe(
    @Id() id: string,
    @DocumentId() documentId: string,
    @Res() res: Response,
  ) {
    await this.admin.ensureTenant(id);
    const { html } = await this.fiscal.getDanfeHtml(id, documentId);
    res.set('Content-Type', 'text/html; charset=utf-8').send(html);
  }

  /** userId null: the admin is no Caixa user (state-history FK); the person goes to backoffice audit. */
  @Post('tenants/:id/fiscal/recovery/stuck-emissions')
  async recoverStuckEmissions(
    @Id() id: string,
    @Body() dto: RecoverStuckEmissionsDto,
  ) {
    await this.admin.ensureTenant(id);
    const result = await this.fiscal.recoverStuckEmissions(id, null, dto);
    if (!result.dryRun) {
      await this.audit.record(actor, id, 'fiscal.recover_stuck_emissions', {
        documentsRecovered: result.documentsRecovered,
        queueItemsReset: result.queueItemsReset,
      });
    }
    return result;
  }

  @Get('plans')
  listPlans() {
    return this.plans.list();
  }

  @Post('plans')
  createPlan(@Body() dto: CreatePlanDto) {
    return this.plans.create(actor, dto);
  }

  @Patch('plans/:id')
  updatePlan(@PlanId() id: string, @Body() dto: UpdatePlanDto) {
    return this.plans.update(actor, id, dto);
  }

  @Delete('plans/:id')
  @HttpCode(204)
  removePlan(@PlanId() id: string) {
    return this.plans.remove(actor, id);
  }
}

function programView(p: LoyaltyProgram) {
  return {
    name: p.name,
    logoUrl: p.logoUrl,
    color: p.color,
    ruleType: p.ruleType,
    amountPerPointCents: p.amountPerPointCents,
    goal: p.goal,
    rewardDescription: p.rewardDescription,
    redeemMode: p.redeemMode,
    lat: p.lat,
    lng: p.lng,
    radiusM: p.radiusM,
    cooldownHours: p.cooldownHours,
    locationCheck: p.locationCheck,
    updatedAt: p.updatedAt,
  };
}

/**
 * CONTRACT backoffice v1.3 answers 400 VALIDATION_ERROR here (other routes keep BAD_REQUEST), so the
 * body is typed `object` (the global pipe skips it) and validated with the same whitelist rules.
 */
async function validateProgram(body: object): Promise<InternalProgramDto> {
  const dto = plainToInstance(InternalProgramDto, body);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: validationMessages(errors),
    });
  }
  return dto;
}
