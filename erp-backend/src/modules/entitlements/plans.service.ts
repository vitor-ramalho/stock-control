import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { BackofficeAuditService } from './backoffice-audit.service';
import { CreatePlanDto, UpdatePlanDto } from './dto/plan.dto';
import { Plan, PlanLimits } from './entities/plan.entity';
import { TenantSubscription } from './entities/tenant-subscription.entity';
import { EntitlementsService } from './entitlements.service';
import { isModuleKey, MODULE_DEPENDENCIES, ModuleKey } from './module-keys';

export interface PlanView {
  id: string;
  slug: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  annualPriceCents: number | null;
  modules: ModuleKey[];
  limits: PlanLimits;
  isActive: boolean;
  sortOrder: number;
}

export function toPlanView(p: Plan): PlanView {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    monthlyPriceCents: p.monthlyPriceCents,
    annualPriceCents: p.annualPriceCents,
    modules: p.modules.filter(isModuleKey),
    limits: {
      maxUsers: p.limits.maxUsers ?? null,
      maxOpenCashRegisters: p.limits.maxOpenCashRegisters ?? null,
    },
    isActive: p.isActive,
    sortOrder: p.sortOrder,
  };
}

/** Every module in the set must come with its dependencies, else 400 PLAN_DEPENDENCY_MISSING. */
export function assertPlanDependencies(modules: readonly ModuleKey[]) {
  const set = new Set(modules);
  const missing = [
    ...new Set(
      modules.flatMap((m) =>
        (MODULE_DEPENDENCIES[m] ?? []).filter((d) => !set.has(d)),
      ),
    ),
  ];
  if (missing.length) {
    throw new BadRequestException({
      code: 'PLAN_DEPENDENCY_MISSING',
      missing,
      message: `O plano precisa incluir também: ${missing.join(', ')}`,
    });
  }
}

@Injectable()
export class PlansService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: BackofficeAuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async list() {
    const plans = await this.dataSource
      .getRepository(Plan)
      .find({ order: { sortOrder: 'ASC', name: 'ASC' } });
    const counts: { planId: string; n: number }[] = await this.dataSource.query(
      `SELECT "planId", count(*)::int n FROM tenant_subscriptions GROUP BY "planId"`,
    );
    const byPlan = new Map(counts.map((c) => [c.planId, c.n]));
    return plans.map((p) => ({
      ...toPlanView(p),
      tenantsCount: byPlan.get(p.id) ?? 0,
    }));
  }

  async create(actorUserId: string, dto: CreatePlanDto) {
    assertPlanDependencies(dto.modules);
    const repo = this.dataSource.getRepository(Plan);
    if (await repo.exists({ where: { slug: dto.slug } })) this.slugTaken();
    const saved = await this.dataSource.transaction(async (manager) => {
      const plan = await manager.getRepository(Plan).save(
        manager.getRepository(Plan).create({
          slug: dto.slug,
          name: dto.name,
          description: dto.description ?? '',
          monthlyPriceCents: dto.monthlyPriceCents,
          annualPriceCents: dto.annualPriceCents ?? null,
          modules: dto.modules,
          limits: { ...dto.limits },
          isActive: dto.isActive ?? true,
          sortOrder: dto.sortOrder ?? 0,
        }),
      );
      await this.audit.record(
        actorUserId,
        null,
        'plan.create',
        { before: null, after: toPlanView(plan) },
        manager,
      );
      return plan;
    });
    return { ...toPlanView(saved), tenantsCount: 0 };
  }

  async update(actorUserId: string, id: string, dto: UpdatePlanDto) {
    try {
      const view = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(Plan);
        const plan = await repo.findOne({ where: { id } });
        if (!plan) throw new NotFoundException('Plano não encontrado');
        const before = toPlanView(plan);
        if (dto.modules) assertPlanDependencies(dto.modules);

        const tenantIds = dto.modules
          ? await this.tenantsOnPlan(manager, id)
          : [];
        const effectiveBefore = await Promise.all(
          tenantIds.map(
            async (t) =>
              (await this.entitlements.loadState(t, manager)).effective,
          ),
        );

        Object.assign(plan, {
          ...dto,
          ...(dto.limits ? { limits: { ...dto.limits } } : {}),
          ...(dto.annualPriceCents !== undefined
            ? { annualPriceCents: dto.annualPriceCents ?? null }
            : {}),
        });
        await repo.save(plan);

        // D10: the plan change may turn financeiro on for its tenants
        for (const [i, t] of tenantIds.entries()) {
          await this.entitlements.seedIfFinanceiroGained(
            manager,
            t,
            effectiveBefore[i],
          );
        }
        const after = toPlanView(plan);
        const deactivated = before.isActive && !after.isActive;
        await this.audit.record(
          actorUserId,
          null,
          deactivated ? 'plan.deactivate' : 'plan.update',
          { before, after },
          manager,
        );
        return after;
      });
      return { ...view, tenantsCount: await this.countTenants(id) };
    } finally {
      this.entitlements.invalidateAll();
    }
  }

  async remove(actorUserId: string, id: string) {
    await this.dataSource.transaction(async (manager) => {
      const plan = await manager.getRepository(Plan).findOne({ where: { id } });
      if (!plan) throw new NotFoundException('Plano não encontrado');
      const tenants = await manager
        .getRepository(TenantSubscription)
        .count({ where: { planId: id } });
      if (tenants) {
        throw new ConflictException({
          code: 'PLAN_IN_USE',
          tenants,
          message: `Plano em uso por ${tenants} tenant(s): desative em vez de excluir`,
        });
      }
      await manager.getRepository(Plan).delete({ id });
      await this.audit.record(
        actorUserId,
        null,
        'plan.delete',
        { before: toPlanView(plan), after: null },
        manager,
      );
    });
  }

  private async tenantsOnPlan(manager: EntityManager, planId: string) {
    const rows = await manager
      .getRepository(TenantSubscription)
      .find({ where: { planId }, select: { tenantId: true } });
    return rows.map((r) => r.tenantId);
  }

  private countTenants(planId: string) {
    return this.dataSource
      .getRepository(TenantSubscription)
      .count({ where: { planId } });
  }

  private slugTaken(): never {
    throw new ConflictException({
      code: 'PLAN_SLUG_TAKEN',
      message: 'Já existe um plano com esse identificador (slug)',
    });
  }
}
