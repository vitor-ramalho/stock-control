import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { seedFinanceCategories } from '../finance/finance-categories.seed';
import { localDay } from '../recurrence/recurrence-schedule';
import { BackofficeAuditService } from './backoffice-audit.service';
import {
  effectiveModules,
  effectiveSet,
  ModuleSource,
} from './effective-modules';
import { PlanLimits } from './entities/plan.entity';
import { TenantModuleEntitlement } from './entities/tenant-module.entity';
import { TenantSubscription } from './entities/tenant-subscription.entity';
import {
  assertToggleAllowed,
  isModuleKey,
  ModuleKey,
  MODULE_DEPENDENCIES,
  MODULE_KEYS,
} from './module-keys';
import {
  SubscriptionAccess,
  subscriptionAccess,
  SubStatus,
} from './subscription-access';

const CACHE_TTL_MS = 30_000;

export interface TenantState {
  effective: Set<ModuleKey>;
  sources: Map<ModuleKey, ModuleSource>;
  overrides: Map<ModuleKey, boolean>;
  planId: string | null;
  planModules: ModuleKey[];
  limits: Partial<PlanLimits>;
  /** null = tenant has no subscription row (legado semantics, full access). */
  status: SubStatus | null;
  trialEndsAt: string | null;
}

export type LimitName = keyof PlanLimits;

export interface Usage {
  users: number;
  openCashRegisters: number;
}

