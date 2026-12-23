import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  BadRequestException,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BackofficeAuditService } from '../entitlements/backoffice-audit.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { isModuleKey } from '../entitlements/module-keys';
import { SetModuleDto } from './dto/set-module.dto';
import {
  SetSubscriptionDto,
  UpdateTenantStatusDto,
} from '../entitlements/dto/subscription.dto';
import { SubscriptionService } from '../entitlements/subscription.service';
import { NfseService } from '../nfse/nfse.service';
import { IntegrationKeysService } from '../integrations/integration-keys.service';
import { BackofficeService } from './backoffice.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/entities/user.entity';
import { CreateTenantUserDto } from './dto/create-tenant-user.dto';
import { UpdateTenantUserDto } from './dto/update-tenant-user.dto';

@Controller('backoffice')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPERADMIN)
export class BackofficeController {
  constructor(
    private readonly backofficeService: BackofficeService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: BackofficeAuditService,
    private readonly integrationKeys: IntegrationKeysService,
    private readonly nfse: NfseService,
    private readonly subscriptions: SubscriptionService,
  ) {}

  @Get('tenants')
  findAllTenants(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
  ) {
    return this.backofficeService.findAllTenants(
      Number(page) || 1,
      Number(pageSize) || 20,
      search,
    );
  }

  @Get('tenants/:id')
  findOneTenant(@Param('id') id: string) {
    return this.backofficeService.findOneTenant(id);
  }

  @Get('tenants/:id/users')
  findTenantUsers(@Param('id') id: string) {
    return this.backofficeService.findTenantUsers(id);
  }

  @Post('tenants/:id/users')
  createTenantUser(
    @Param('id') id: string,
    @Body() createTenantUserDto: CreateTenantUserDto,
    @CurrentUser() actor: { userId: string },
  ) {
    return this.backofficeService.createTenantUser(
      id,
      createTenantUserDto,
      actor.userId,
    );
  }

  @Patch('tenants/:tenantId/users/:userId')
  updateTenantUser(
    @Param('tenantId') tenantId: string,
    @Param('userId') userId: string,
    @Body() updateTenantUserDto: UpdateTenantUserDto,
    @CurrentUser() actor: { userId: string },
  ) {
    return this.backofficeService.updateTenantUser(
      tenantId,
      userId,
      updateTenantUserDto,
      actor.userId,
    );
  }

  @Patch('tenants/:tenantId/users/:userId/status')
  updateTenantUserStatus(
    @Param('tenantId') tenantId: string,
    @Param('userId') userId: string,
    @Body() updateDto: { isActive: boolean },
    @CurrentUser() actor: { userId: string },
  ) {
    return this.backofficeService.updateTenantUserStatus(
      tenantId,
      userId,
      updateDto.isActive,
      actor.userId,
    );
  }

  @Patch('tenants/:id/status')
  updateTenantStatus(
    @Param('id') id: string,
    @Body() updateDto: UpdateTenantStatusDto,
    @CurrentUser() actor: { userId: string },
  ) {
    return this.backofficeService.updateTenantStatus(id, updateDto, actor.userId);
  }

  @Get('tenants/:id/subscription')
  async getSubscription(@Param('id') id: string) {
    await this.backofficeService.ensureTenantExists(id);
    return this.subscriptions.get(id);
  }

  @Put('tenants/:id/subscription')
  async setSubscription(
    @Param('id') id: string,
    @Body() dto: SetSubscriptionDto,
    @CurrentUser() actor: { userId: string },
  ) {
    await this.backofficeService.ensureTenantExists(id);
    return this.subscriptions.set(actor.userId, id, dto);
  }

  @Get('tenants/:id/modules')
  async listTenantModules(@Param('id') id: string) {
    await this.backofficeService.ensureTenantExists(id);
    return this.entitlements.listWithOverrides(id);
  }

  @Put('tenants/:id/modules/:module')
  async setTenantModule(
    @Param('id') id: string,
    @Param('module') module: string,
    @Body() dto: SetModuleDto,
    @CurrentUser() actor: { userId: string },
  ) {
    if (!isModuleKey(module)) {
      throw new BadRequestException(`Módulo desconhecido: ${module}`);
    }
    await this.backofficeService.ensureTenantExists(id);
    return this.entitlements.set(actor.userId, id, module, dto.enabled);
  }

  @Get('tenants/:id/integration-keys')
  async listIntegrationKeys(@Param('id') id: string) {
    await this.backofficeService.ensureTenantExists(id);
    return this.integrationKeys.list(id);
  }

  @Get('tenants/:id/nfse-readiness')
  async nfseReadiness(@Param('id') id: string) {
    await this.backofficeService.ensureTenantExists(id);
    try {
      return await this.nfse.readiness(id);
    } catch (e) {
      if (!(e instanceof UnprocessableEntityException)) throw e;
      return {
        ready: false,
        checks: [
          {
            key: 'establishment',
            label: 'Estabelecimento fiscal',
            ok: false,
            blocking: true,
            detail: e.message,
          },
        ],
      };
    }
  }

  @Get('tenants/:id/audit')
  async tenantAudit(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    await this.backofficeService.ensureTenantExists(id);
    return this.audit.list(id, Number(page) || 1, Number(pageSize) || 20);
  }
}
