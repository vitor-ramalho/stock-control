import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackofficeAuditService } from './backoffice-audit.service';
import { EntitlementsController } from './entitlements.controller';
import { SubscriptionAccessInterceptor } from './subscription-access.interceptor';
import { PlansController } from './plans.controller';
import { SubscriptionService } from './subscription.service';
import { PlansService } from './plans.service';
import { EntitlementsService } from './entitlements.service';
import { BackofficeAuditLog } from './entities/backoffice-audit-log.entity';
import { Plan } from './entities/plan.entity';
import { TenantSubscription } from './entities/tenant-subscription.entity';
import { TenantModuleEntitlement } from './entities/tenant-module.entity';
import { ModuleGuard } from './module.guard';

// Global so any controller can use @UseGuards(ModuleGuard) without importing this module.
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      TenantModuleEntitlement,
      BackofficeAuditLog,
      Plan,
      TenantSubscription,
    ]),
  ],
  controllers: [EntitlementsController, PlansController],
  providers: [
    EntitlementsService,
    PlansService,
    SubscriptionService,
    BackofficeAuditService,
    ModuleGuard,
    { provide: APP_INTERCEPTOR, useClass: SubscriptionAccessInterceptor },
  ],
  exports: [
    EntitlementsService,
    PlansService,
    SubscriptionService,
    BackofficeAuditService,
    ModuleGuard,
  ],
})
export class EntitlementsModule {}
