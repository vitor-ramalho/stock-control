import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { addDays } from '../finance/finance-schedule';
import { localDay } from '../recurrence/recurrence-schedule';
import { BackofficeAuditService } from './backoffice-audit.service';
import { SetSubscriptionDto } from './dto/subscription.dto';
import {
  accessOf,
  EntitlementsService,
  LimitName,
  Usage,
} from './entitlements.service';
import { Plan } from './entities/plan.entity';
import { TenantSubscription } from './entities/tenant-subscription.entity';
import { subscriptionAccess } from './subscription-access';
import { toPlanView } from './plans.service';
import { suggestPlans } from './upsell';

export const DEFAULT_TRIAL_DAYS = 14;

@Injectable()
export class SubscriptionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: BackofficeAuditService,
    private readonly entitlements: EntitlementsService,
    private readonly config: ConfigService,
  ) {}

  /** GET /me/access: any role; no prices. */
  async meAccess(tenantId: string) {
    return (await this.accessContext(tenantId)).access;
  }

  private async accessContext(tenantId: string) {
    const [state, [tenant], plans] = await Promise.all([
      this.entitlements.state(tenantId),
      this.dataSource.query<{ name: string }[]>(
        `SELECT name FROM tenants WHERE id = $1`,
        [tenantId],
      ),
      this.dataSource.getRepository(Plan).find(),
    ]);
    const plan =
      plans.find((p) => p.id === state.planId) ??
      plans.find((p) => p.slug === 'legado');
    const {
      state: accessState,
      access: level,
      daysLeft,
      graceDaysLeft,
    } = accessOf(state);
    const digits = (this.config.get<string>('SALES_WHATSAPP') ?? '').replace(
      /\D/g,
      '',
    );
    const access = {
      tenantName: tenant?.name ?? '',
      planName: plan?.name ?? '',
      status: state.status ?? 'ativo',
      state: accessState,
      access: level,
      trialEndsAt: state.trialEndsAt,
      daysLeft,
      graceDaysLeft,
      salesWhatsapp: digits || null,
      suggestions: suggestPlans(plans, state.effective),
    };
    return { access, plan, state };
  }

  /** GET /me/plan: ADMIN only (shows pricing and usage). */
  async mePlan(tenantId: string) {
    const { access, plan, state } = await this.accessContext(tenantId);
    if (!plan) throw new NotFoundException('Plano não encontrado');
    const view = toPlanView(plan);
    const [usage, [fiscal], [{ n: establishments }]] = await Promise.all([
      this.entitlements.usage(tenantId),
      this.dataSource.query<{ nfce: number; nfse: number }[]>(
        // calendar month in America/Sao_Paulo (createdAt is stored as UTC)
        `SELECT count(*) FILTER (WHERE "documentModel" = 'NFCE_65')::int AS nfce,
                count(*) FILTER (WHERE "documentModel" = 'NFSE')::int AS nfse
         FROM fiscal_documents
         WHERE "tenantId" = $1
           AND date_trunc('month', ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')
             = date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')`,
        [tenantId],
      ),
      this.dataSource.query<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM establishments WHERE "tenantId" = $1`,
        [tenantId],
      ),
    ]);
    const bySource = (source: string) =>
      [...state.sources].filter(([, s]) => s === source).map(([m]) => m);
    return {
      ...access,
      plan: view,
      modules: { plano: bySource('plano'), adicionais: bySource('addon') },
      limits: view.limits,
      usage: {
        ...usage,
        nfceMonth: fiscal.nfce,
        nfseMonth: fiscal.nfse,
        establishments,
      },
    };
  }

  async get(tenantId: string) {
    const sub = await this.dataSource
      .getRepository(TenantSubscription)
      .findOne({
        where: { tenantId },
        relations: { plan: true },
      });
    if (!sub) throw new NotFoundException('Assinatura não encontrada');
    return this.view(sub, await this.entitlements.usage(tenantId));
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
    const warnings = (Object.keys(view.limits) as LimitName[]).flatMap(
      (limit) => {
        const max = view.limits[limit];
        const current =
          limit === 'maxUsers'
            ? view.usage.users
            : view.usage.openCashRegisters;
        return max !== null && current > max ? [{ limit, max, current }] : [];
      },
    );
    return { ...view, warnings };
  }

  /** Backoffice activation: plan + trial of `trialDays` counting today (trialEndsAt = today + N - 1, SP). */
  async activateTrial(
    actorUserId: string,
    tenantId: string,
    planId: string,
    trialDays = DEFAULT_TRIAL_DAYS,
  ) {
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
    next: Pick<
      TenantSubscription,
      'planId' | 'status' | 'trialEndsAt' | 'billingDay' | 'notes'
    >,
  ) {
    if (
      next.trialEndsAt &&
      Number.isNaN(Date.parse(`${next.trialEndsAt}T00:00:00Z`))
    ) {
      throw new BadRequestException('trialEndsAt inválido');
    }
    try {
      await this.dataSource.transaction(async (manager) => {
        const plan = await manager
          .getRepository(Plan)
          .findOne({ where: { id: next.planId } });
        if (!plan) throw new NotFoundException('Plano não encontrado');
        const repo = manager.getRepository(TenantSubscription);
        const before = await repo.findOne({
          where: { tenantId },
          relations: { plan: true },
        });
        const effectiveBefore = (
          await this.entitlements.loadState(tenantId, manager)
        ).effective;
        await repo.save({ tenantId, ...next, updatedBy: actorUserId });
        await this.entitlements.seedIfFinanceiroGained(
          manager,
          tenantId,
          effectiveBefore,
        );
        const snap = (
          s: Pick<
            TenantSubscription,
            'status' | 'trialEndsAt' | 'billingDay' | 'notes'
          >,
          slug: string,
          planId: string,
        ) => ({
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
            before: before
              ? snap(before, before.plan.slug, before.planId)
              : null,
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
      plan: {
        id: plan.id,
        name: plan.name,
        slug: plan.slug,
        isActive: plan.isActive,
      },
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
