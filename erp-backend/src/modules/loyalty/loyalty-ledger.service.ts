import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { brMobileE164 } from '../../common/phone';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ModuleKey } from '../entitlements/module-keys';
import { LoyaltyCard } from './entities/loyalty-card.entity';
import { LoyaltyProgram } from './entities/loyalty-program.entity';
import {
  MovementKind,
  MovementOrigin,
  pointsFor,
  redeemCost,
  reversalCost,
  UNDO_WINDOW_MS,
} from './loyalty-rules';

export type LedgerStatus =
  | 'credited'
  | 'reversed'
  | 'redeemed'
  | 'adjusted'
  | 'duplicate'
  | 'ignored';
export type IgnoredReason =
  | 'NO_CARD'
  | 'NOT_CREDITED'
  | 'PROGRAM_NOT_CONFIGURED';

export interface LedgerResult {
  status: LedgerStatus;
  reason?: IgnoredReason;
  cardId?: string;
  /** Balance after the operation. */
  points?: number;
}

export type CardRef = { cardId: string } | { phone: string };

interface Actor {
  origin: MovementOrigin;
  actorUserId?: string | null;
}

interface Movement extends Actor {
  kind: MovementKind;
  sourceRef: string;
  reason?: string | null;
  /** v1.3: sha256 of the scanning browser's device cookie (QR credits only). */
  deviceHash?: string | null;
}

/**
 * The only writer of points (CONTRACT decision 6): manual, Caixa and Agendador all land here.
 * Idempotent by (tenantId, sourceRef, kind); balance never negative (DB CHECK too); every movement
 * queues a Wallet update in the same transaction, so a Wallet outage never blocks a credit.
 */
