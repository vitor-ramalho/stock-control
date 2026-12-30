import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BackofficeService } from '../backoffice/backoffice.service';
import { SOFTV_ADMIN_ACTOR_ID } from '../entitlements/admin-actor-context';
import {
  subscriptionAccess,
  SubStatus,
} from '../entitlements/subscription-access';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ModuleKey } from '../entitlements/module-keys';
import { loyaltyStats } from '../loyalty/loyalty.service';
import { localDay } from '../recurrence/recurrence-schedule';
import { UserRole } from '../users/entities/user.entity';
import { ApproveTenantDto, ListTenantsQuery } from './dto/internal-admin.dto';
import {
  caixaTenantStatus,
  TENANT_STATUS_SQL,
  TenantStatus,
} from './tenant-status';

export interface TenantSummary {
  id: string;
  name: string;
  document: string | null;
  slug: string | null;
  status: TenantStatus;
  createdAt: string;
  plan: { code: string; name: string } | null;
  ownerEmail: string | null;
}

interface SummaryRow {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: Date;
  subStatus: SubStatus | null;
  trialEndsAt: string | null;
  planCode: string | null;
  planName: string | null;
  document: string | null;
  ownerEmail: string | null;
}

// Internal = the platform's own tenant: slug 'platform' or any SUPERADMIN user (the role is what grants the old backoffice).
const FROM = `FROM (SELECT * FROM tenants WHERE slug IS DISTINCT FROM 'platform' AND NOT EXISTS
    (SELECT 1 FROM users su WHERE su."tenantId" = tenants.id AND su.role = '${UserRole.SUPERADMIN}')) t
  LEFT JOIN tenant_subscriptions s ON s."tenantId" = t.id
  LEFT JOIN plans p ON p.id = s."planId"`;

const SELECT = `SELECT t.id, t.name, t.slug, t."isActive", t."createdAt",
  s.status AS "subStatus", s."trialEndsAt"::text AS "trialEndsAt",
  p.slug AS "planCode", p.name AS "planName",
  (SELECT e.cnpj FROM establishments e WHERE e."tenantId" = t.id ORDER BY e."createdAt" LIMIT 1) AS document,
  (SELECT u.email FROM users u WHERE u."tenantId" = t.id AND u.role = '${UserRole.ADMIN}'
    ORDER BY u."createdAt" LIMIT 1) AS "ownerEmail"
  ${FROM}`;

const FROM_STATUS = {
  approve: 'pending',
  suspend: 'active',
  reactivate: 'suspended',
} as const;
type Transition = keyof typeof FROM_STATUS;

/**
 * Read side of the internal admin API (contract shapes); every mutation delegates to BackofficeService.
 * Own SQL only because the contract's list (status filter, search by CNPJ/e-mail) has no existing query.
 */
