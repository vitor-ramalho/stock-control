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
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleGuard } from '../entitlements/module.guard';
import { RequiresModule } from '../entitlements/requires-module.decorator';
import { ModuleKey } from '../entitlements/module-keys';
import { Roles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/entities/user.entity';
import { ServiceOrdersService } from './service-orders.service';
import {
  BillServiceOrderDto,
  CreateServiceOrderDto,
  ListServiceOrdersDto,
  UpdateServiceOrderDto,
} from './dto/service-order.dto';

interface AuthUserPayload {
  userId: string;
}

const MANAGE = [UserRole.ADMIN, UserRole.MANAGER] as const;
const OPERATE = [
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.CASHIER,
  UserRole.USER,
] as const;

/**
 * Roles: admin/manager create, edit, cancel and bill; cashier/user can read and
 * run the execution flow (start, conclude).
 */
@Controller('service-orders')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
@RequiresModule(ModuleKey.SERVICOS)
export class ServiceOrdersController {
  constructor(private readonly service: ServiceOrdersService) {}

  @Get()
  @Roles(...OPERATE)
  list(@TenantId() tenantId: string, @Query() query: ListServiceOrdersDto) {
    return this.service.list(tenantId, query);
  }

  @Get(':id')
  @Roles(...OPERATE)
  get(@TenantId() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(tenantId, id);
  }

  @Post()
  @Roles(...MANAGE)
  create(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Body() dto: CreateServiceOrderDto,
  ) {
    return this.service.create(tenantId, dto, user.userId);
  }

  @Put(':id')
  @Roles(...MANAGE)
  update(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceOrderDto,
  ) {
    return this.service.update(tenantId, id, dto);
  }

  @Post(':id/start')
  @Roles(...OPERATE)
  start(@TenantId() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.start(tenantId, id);
  }

  @Post(':id/conclude')
  @Roles(...OPERATE)
  conclude(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.conclude(tenantId, id);
  }

  @Post(':id/cancel')
  @Roles(...MANAGE)
  cancel(@TenantId() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancel(tenantId, id);
  }

  @Post(':id/bill')
  @Roles(...MANAGE)
  bill(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BillServiceOrderDto,
  ) {
    return this.service.bill(tenantId, id, dto, user.userId);
  }
}