@Injectable()
export class LoyaltyLedgerService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Decision 4: suspended tenant or module off → every credit/redeem is refused. */
  async assertAccess(tenantId: string): Promise<void> {
    const [t] = await this.ds.query<{ isActive: boolean }[]>(
      `SELECT "isActive" FROM tenants WHERE id = $1`,
      [tenantId],
    );
    if (!t?.isActive) {
      throw new ForbiddenException({
        code: 'TENANT_INACTIVE',
        message: 'Tenant inativo',
      });
    }
    if (!(await this.entitlements.isEnabled(tenantId, ModuleKey.FIDELIDADE))) {
      throw new ForbiddenException({
        code: 'MODULE_DISABLED',
        module: ModuleKey.FIDELIDADE,
        message: 'Módulo "fidelidade" não contratado',
      });
    }
  }

  async credit(
    i: {
      tenantId: string;
      card: CardRef;
      sourceRef: string;
      amountCents?: number | null;
    } & Actor,
  ): Promise<LedgerResult> {
    await this.assertAccess(i.tenantId);
    return this.ds.transaction(async (m) => {
      const program = await m.findOne(LoyaltyProgram, {
        where: { tenantId: i.tenantId },
      });
      if (!program)
        return { status: 'ignored', reason: 'PROGRAM_NOT_CONFIGURED' };
      const card = await this.lockCard(m, i.tenantId, i.card);
      if (!card) return { status: 'ignored', reason: 'NO_CARD' };
      return this.apply(m, card, { ...i, kind: 'credit' }, 'credited', () =>
        pointsFor(program, i.amountCents),
      );
    });
  }

  /**
   * v1.3 printed-QR scan: always 1 point. Anti-photo under locks, so concurrent scans cannot slip past:
   * one QR credit per card per cooldown, and one card per device per cooldown. The device lock is
   * always taken before the card lock (no other path takes it), so lock order stays deadlock-free.
   */
  async qrCredit(i: {
    tenantId: string;
    cardId: string;
    deviceHash: string;
    sourceRef: string;
  }): Promise<LedgerResult> {
    await this.assertAccess(i.tenantId);
    return this.ds.transaction(async (m) => {
      const program = await m.findOneOrFail(LoyaltyProgram, {
        where: { tenantId: i.tenantId },
      });
      await m.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `loyalty-device:${i.tenantId}:${i.deviceHash}`,
      ]);
      const card = await this.lockCard(m, i.tenantId, { cardId: i.cardId });
      if (!card) throw new NotFoundException('Cartão não encontrado');
      const window = `${program.cooldownHours} hours`;
      const [last] = await m.query<{ cardId: string; nextAt: Date }[]>(
        `SELECT "cardId", "createdAt" + $4::interval AS "nextAt" FROM loyalty_movements
         WHERE "tenantId" = $1 AND kind = 'credit' AND origin = 'qr'
           AND ("cardId" = $2 OR "deviceHash" = $3) AND "createdAt" > now() - $4::interval
         ORDER BY ("cardId" = $2) DESC, "createdAt" DESC LIMIT 1`,
        [i.tenantId, card.id, i.deviceHash, window],
      );
      if (last) {
        const same = last.cardId === card.id;
        throw new ConflictException({
          code: same ? 'COOLDOWN' : 'DEVICE_LIMIT',
          nextAt: last.nextAt,
          message: same
            ? 'Você já pontuou agora há pouco. Volte mais tarde!'
            : 'Este celular já pontuou outro cartão agora há pouco.',
        });
      }
      return this.apply(
        m,
        card,
        { ...i, kind: 'credit', origin: 'qr' },
        'credited',
        () => 1,
      );
    });
  }

  /** Reverses the credit with this sourceRef (sale cancelled, appointment undone, manual undo). */
  async reverse(
    i: { tenantId: string; sourceRef: string } & Actor,
  ): Promise<LedgerResult> {
    await this.assertAccess(i.tenantId);
    return this.ds.transaction((m) => this.reverseIn(m, i));
  }

  /** R5: the card's last manual credit, at most 15 min old and not yet reversed. */
  async undoLastManual(
    tenantId: string,
    cardId: string,
    actorUserId: string,
  ): Promise<LedgerResult> {
    await this.assertAccess(tenantId);
    return this.ds.transaction(async (m) => {
      const card = await this.lockCard(m, tenantId, { cardId });
      if (!card) throw new NotFoundException('Cartão não encontrado');
      const [last] = await m.query<
        { sourceRef: string; createdAt: Date; reversed: boolean }[]
      >(
        `SELECT c."sourceRef", c."createdAt",
           EXISTS (SELECT 1 FROM loyalty_movements r WHERE r."tenantId" = c."tenantId"
                   AND r."sourceRef" = c."sourceRef" AND r.kind = 'reversal') AS reversed
         FROM loyalty_movements c
         WHERE c."tenantId" = $1 AND c."cardId" = $2 AND c.kind = 'credit' AND c.origin = 'manual'
         ORDER BY c."createdAt" DESC LIMIT 1`,
        [tenantId, cardId],
      );
      if (
        !last ||
        last.reversed ||
        Date.now() - new Date(last.createdAt).getTime() > UNDO_WINDOW_MS
      ) {
        throw new ConflictException({
          code: 'NOTHING_TO_UNDO',
          message: 'Não há crédito recente para desfazer',
        });
      }
      return this.reverseIn(m, {
        tenantId,
        sourceRef: last.sourceRef,
        origin: 'manual',
        actorUserId,
      });
    });
  }

  async redeem(
    i: { tenantId: string; cardId: string; sourceRef: string } & Actor,
  ): Promise<LedgerResult> {
    await this.assertAccess(i.tenantId);
    return this.ds.transaction(async (m) => {
      const program = await m.findOneOrFail(LoyaltyProgram, {
        where: { tenantId: i.tenantId },
      });
      const card = await this.lockCard(m, i.tenantId, { cardId: i.cardId });
      if (!card) throw new NotFoundException('Cartão não encontrado');
      return this.apply(
        m,
        card,
        { ...i, kind: 'redeem', reason: program.rewardDescription },
        'redeemed',
        () => {
          const cost = redeemCost(
            card.points,
            program.goal,
            program.redeemMode,
          );
          if (cost === null) {
            throw new ConflictException({
              code: 'GOAL_NOT_REACHED',
              message: `Faltam ${program.goal - card.points} ponto(s) para o prêmio`,
            });
          }
          return -cost;
        },
      );
    });
  }

  /** R6: signed manual adjustment with a reason; rejected if it would go negative. */
  async adjust(
    i: {
      tenantId: string;
      cardId: string;
      sourceRef: string;
      points: number;
      reason: string;
    } & Actor,
  ): Promise<LedgerResult> {
    await this.assertAccess(i.tenantId);
    return this.ds.transaction(async (m) => {
      const card = await this.lockCard(m, i.tenantId, { cardId: i.cardId });
      if (!card) throw new NotFoundException('Cartão não encontrado');
      return this.apply(m, card, { ...i, kind: 'adjust' }, 'adjusted', () => {
        if (card.points + i.points < 0) {
          throw new BadRequestException({
            code: 'INSUFFICIENT_POINTS',
            message: `O cartão tem só ${card.points} ponto(s)`,
          });
        }
        return i.points;
      });
    });
  }

  private async reverseIn(
    m: EntityManager,
    i: { tenantId: string; sourceRef: string } & Actor,
  ): Promise<LedgerResult> {
    const [credit] = await m.query<{ cardId: string; points: number }[]>(
      `SELECT "cardId", points FROM loyalty_movements
       WHERE "tenantId" = $1 AND "sourceRef" = $2 AND kind = 'credit'`,
      [i.tenantId, i.sourceRef],
    );
    if (!credit) return { status: 'ignored', reason: 'NOT_CREDITED' };
    const card = await this.lockCard(
      m,
      i.tenantId,
      { cardId: credit.cardId },
      true,
    );
    if (!card) return { status: 'ignored', reason: 'NOT_CREDITED' };
    return this.apply(
      m,
      card,
      { ...i, kind: 'reversal' },
      'reversed',
      () => -reversalCost(credit.points, card.points),
    );
  }

  /** Card row locked FOR UPDATE: serializes every movement of one card. */
  private async lockCard(
    m: EntityManager,
    tenantId: string,
    ref: CardRef,
    anyStatus = false,
  ): Promise<LoyaltyCard | null> {
    const qb = m
      .createQueryBuilder(LoyaltyCard, 'c')
      .setLock('pessimistic_write')
      .where('c.tenantId = :tenantId', { tenantId });
    if (!anyStatus) qb.andWhere(`c.status = 'active'`);
    if ('cardId' in ref) qb.andWhere('c.id = :id', { id: ref.cardId });
    else {
      const phone = brMobileE164(ref.phone);
      if (!phone) return null;
      qb.andWhere('c.phoneE164 = :phone', { phone });
    }
    return qb.getOne();
  }

  /** Duplicate check first (a retried redeem must not hit GOAL_NOT_REACHED), then write. */
  private async apply(
    m: EntityManager,
    card: LoyaltyCard,
    mv: Movement & { tenantId: string },
    done: LedgerStatus,
    delta: () => number,
  ): Promise<LedgerResult> {
    const [dup] = await m.query<unknown[]>(
      `SELECT 1 FROM loyalty_movements WHERE "tenantId" = $1 AND "sourceRef" = $2 AND kind = $3`,
      [mv.tenantId, mv.sourceRef, mv.kind],
    );
    if (dup)
      return { status: 'duplicate', cardId: card.id, points: card.points };
    const d = delta();
    const balance = card.points + d;
    const inserted = await m.query<unknown[]>(
      `INSERT INTO loyalty_movements
         ("tenantId","cardId",kind,origin,points,"balanceAfter","sourceRef",reason,"actorUserId","deviceHash")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT ("tenantId","sourceRef",kind) DO NOTHING RETURNING id`,
      [
        mv.tenantId,
        card.id,
        mv.kind,
        mv.origin,
        d,
        balance,
        mv.sourceRef,
        mv.reason ?? null,
        mv.actorUserId ?? null,
        mv.deviceHash ?? null,
      ],
    );
    if (!inserted.length)
      return { status: 'duplicate', cardId: card.id, points: card.points };
    await m.query(
      `UPDATE loyalty_cards SET points = $2, "lastActivityAt" = now(), "updatedAt" = now() WHERE id = $1`,
      [card.id, balance],
    );
    await enqueueWalletUpdate(m, card.tenantId, card.id);
    return { status: done, cardId: card.id, points: balance };
  }
}

/** One pending row per card: the worker always pushes the card's current state (decision 6). */
export function enqueueWalletUpdate(
  m: EntityManager,
  tenantId: string,
  cardId: string,
) {
  return m.query(
    `INSERT INTO loyalty_wallet_outbox ("tenantId","cardId") VALUES ($1,$2)
     ON CONFLICT ("cardId") WHERE "doneAt" IS NULL DO UPDATE SET "nextAt" = now(), attempts = 0`,
    [tenantId, cardId],
  );
}
