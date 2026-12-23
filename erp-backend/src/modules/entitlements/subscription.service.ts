import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { addDays } from '../finance/finance-schedule';
import { localDay } from '../recurrence/recurrence-schedule';
import { BackofficeAuditService } from './backoffice-audit.service';
import { SetSubscriptionDto } from './dto/subscription.dto';
import { EntitlementsService, LimitName } from './entitlements.service';
import { Plan } from './entities/plan.entity';
import { TenantSubscription } from './entities/tenant-subscription.entity';
import { subscriptionAccess } from './subscription-access';
import { toPlanView } from './plans.service';

export const DEFAULT_TRIAL_DAYS = 14;

export interface Usage {
  users: number;
  openCashRegisters: number;
}

@Injectable()
export class SubscriptionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: BackofficeAuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Active non-superadmin users and OPEN registers: what the plan limits count. */
  async usage(tenantId: string, manager: EntityManager = this.dataSource.manager): Promise<Usage> {
    const [row]: { users: number; registers: number }[] = await manager.query(
      `SELECT
         (SELECT count(*)::int FROM users WHERE "tenantId" = $1 AND "isActive" = true AND role <> 'superadmin') AS users,
         (SELECT count(*)::int FROM cash_registers WHERE "tenantId" = $1 AND status = 'open') AS registers`,
      [tenantId],
    );
    return { users: row.users, openCashRegisters: row.registers };
  }

  async get(tenantId: string) {
    const sub = await this.dataSource.getRepository(TenantSubscription).findOne({
      where: { tenantId },
      relations: { plan: true },
    });
    if (!sub) throw new NotFoundException('Assinatura não encontrada');
    return this.view(sub, await this.usage(tenantId));
  }

  async set(actorUserId: string, tenantId: string, dto: SetSubscriptionDto) {
    await this.save(actorUserId, tenantId, {
      planId: dto.planId,
      status: dto.status,
      trialEndsAt: dto.trialEndsAt ?? null,
      billingDay: dto.billingDay ?? null,
      notes: dto.notes ?? null,
    });
    const view = await this.get(tenantId);
    const warnings = (Object.keys(view.limits) as LimitName[]).flatMap((limit) => {
      const max = view.limits[limit];
      const current = limit === 'maxUsers' ? view.usage.users : view.usage.openCashRegisters;
      return max !== null && current > max ? [{ limit, max, current }] : [];
    });
    return { ...view, warnings };
  }

  /** Backoffice activation: plan + trial of `trialDays` counting today (trialEndsAt = today + N - 1, SP). */
  async activateTrial(actorUserId: string, tenantId: string, planId: string, trialDays = DEFAULT_TRIAL_DAYS) {
    const existing = await this.dataSource
      .getRepository(TenantSubscription)
      .findOne({ where: { tenantId } });
    await this.save(actorUserId, tenantId, {
      planId,
      status: 'trial',
      trialEndsAt: addDays(localDay(new Date()).date, trialDays - 1),
      billingDay: existing?.billingDay ?? null,
      notes: existing?.notes ?? null,
    });
  }

  private async save(
    actorUserId: string,
    tenantId: string,
    next: Pick<TenantSubscription, 'planId' | 'status' | 'trialEndsAt' | 'billingDay' | 'notes'>,
  ) {
    if (next.trialEndsAt && Number.isNaN(Date.parse(`${next.trialEndsAt}T00:00:00Z`))) {
      throw new BadRequestException('trialEndsAt inválido');
    }
    try {
      await this.dataSource.transaction(async (manager) => {
        const plan = await manager.getRepository(Plan).findOne({ where: { id: next.planId } });
        if (!plan) throw new NotFoundException('Plano não encontrado');
        const repo = manager.getRepository(TenantSubscription);
        const before = await repo.findOne({ where: { tenantId }, relations: { plan: true } });
        const effectiveBefore = (await this.entitlements.loadState(tenantId, manager)).effective;
        await repo.save({ tenantId, ...next, updatedBy: actorUserId });
        await this.entitlements.seedIfFinanceiroGained(manager, tenantId, effectiveBefore);
        const snap = (s: Pick<TenantSubscription, 'status' | 'trialEndsAt' | 'billingDay' | 'notes'>, slug: string, planId: string) => ({
          planId,
          planSlug: slug,
          status: s.status,
          trialEndsAt: s.trialEndsAt,
          billingDay: s.billingDay,
          notes: s.notes,
        });
        await this.audit.record(
          actorUserId,
          tenantId,
          'subscription.set',
          {
            before: before ? snap(before, before.plan.slug, before.planId) : null,
            after: snap(next, plan.slug, plan.id),
          },
          manager,
        );
      });
    } finally {
      this.entitlements.invalidate(tenantId);
    }
  }

  private view(sub: TenantSubscription, usage: Usage) {
    const plan = toPlanView(sub.plan);
    const { state, access, daysLeft, graceDaysLeft } = subscriptionAccess(
      { status: sub.status, trialEndsAt: sub.trialEndsAt },
      localDay(new Date()).date,
    );
    return {
      planId: sub.planId,
      plan: { id: plan.id, name: plan.name, slug: plan.slug, isActive: plan.isActive },
      status: sub.status,
      trialEndsAt: sub.trialEndsAt,
      billingDay: sub.billingDay,
      notes: sub.notes,
      updatedAt: sub.updatedAt,
      access: { state, access, daysLeft, graceDaysLeft },
      limits: plan.limits,
      usage,
    };
  }
}
