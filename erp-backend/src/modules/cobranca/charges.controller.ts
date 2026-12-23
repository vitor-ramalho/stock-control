import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleGuard } from '../entitlements/module.guard';
import { ModuleKey } from '../entitlements/module-keys';
import { RequiresModule } from '../entitlements/requires-module.decorator';
import { UserRole } from '../users/entities/user.entity';
import { ChargeSettingsService } from './charge-settings.service';
import { ChargeRemindersService } from './charge-reminders.service';
import { ChargesService } from './charges.service';
import {
  ChargePaymentDto,
  CreateChargeDto,
  ListChargesDto,
  ReminderDto,
  UpsertChargeSettingsDto,
} from './dto/cobranca.dto';
import { AllowWhenRestricted } from '../entitlements/allow-when-restricted.decorator';

interface AuthUserPayload {
  userId: string;
}

@Controller('charges')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
@RequiresModule(ModuleKey.COBRANCA)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
export class ChargesController {
  constructor(
    private readonly charges: ChargesService,
    private readonly settings: ChargeSettingsService,
    private readonly reminders: ChargeRemindersService,
  ) {}

  @Get('settings')
  getSettings(@TenantId() tenantId: string) {
    return this.settings.get(tenantId);
  }

  @Put('settings')
  @Roles(UserRole.ADMIN)
  putSettings(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Body() dto: UpsertChargeSettingsDto,
  ) {
    return this.settings.upsert(tenantId, user.userId, dto);
  }

  @Get('reminders/today')
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER)
  remindersToday(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
  ) {
    return this.reminders.today(tenantId, user.userId);
  }

  @Get('overdue')
  overdue(@TenantId() tenantId: string) {
    return this.reminders.overdue(tenantId);
  }

  @Post(':id/reminders')
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER)
  remind(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReminderDto,
  ) {
    return this.reminders.record(tenantId, user.userId, id, dto.offset);
  }

  @Post()
  create(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Body() dto: CreateChargeDto,
  ) {
    return this.charges.create(tenantId, user.userId, dto.titleId);
  }

  @Get()
  list(@TenantId() tenantId: string, @Query() q: ListChargesDto) {
    return this.charges.list(tenantId, q);
  }

  @Get('by-title/:titleId')
  byTitle(
    @TenantId() tenantId: string,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ) {
    // null => 200 with an empty body (contract: ChargeView | null).
    return this.charges.byTitle(tenantId, titleId);
  }

  @AllowWhenRestricted()
  @Post(':id/payments')
  pay(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChargePaymentDto,
  ) {
    return this.charges.pay(tenantId, user.userId, id, dto);
  }

  @Post(':id/cancel')
  cancel(@TenantId() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.charges.cancel(tenantId, id);
  }

  @Post(':id/regenerate')
  regenerate(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.charges.regenerate(tenantId, id);
  }
}
