import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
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
import { CreateKeyDto } from './dto/inbound-order.dto';
import { IntegrationKeysService } from './integration-keys.service';

@Controller('integrations/keys')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
// Agendador → Caixa OS, and/or Agendador → Fidelidade points (CONTRACT §2): same key.
@RequiresModule([ModuleKey.INTEGRACAO_AGENDADOR, ModuleKey.FIDELIDADE])
@Roles(UserRole.ADMIN)
export class IntegrationKeysController {
  constructor(private readonly keys: IntegrationKeysService) {}

  @Post()
  create(
    @TenantId() tenantId: string,
    @CurrentUser() user: { userId: string },
    @Body() dto: CreateKeyDto,
  ) {
    return this.keys.create(tenantId, user.userId, dto.name);
  }

  @Get()
  list(@TenantId() tenantId: string) {
    return this.keys.list(tenantId);
  }

  @Delete(':id')
  @HttpCode(204)
  revoke(
    @TenantId() tenantId: string,
    @CurrentUser() user: { userId: string },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.keys.revoke(tenantId, user.userId, id);
  }
}
