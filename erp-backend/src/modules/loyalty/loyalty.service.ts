import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { brMobileE164 } from '../../common/phone';
import { EnrollDto, UpsertProgramDto } from './dto/loyalty.dto';
import { LoyaltyCard } from './entities/loyalty-card.entity';
import { LoyaltyProgram } from './entities/loyalty-program.entity';
import {
  enqueueWalletUpdate,
  LoyaltyLedgerService,
} from './loyalty-ledger.service';
import { PassData } from './loyalty-view';

export interface LoyaltyStats {
  tenantId: string;
  cardsIssued: number;
  cardsActive30d: number;
  rewardsRedeemed: number;
  lastActivityAt: Date | null;
}

const CARD_COLUMNS = `c.id, c.serial, c."customerName", c."phoneE164", c.points, c."lastActivityAt", c."createdAt"`;

export const newCardToken = () => randomBytes(32).toString('base64url'); // 256 bits

/** Per-tenant counters, shared by the panel metrics and the internal admin API (CONTRACT §3). */
export async function loyaltyStats(
  ds: DataSource | EntityManager,
  tenantIds: string[],
): Promise<Map<string, LoyaltyStats>> {
  const rows = await ds.query<LoyaltyStats[]>(
    `SELECT c."tenantId",
       count(*)::int AS "cardsIssued",
       (count(*) FILTER (WHERE c.status = 'active'
          AND c."lastActivityAt" >= now() - interval '30 days'))::int AS "cardsActive30d",
       (SELECT count(*)::int FROM loyalty_movements m
          WHERE m."tenantId" = c."tenantId" AND m.kind = 'redeem') AS "rewardsRedeemed",
       (SELECT max(m."createdAt") FROM loyalty_movements m
          WHERE m."tenantId" = c."tenantId") AS "lastActivityAt"
     FROM loyalty_cards c WHERE c."tenantId" = ANY($1) GROUP BY c."tenantId"`,
    [tenantIds],
  );
  return new Map(rows.map((r) => [r.tenantId, r]));
}