@Injectable()
export class EntitlementsService {
  // shortcut: per-process cache; a toggle on another instance is seen after <=30s. Move to Redis if scaled out.
  private readonly cache = new Map<
    string,
    { at: number; state: TenantState }
  >();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: BackofficeAuditService,
  ) {}

  invalidate(tenantId: string) {
    this.cache.delete(tenantId);
  }

  /** A plan update affects N tenants. */
  invalidateAll() {
    this.cache.clear();
  }

  async isEnabled(tenantId: string, module: ModuleKey): Promise<boolean> {
    return (await this.state(tenantId)).effective.has(module);
  }

  /** Access level, computed on read from the America/Sao_Paulo day (never cached). */
  async access(tenantId: string): Promise<SubscriptionAccess> {
    const s = await this.state(tenantId);
    return accessOf(s);
  }

  async state(tenantId: string): Promise<TenantState> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.state;
    const state = await this.loadState(tenantId);
    this.cache.set(tenantId, { at: Date.now(), state });
    return state;
  }

  /** Uncached read; pass `manager` to see the caller's uncommitted writes. */
  async loadState(
    tenantId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<TenantState> {
    const sub = await manager.findOne(TenantSubscription, {
      where: { tenantId },
      relations: { plan: true },
    });
    const rows = await manager.find(TenantModuleEntitlement, {
      where: { tenantId },
    });
    const overrides = new Map<ModuleKey, boolean>();
    for (const r of rows)
      if (isModuleKey(r.module)) overrides.set(r.module, r.enabled);
    const planModules = (sub?.plan.modules ?? []).filter(isModuleKey);
    const sources = effectiveModules(
      planModules,
      [...overrides].map(([module, enabled]) => ({ module, enabled })),
    );
    return {
      effective: effectiveSet(sources),
      sources,
      overrides,
      planId: sub?.planId ?? null,
      planModules,
      limits: sub?.plan.limits ?? {},
      status: sub?.status ?? null,
      trialEndsAt: sub?.trialEndsAt ?? null,
    };
  }

  async list(tenantId: string) {
    const s = await this.state(tenantId);
    return MODULE_KEYS.map((module) => ({
      module,
      enabled: s.effective.has(module),
      requires: MODULE_DEPENDENCIES[module] ?? [],
      dependents: MODULE_KEYS.filter((m) =>
        MODULE_DEPENDENCIES[m]?.includes(module),
      ),
      source: s.sources.get(module) ?? 'off',
    }));
  }

  /** Backoffice view: `list` plus the raw override (null = follows the plan). */
  async listWithOverrides(tenantId: string) {
    const s = await this.state(tenantId);
    return (await this.list(tenantId)).map((m) => ({
      ...m,
      override: s.overrides.get(m.module) ?? null,
    }));
  }

  /** New tenants start on Essencial in trial (not yet activated: trialEndsAt null); no module rows. */
  async startOnEssencial(tenantId: string) {
    await this.dataSource.query(
      `INSERT INTO tenant_subscriptions ("tenantId","planId","status")
       SELECT $1, id, 'trial' FROM plans WHERE slug = 'essencial'
       ON CONFLICT ("tenantId") DO NOTHING`,
      [tenantId],
    );
    this.invalidate(tenantId);
  }

  /** `enabled: null` = "Seguir plano": the override row is deleted. */
  async set(
    actorUserId: string,
    tenantId: string,
    module: ModuleKey,
    enabled: boolean | null,
  ) {
    try {
      await this.dataSource.transaction(async (manager) => {
        const before = await this.loadState(tenantId, manager);
        if (enabled !== null) {
          assertToggleAllowed(before.effective, module, enabled);
          await manager
            .getRepository(TenantModuleEntitlement)
            .save({ tenantId, module, enabled, updatedBy: actorUserId });
        } else {
          await manager
            .getRepository(TenantModuleEntitlement)
            .delete({ tenantId, module });
        }
        await this.seedIfFinanceiroGained(manager, tenantId, before.effective);
        await this.audit.record(
          actorUserId,
          tenantId,
          'module.set',
          {
            module,
            enabled,
            before: before.overrides.get(module) ?? null,
            after: enabled,
          },
          manager,
        );
      });
    } finally {
      this.invalidate(tenantId);
    }
    return this.listWithOverrides(tenantId);
  }

  /** D10: financeiro may become effective through a plan or subscription change, not only `set`. Idempotent. */
  async seedIfFinanceiroGained(
    manager: EntityManager,
    tenantId: string,
    before: ReadonlySet<ModuleKey>,
  ) {
    if (before.has(ModuleKey.FINANCEIRO)) return;
    const after = await this.loadState(tenantId, manager);
    if (after.effective.has(ModuleKey.FINANCEIRO)) {
      await seedFinanceCategories(manager, tenantId);
    }
  }

  /** Active non-superadmin users and OPEN registers: what the plan limits count. */
  async usage(
    tenantId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Usage> {
    const [row]: { users: number; registers: number }[] = await manager.query(
      `SELECT
         (SELECT count(*)::int FROM users WHERE "tenantId" = $1 AND "isActive" = true AND role <> 'superadmin') AS users,
         (SELECT count(*)::int FROM cash_registers WHERE "tenantId" = $1 AND status = 'open') AS registers`,
      [tenantId],
    );
    return { users: row.users, openCashRegisters: row.registers };
  }

  /** Call before creating or reactivating a non-superadmin user. */
  async assertCanAddUser(
    tenantId: string,
    manager: EntityManager = this.dataSource.manager,
  ) {
    await this.assertLimit(
      tenantId,
      'maxUsers',
      (await this.usage(tenantId, manager)).users,
    );
  }

  /**
   * Runs `fn` in a transaction holding the tenant row lock, after the user-limit check: concurrent
   * creates/reactivations serialize, so the count and the write are atomic (same pattern as open registers).
   */
  withUserSlot<T>(
    tenantId: string,
    fn: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(`SELECT id FROM tenants WHERE id = $1 FOR UPDATE`, [
        tenantId,
      ]);
      await this.assertCanAddUser(tenantId, manager);
      return fn(manager);
    });
  }

  /** 403 PLAN_LIMIT_REACHED when `current` has already reached the plan limit (null/absent = ilimitado). */
  async assertLimit(tenantId: string, limit: LimitName, current: number) {
    const max = (await this.state(tenantId)).limits[limit];
    if (max === null || max === undefined || current < max) return;
    throw new ForbiddenException({
      code: 'PLAN_LIMIT_REACHED',
      limit,
      max,
      current,
      message:
        limit === 'maxUsers'
          ? `Seu plano permite ${max} usuário(s)`
          : `Seu plano permite ${max} caixa(s) aberto(s) ao mesmo tempo`,
    });
  }
}

export function accessOf(s: TenantState): SubscriptionAccess {
  return s.status
    ? subscriptionAccess(
        { status: s.status, trialEndsAt: s.trialEndsAt },
        localDay(new Date()).date,
      )
    : { state: 'ativo', access: 'full', daysLeft: null, graceDaysLeft: null };
}