@Injectable()
export class InternalAdminService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly backoffice: BackofficeService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async stats() {
    const rows: { status: TenantStatus; n: number }[] = await this.ds.query(
      `SELECT ${TENANT_STATUS_SQL} AS status, count(*)::int AS n ${FROM} GROUP BY 1`,
    );
    const tenants = { pending: 0, active: 0, suspended: 0 };
    for (const r of rows) tenants[r.status] = r.n;
    return { tenants };
  }

  async list(query: ListTenantsQuery) {
    const where: string[] = [];
    const params: unknown[] = [];
    if (query.status) {
      params.push(query.status);
      where.push(`${TENANT_STATUS_SQL} = $${params.length}`);
    }
    const term = query.q?.trim();
    if (term) {
      // ILIKE wildcards in user input are escaped so search stays a plain substring match.
      params.push(`%${term.replace(/[\\%_]/g, '\\$&')}%`);
      const like = `$${params.length}`;
      const or = [
        `t.name ILIKE ${like}`,
        `t.slug ILIKE ${like}`,
        `EXISTS (SELECT 1 FROM users u WHERE u."tenantId" = t.id AND u.email ILIKE ${like})`,
      ];
      // Only a document-looking term searches CNPJ, so "loja2" or an e-mail with digits doesn't hit it.
      const digits = /^[\d./\-\s]+$/.test(term) ? term.replace(/\D/g, '') : '';
      if (digits) {
        params.push(`%${digits}%`);
        or.push(
          `EXISTS (SELECT 1 FROM establishments e WHERE e."tenantId" = t.id AND e.cnpj LIKE $${params.length})`,
        );
      }
      where.push(`(${or.join(' OR ')})`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const n = params.length;
    const [rows, [{ total }]] = await Promise.all([
      this.ds.query<SummaryRow[]>(
        `${SELECT} ${clause} ORDER BY t."createdAt" DESC, t.id LIMIT $${n + 1} OFFSET $${n + 2}`,
        [...params, query.pageSize, (query.page - 1) * query.pageSize],
      ),
      this.ds.query<{ total: number }[]>(
        `SELECT count(*)::int AS total ${FROM} ${clause}`,
        params,
      ),
    ]);
    return { items: rows.map(toSummary), total };
  }

  async summary(id: string): Promise<TenantSummary> {
    return toSummary(await this.row(id));
  }

  async detail(id: string) {
    const row = await this.row(id);
    const users = await this.backoffice.findTenantUsers(id);
    const access =
      row.subStatus &&
      subscriptionAccess(
        { status: row.subStatus, trialEndsAt: row.trialEndsAt },
        localDay(new Date()).date,
      );
    return {
      ...toSummary(row),
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        active: u.isActive,
      })),
      extra: {
        subscriptionStatus: row.subStatus,
        accessState: access ? access.state : null,
        trialEndsAt: row.trialEndsAt,
      },
    };
  }

  // shortcut: check-then-write without a row lock; two admins clicking at once both pass the check
  // (the second write is a no-op flip). Lock the tenant row if concurrent admins become real.
  async transition(
    id: string,
    action: Transition,
    opts: { reason?: string; approve?: ApproveTenantDto } = {},
  ): Promise<TenantSummary> {
    const row = await this.row(id);
    const current = toSummary(row).status;
    if (current !== FROM_STATUS[action]) {
      throw new ConflictException({
        code: 'INVALID_TRANSITION',
        message: `Transição inválida: a empresa está "${current}"`,
      });
    }
    if (action === 'approve') {
      // Approval always starts the trial clock; otherwise a later suspension would read back as pending.
      const planId = opts.approve?.planId ?? (await this.currentPlanId(id));
      if (!planId) {
        throw new BadRequestException({
          code: 'PLAN_REQUIRED',
          message: 'Informe o plano para aprovar esta empresa',
        });
      }
      await this.backoffice.updateTenantStatus(
        id,
        { isActive: true, planId, trialDays: opts.approve?.trialDays },
        SOFTV_ADMIN_ACTOR_ID,
      );
    } else {
      await this.backoffice.updateTenantStatus(
        id,
        { isActive: action === 'reactivate' },
        SOFTV_ADMIN_ACTOR_ID,
        opts.reason?.trim(),
      );
    }
    return this.summary(id);
  }

  /**
   * CONTRACT §3 (v1.3): tenants with `fidelidade` on or with cards issued; internal tenants hidden by
   * the shared FROM. No personal data. shortcut: one cached entitlements read per candidate tenant;
   * fine for hundreds, move "enabled" into SQL if the list grows past that.
   */
  async loyaltyOverview() {
    const candidates = await this.ds.query<
      { id: string; name: string; programName: string | null }[]
    >(
      `SELECT t.id, t.name, lp.name AS "programName" ${FROM}
       LEFT JOIN loyalty_programs lp ON lp."tenantId" = t.id
       WHERE EXISTS (SELECT 1 FROM tenant_modules m WHERE m."tenantId" = t.id AND m.module = '${ModuleKey.FIDELIDADE}' AND m.enabled)
          OR '${ModuleKey.FIDELIDADE}' = ANY(p.modules)
          OR EXISTS (SELECT 1 FROM loyalty_cards c WHERE c."tenantId" = t.id)
       ORDER BY t.name`,
    );
    const stats = await loyaltyStats(
      this.ds,
      candidates.map((c) => c.id),
    );
    const items = await Promise.all(
      candidates.map(async (c) => this.loyaltyItem(c, stats.get(c.id))),
    );
    return { items: items.filter((i) => i.enabled || i.cardsIssued > 0) };
  }

  async loyaltySummary(id: string) {
    const row = await this.row(id);
    const [program] = await this.ds.query<{ name: string }[]>(
      `SELECT name FROM loyalty_programs WHERE "tenantId" = $1`,
      [id],
    );
    const stats = await loyaltyStats(this.ds, [id]);
    const lastEvents = await this.ds.query<
      { kind: string; origin: string; points: number; at: Date }[]
    >(
      `SELECT kind, origin, points, "createdAt" AS at FROM loyalty_movements
       WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT 10`,
      [id],
    );
    return {
      ...(await this.loyaltyItem(
        { id, name: row.name, programName: program?.name ?? null },
        stats.get(id),
      )),
      lastEvents,
    };
  }

  private async loyaltyItem(
    t: { id: string; name: string; programName: string | null },
    s?: {
      cardsIssued: number;
      cardsActive30d: number;
      rewardsRedeemed: number;
      lastActivityAt: Date | null;
    },
  ) {
    return {
      tenantId: t.id,
      tenantName: t.name,
      enabled: await this.entitlements.isEnabled(t.id, ModuleKey.FIDELIDADE),
      programName: t.programName,
      cardsIssued: s?.cardsIssued ?? 0,
      cardsActive30d: s?.cardsActive30d ?? 0,
      rewardsRedeemed: s?.rewardsRedeemed ?? 0,
      lastActivityAt: s?.lastActivityAt ?? null,
    };
  }

  async ensureTenant(id: string) {
    await this.row(id);
  }

  private async currentPlanId(id: string): Promise<string | null> {
    const [sub]: { planId: string }[] = await this.ds.query(
      `SELECT "planId" FROM tenant_subscriptions WHERE "tenantId" = $1`,
      [id],
    );
    return sub?.planId ?? null;
  }

  private async row(id: string): Promise<SummaryRow> {
    const [row]: SummaryRow[] = await this.ds.query(
      `${SELECT} WHERE t.id = $1`,
      [id],
    );
    if (!row) {
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Empresa não encontrada',
      });
    }
    return row;
  }
}

function toSummary(r: SummaryRow): TenantSummary {
  return {
    id: r.id,
    name: r.name,
    document: r.document,
    slug: r.slug,
    status: caixaTenantStatus(
      r.isActive,
      r.subStatus ? { status: r.subStatus, trialEndsAt: r.trialEndsAt } : null,
    ),
    createdAt: new Date(r.createdAt).toISOString(),
    plan:
      r.planCode && r.planName ? { code: r.planCode, name: r.planName } : null,
    ownerEmail: r.ownerEmail,
  };
}
