import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleGuard } from '../entitlements/module.guard';
import { RequiresModule } from '../entitlements/requires-module.decorator';
import { ModuleKey } from '../entitlements/module-keys';
import { Roles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/entities/user.entity';
import { FinanceReportsService } from './finance-reports.service';
import { FinanceService } from './finance.service';
import {
  CashFlowQueryDto,
  CreateCategoryDto,
  CreateTitleDto,
  DreQueryDto,
  ListCategoriesDto,
  ListTitlesDto,
  SettleDto,
  UpdateCategoryDto,
  UpdateTitleDto,
} from './dto/finance.dto';
import { AllowWhenRestricted } from '../entitlements/allow-when-restricted.decorator';

interface AuthUserPayload {
  userId: string;
}

@Controller('finance')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
@RequiresModule(ModuleKey.FINANCEIRO)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly reports: FinanceReportsService,
  ) {}

  // ---------- categories ----------

  @Get('categories')
  listCategories(@TenantId() tenantId: string, @Query() q: ListCategoriesDto) {
    return this.finance.listCategories(tenantId, q);
  }

  @Post('categories')
  createCategory(@TenantId() tenantId: string, @Body() dto: CreateCategoryDto) {
    return this.finance.createCategory(tenantId, dto);
  }

  @Patch('categories/:id')
  updateCategory(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.finance.updateCategory(tenantId, id, dto);
  }

  @Delete('categories/:id')
  deleteCategory(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.finance.deleteCategory(tenantId, id);
  }

  // ---------- titles ----------

  @Get('titles')
  listTitles(@TenantId() tenantId: string, @Query() q: ListTitlesDto) {
    return this.finance.listTitles(tenantId, q);
  }

  // declared before ':id' so "preview" is never parsed as an id
  @Post('titles/preview')
  preview(@Body() dto: CreateTitleDto) {
    return this.finance.previewTitles(dto);
  }

  @Get('titles/:id')
  getTitle(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.finance.getTitle(tenantId, id);
  }

  @Post('titles')
  createTitles(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Body() dto: CreateTitleDto,
  ) {
    return this.finance.createTitles(tenantId, dto, user.userId);
  }

  @Patch('titles/:id')
  updateTitle(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTitleDto,
  ) {
    return this.finance.updateTitle(tenantId, id, dto);
  }

  @Post('titles/:id/cancel')
  cancelTitle(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.finance.cancelTitle(tenantId, id);
  }

  // ---------- payments ----------

  /** HTTP mirror of settle(): source is forced to manual, no externalRef. */
  @AllowWhenRestricted('receivable-title')
  @Post('titles/:id/payments')
  settle(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { idempotencyKey, ...dto }: SettleDto,
  ) {
    return this.finance.settle(
      tenantId,
      id,
      {
        ...dto,
        source: 'manual',
        externalRef: idempotencyKey ? `ui:${idempotencyKey}` : null,
      },
      user.userId,
    );
  }

  @Delete('titles/:id/payments/:paymentId')
  reverse(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ) {
    return this.finance.reversePayment(tenantId, id, paymentId, user.userId);
  }

  // ---------- reports ----------

  @Get('cash-flow')
  cashFlow(@TenantId() tenantId: string, @Query() q: CashFlowQueryDto) {
    return this.reports.cashFlow(tenantId, q.from, q.to, q.groupBy);
  }

  @Get('dre')
  dre(@TenantId() tenantId: string, @Query() q: DreQueryDto) {
    return this.reports.dre(tenantId, q.month);
  }

  @Get('summary')
  summary(@TenantId() tenantId: string) {
    return this.reports.summary(tenantId);
  }
}
