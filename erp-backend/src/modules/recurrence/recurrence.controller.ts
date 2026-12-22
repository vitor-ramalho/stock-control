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
import { RecurrenceService } from './recurrence.service';
import {
  CreateContractDto,
  ListContractsDto,
  UpdateContractDto,
} from './dto/recurrence.dto';

const MANAGE = [UserRole.ADMIN, UserRole.MANAGER] as const;
const READ = [
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.CASHIER,
  UserRole.USER,
] as const;

@Controller('recurring-contracts')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
@RequiresModule(ModuleKey.RECORRENCIA)
export class RecurrenceController {
  constructor(private readonly service: RecurrenceService) {}

  @Get()
  @Roles(...READ)
  list(@TenantId() tenantId: string, @Query() q: ListContractsDto) {
    return this.service.list(tenantId, q);
  }

  // declared before ':id' routes; POST so no clash with GET :id anyway
  @Post('run-due')
  @Roles(UserRole.ADMIN)
  runDue(@TenantId() tenantId: string) {
    return this.service.runDue(new Date(), tenantId);
  }

  @Get(':id')
  @Roles(...READ)
  get(@TenantId() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(tenantId, id);
  }

  @Post()
  @Roles(...MANAGE)
  create(
    @TenantId() tenantId: string,
    @CurrentUser() user: { userId: string },
    @Body() dto: CreateContractDto,
  ) {
    return this.service.create(tenantId, dto, user.userId);
  }

  @Put(':id')
  @Roles(...MANAGE)
  update(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContractDto,
  ) {
    return this.service.update(tenantId, id, dto);
  }

  @Post(':id/pause')
  @Roles(...MANAGE)
  pause(@TenantId() t: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.pause(t, id);
  }

  @Post(':id/resume')
  @Roles(...MANAGE)
  resume(@TenantId() t: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.resume(t, id);
  }

  @Post(':id/end')
  @Roles(...MANAGE)
  end(@TenantId() t: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.end(t, id);
  }
}