@Injectable()
export class LoyaltyService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly ledger: LoyaltyLedgerService,
  ) {}

  getProgram(tenantId: string) {
    return this.ds.manager.findOne(LoyaltyProgram, { where: { tenantId } });
  }

  async upsertProgram(tenantId: string, dto: UpsertProgramDto) {
    return this.ds.transaction(async (m) => {
      const current = await m.findOne(LoyaltyProgram, { where: { tenantId } });
      const saved = await m.save(LoyaltyProgram, {
        ...(current ?? {}),
        tenantId,
        name: dto.name,
        logoUrl: dto.logoUrl ?? null,
        color: dto.color.toLowerCase(),
        ruleType: dto.ruleType,
        amountPerPointCents:
          dto.ruleType === 'per_amount'
            ? (dto.amountPerPointCents ?? null)
            : null,
        goal: dto.goal,
        rewardDescription: dto.rewardDescription,
        redeemMode: dto.redeemMode,
        lat: dto.lat ?? null,
        lng: dto.lng ?? null,
        radiusM: dto.radiusM ?? current?.radiusM ?? 100,
        cooldownHours: dto.cooldownHours ?? current?.cooldownHours ?? 12,
        locationCheck: dto.locationCheck ?? current?.locationCheck ?? true,
        // The backoffice body (CONTRACT v1.3) has no texts: omitted keeps them, null clears them.
        relevantText: keep(dto.relevantText, current?.relevantText),
        contactText: keep(dto.contactText, current?.contactText),
        termsText: keep(dto.termsText, current?.termsText),
        // v1.3: the first save creates the printed-QR secret.
        ...(current ? {} : { qrKey: newCardToken(), qrRotatedAt: new Date() }),
      });
      // Look, goal or location changed: every pass in the Wallet is re-pushed.
      await m.query(
        `UPDATE loyalty_cards SET "updatedAt" = now() WHERE "tenantId" = $1 AND status = 'active'`,
        [tenantId],
      );
      await m.query(
        `INSERT INTO loyalty_wallet_outbox ("tenantId","cardId")
         SELECT "tenantId", id FROM loyalty_cards WHERE "tenantId" = $1 AND status = 'active'
         ON CONFLICT ("cardId") WHERE "doneAt" IS NULL DO UPDATE SET "nextAt" = now(), attempts = 0`,
        [tenantId],
      );
      return saved;
    });
  }

  /** v1.3: a new printed-QR secret; the old QR stops working at once. */
  async rotateQr(tenantId: string): Promise<{ rotatedAt: Date }> {
    const [rows] = await this.ds.query<[{ qrRotatedAt: Date }[], number]>(
      `UPDATE loyalty_programs SET "qrKey" = $2, "qrRotatedAt" = now()
       WHERE "tenantId" = $1 RETURNING "qrRotatedAt"`,
      [tenantId, newCardToken()],
    );
    if (!rows.length) throw programNotConfigured();
    return { rotatedAt: rows[0].qrRotatedAt };
  }

  /** The program with its qrKey (select:false elsewhere), for the QR image and the scan check. */
  programWithQrKey(tenantId: string) {
    return this.ds.manager
      .createQueryBuilder(LoyaltyProgram, 'p')
      .addSelect('p.qrKey')
      .where('p.tenantId = :tenantId', { tenantId })
      .getOne();
  }

  /** Digits search the phone, anything else the name. Deleted (anonymized) cards never show. */
  searchCards(tenantId: string, q: string | undefined, limit: number) {
    const params: unknown[] = [tenantId, limit];
    let where = '';
    const digits = q?.replace(/\D/g, '') ?? '';
    if (q && /^[\d\s()+\-.]+$/.test(q) && digits.length >= 3) {
      params.push(`%${digits}%`);
      where = `AND c."phoneE164" LIKE $3`;
    } else if (q) {
      params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
      where = `AND c."customerName" ILIKE $3`;
    }
    return this.ds.query(
      `SELECT ${CARD_COLUMNS} FROM loyalty_cards c
       WHERE c."tenantId" = $1 AND c.status = 'active' ${where}
       ORDER BY c."lastActivityAt" DESC NULLS LAST, c."createdAt" DESC LIMIT $2`,
      params,
    );
  }

  async getCard(tenantId: string, by: { id: string } | { serial: string }) {
    const [card] = await this.ds.query<Record<string, unknown>[]>(
      `SELECT ${CARD_COLUMNS} FROM loyalty_cards c
       WHERE c."tenantId" = $1 AND c.status = 'active' AND ${'id' in by ? 'c.id' : 'c.serial'} = $2`,
      [tenantId, 'id' in by ? by.id : by.serial],
    );
    if (!card) throw new NotFoundException('Cartão não encontrado');
    return card;
  }

  movements(tenantId: string, opts: { cardId?: string; limit: number }) {
    const params: unknown[] = [tenantId, opts.limit];
    if (opts.cardId) params.push(opts.cardId);
    return this.ds.query(
      `SELECT m.id, m."cardId", m.kind, m.origin, m.points, m."balanceAfter", m.reason, m."createdAt",
              c."customerName", c.status AS "cardStatus"
       FROM loyalty_movements m JOIN loyalty_cards c ON c.id = m."cardId"
       WHERE m."tenantId" = $1 ${opts.cardId ? 'AND m."cardId" = $3' : ''}
       ORDER BY m."createdAt" DESC LIMIT $2`,
      params,
    );
  }

  async metrics(tenantId: string) {
    const stats = (await loyaltyStats(this.ds, [tenantId])).get(tenantId);
    return {
      cardsIssued: stats?.cardsIssued ?? 0,
      cardsActive30d: stats?.cardsActive30d ?? 0,
      rewardsRedeemed: stats?.rewardsRedeemed ?? 0,
      lastActivityAt: stats?.lastActivityAt ?? null,
      recentCredits: await this.ds.query<unknown[]>(
        `SELECT m.id, m.origin, m.points, m."createdAt", c."customerName"
         FROM loyalty_movements m JOIN loyalty_cards c ON c.id = m."cardId"
         WHERE m."tenantId" = $1 AND m.kind = 'credit' ORDER BY m."createdAt" DESC LIMIT 10`,
        [tenantId],
      ),
    };
  }

  async tenantInfo(
    tenantId: string,
  ): Promise<{ name: string; slug: string | null } | null> {
    const [t] = await this.ds.query<{ name: string; slug: string | null }[]>(
      `SELECT name, slug FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return t ?? null;
  }

  async tenantSlug(tenantId: string): Promise<string | null> {
    const [t] = await this.ds.query<{ slug: string | null }[]>(
      `SELECT slug FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return t?.slug ?? null;
  }

  async tenantBySlug(slug: string) {
    const [t] = await this.ds.query<{ id: string; name: string }[]>(
      `SELECT id, name FROM tenants WHERE slug = $1`,
      [slug],
    );
    if (!t) throw new NotFoundException('Programa não encontrado');
    return t;
  }

  /** Active card id for a phone (v1.3 scan without the card cookie). */
  async cardIdByPhone(tenantId: string, raw: string): Promise<string | null> {
    const phone = brMobileE164(raw);
    if (!phone) {
      throw new BadRequestException({
        code: 'INVALID_PHONE',
        message: 'Informe um celular válido com DDD',
      });
    }
    const card = await this.ds.manager.findOne(LoyaltyCard, {
      where: { tenantId, phoneE164: phone, status: 'active' },
      select: { id: true },
    });
    return card?.id ?? null;
  }

  /** R7 + R10: the only way a card is born. Same phone in the same tenant → the existing card. */
  async enroll(slug: string, dto: EnrollDto) {
    const tenant = await this.tenantBySlug(slug);
    await this.ledger.assertAccess(tenant.id);
    const program = await this.getProgram(tenant.id);
    if (!program) throw programNotConfigured();
    const phone = brMobileE164(dto.phone);
    if (!phone) {
      throw new BadRequestException({
        code: 'INVALID_PHONE',
        message: 'Informe um celular válido com DDD',
      });
    }
    const find = () =>
      this.ds.manager.findOne(LoyaltyCard, {
        where: { tenantId: tenant.id, phoneE164: phone, status: 'active' },
        select: { id: true, serial: true, authToken: true },
      });
    const existing = await find();
    if (existing) return { card: existing, created: false };
    try {
      const [row] = await this.ds.query<{ id: string }[]>(
        `INSERT INTO loyalty_cards ("tenantId","programId","authToken","customerName","phoneE164","consentAt")
         VALUES ($1,$2,$3,$4,$5,now()) RETURNING id`,
        [tenant.id, program.id, newCardToken(), dto.name, phone],
      );
      const card = await this.ds.manager.findOneOrFail(LoyaltyCard, {
        where: { id: row.id },
        select: { id: true, serial: true, authToken: true },
      });
      return { card, created: true };
    } catch (e) {
      // Two taps at once: the partial unique index lets one insert win; the other reads it.
      const again =
        (e as { code?: string }).code === '23505' ? await find() : null;
      if (again) return { card: again, created: false };
      throw e;
    }
  }

  /**
   * LGPD exclusion: name and phone erased; movements stay (no personal data) for metrics. The web link
   * dies because only active cards are served; the token is kept so a saved Apple pass can still fetch
   * its voided version.
   */
  async deleteCard(
    tenantId: string,
    where: { id: string } | { authToken: string },
  ) {
    const col = 'id' in where ? 'id' : '"authToken"';
    const value = 'id' in where ? where.id : where.authToken;
    return this.ds.transaction(async (m) => {
      const [rows] = await m.query<[{ id: string }[], number]>(
        `UPDATE loyalty_cards SET "customerName" = NULL, "phoneE164" = NULL, status = 'deleted',
           "deletedAt" = now(), "updatedAt" = now()
         WHERE "tenantId" = $1 AND ${col} = $2 AND status = 'active' RETURNING id`,
        [tenantId, value],
      );
      if (!rows.length) throw new NotFoundException('Cartão não encontrado');
      await enqueueWalletUpdate(m, tenantId, rows[0].id);
      return { deleted: true };
    });
  }

  /** Is the program open right now? Never throws (public pages show "indisponível"). */
  async available(tenantId: string): Promise<boolean> {
    try {
      await this.ledger.assertAccess(tenantId);
      return true;
    } catch {
      return false;
    }
  }

  /** Everything a pass or the web card needs, by card id, or by (slug tenant, token). */
  async passData(
    where: { cardId: string } | { tenantId: string; authToken: string },
  ): Promise<PassData | null> {
    const card = await this.ds.manager.findOne(LoyaltyCard, {
      where:
        'cardId' in where
          ? { id: where.cardId }
          : {
              tenantId: where.tenantId,
              authToken: where.authToken,
              status: 'active',
            },
      select: {
        id: true,
        tenantId: true,
        serial: true,
        customerName: true,
        phoneE164: true,
        points: true,
        status: true,
        authToken: true,
        updatedAt: true,
      },
    });
    if (!card) return null;
    const [program, [tenant]] = await Promise.all([
      this.ds.manager.findOneOrFail(LoyaltyProgram, {
        where: { tenantId: card.tenantId },
      }),
      this.ds.query<{ name: string; slug: string }[]>(
        `SELECT name, slug FROM tenants WHERE id = $1`,
        [card.tenantId],
      ),
    ]);
    return {
      tenantName: tenant.name,
      program,
      card,
      cardUrl: webCardUrl(tenant.slug),
    };
  }
}

export const programNotConfigured = () =>
  new NotFoundException({
    code: 'PROGRAM_NOT_CONFIGURED',
    message: 'Programa não configurado',
  });

const keep = <T>(v: T | null | undefined, current: T | null | undefined) =>
  v !== undefined ? v : (current ?? null);

/**
 * Web card link. Without the token it opens the card of the browser's httpOnly cookie, which is what a
 * Wallet pass links to: a pass saved from the minimal view must not carry the card token (Ômega).
 */
export function webCardUrl(slug: string, token?: string) {
  const base = (
    process.env.LOYALTY_PUBLIC_WEB_URL ||
    process.env.FRONTEND_URL ||
    'http://localhost:3001'
  ).replace(/\/$/, '');
  const t = token ? `&t=${encodeURIComponent(token)}` : '';
  return `${base}/f/cartao?e=${encodeURIComponent(slug)}${t}`;
}
