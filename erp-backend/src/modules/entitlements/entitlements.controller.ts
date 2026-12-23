import { Controller, Get, UseGuards } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/entities/user.entity';
import { EntitlementsService } from './entitlements.service';
import { SubscriptionService } from './subscription.service';

@Controller('me')
@UseGuards(JwtAuthGuard)
export class EntitlementsController {
  constructor(
    private readonly entitlements: EntitlementsService,
    private readonly subscriptions: SubscriptionService,
  ) {}

  @Get('modules')
  modules(@TenantId() tenantId: string) {
    return this.entitlements.list(tenantId);
  }

  @Get('access')
  access(@TenantId() tenantId: string) {
    return this.subscriptions.meAccess(tenantId);
  }

  @Get('plan')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  plan(@TenantId() tenantId: string) {
    return this.subscriptions.mePlan(tenantId);
  }
}
