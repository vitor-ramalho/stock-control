import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { seedFinanceCategories } from '../finance/finance-categories.seed';
import { BackofficeAuditService } from './backoffice-audit.service';
import { TenantModuleEntitlement } from './entities/tenant-module.entity';
import {
  assertToggleAllowed,
  DEFAULT_MODULES,
  isModuleKey,
  ModuleKey,
  MODULE_DEPENDENCIES,
  MODULE_KEYS,
} from './module-keys';

const CACHE_TTL_MS = 30_000;

@Injectable()
export class EntitlementsService {
  // shortcut: per-process cache; a toggle on another instance is seen after <=30s. Move to Redis if scaled out.
  private readonly cache = new Map<
    string,
    { at: number; enabled: Set<ModuleKey> }
  >();

  constructor(
    @InjectRepository(TenantModuleEntitlement)
    private readonly repo: Repository<TenantModuleEntitlement>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: BackofficeAuditService,
  ) {}

  async isEnabled(tenantId: string, module: ModuleKey): Promise<boolean> {
    return (await this.enabledSet(tenantId)).has(module);
  }

  async list(tenantId: string) {
    const enabled = await this.enabledSet(tenantId);
    return MODULE_KEYS.map((module) => ({
      module,
      enabled: enabled.has(module),
      requires: MODULE_DEPENDENCIES[module] ?? [],
      dependents: MODULE_KEYS.filter((m) =>
        MODULE_DEPENDENCIES[m]?.includes(module),
      ),
    }));
  }

  /** Default set for newly created tenants (pdv, caixa, estoque). */
  async seedDefaults(tenantId: string, manager?: EntityManager) {
    const repo = manager
      ? manager.getRepository(TenantModuleEntitlement)
      : this.repo;
    await repo.save(
      DEFAULT_MODULES.map((module) =>
        repo.create({ tenantId, module, enabled: true, updatedBy: null }),
      ),
    );
    this.cache.delete(tenantId);
  }

  async set(
    actorUserId: string,
    tenantId: string,
    module: ModuleKey,
    enabled: boolean,
  ) {
    try {
      await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(TenantModuleEntitlement);
        const rows = await repo.find({ where: { tenantId, enabled: true } });
        const current = new Set(rows.map((r) => r.module).filter(isModuleKey));
        assertToggleAllowed(current, module, enabled);
        await repo.save({ tenantId, module, enabled, updatedBy: actorUserId });
        if (enabled && module === ModuleKey.FINANCEIRO) {
          await seedFinanceCategories(manager, tenantId);
        }
        await this.audit.record(
          actorUserId,
          tenantId,
          'module.set',
          { module, enabled, before: current.has(module) },
          manager,
        );
      });
    } finally {
      this.cache.delete(tenantId);
    }
    return this.list(tenantId);
  }

  private async enabledSet(tenantId: string): Promise<Set<ModuleKey>> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.enabled;
    const rows = await this.repo.find({ where: { tenantId, enabled: true } });
    const enabled = new Set(rows.map((r) => r.module).filter(isModuleKey));
    this.cache.set(tenantId, { at: Date.now(), enabled });
    return enabled;
  }
}
