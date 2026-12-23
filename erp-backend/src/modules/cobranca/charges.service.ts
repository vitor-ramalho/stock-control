import {
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { Customer } from '../customers/entities/customer.entity';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ModuleKey } from '../entitlements/module-keys';
import { ensureSystemCategory } from '../finance/finance-categories.seed';
import { FinancialTitlePayment } from '../finance/entities/financial-title-payment.entity';
import { FinancialTitle } from '../finance/entities/financial-title.entity';
import { FinanceService } from '../finance/finance.service';
import { TitleView } from '../finance/finance.types';
import { fromCents, toCents } from '../finance/money';
import { PaymentMethod } from '../pos/entities/sale.entity';
import { localDay } from '../recurrence/recurrence-schedule';
import { resolveChargeState } from './charge-state';
import { ChargeSettingsService } from './charge-settings.service';
import { ChargeView, Fees } from './cobranca.types';
import { ChargePaymentDto, ListChargesDto } from './dto/cobranca.dto';
import { Charge } from './entities/charge.entity';
import { ChargeSettings } from './entities/charge-settings.entity';
import { allocatePayment, computeLateFees } from './late-fees';
import { txidFromId } from './pix-brcode';
import { PaymentProviderPort } from './ports/payment-provider.port';
import {
  buildWaUrl,
  DEFAULT_TEMPLATES,
  offsetFor,
  reminderKind,
  renderTemplate,
} from './reminders';

const DAY_MS = 86_400_000;
const EXPIRY_DAYS = 30;
const OPEN = ['aberto', 'parcial'];

export const notFound = () =>
  new NotFoundException({
    code: 'CHARGE_NOT_FOUND',
    message: 'Cobrança não encontrada',
  });

/** Open balance + late fees to date (integer cents). */
export function amountsFor(
  title: Pick<TitleView, 'balance' | 'dueDate' | 'status'>,
  settings: Pick<
    ChargeSettings,
    'feesEnabled' | 'finePct' | 'interestPctMonth'
  > | null,
  now: Date,
): { balanceCents: number; fees: Fees | null; feeCents: number } {
  const balanceCents = toCents(title.balance);
  const daysLate = Math.max(0, offsetFor(title.dueDate, now));
  if (!settings?.feesEnabled || daysLate <= 0 || !OPEN.includes(title.status))
    return { balanceCents, fees: null, feeCents: 0 };
  const f = computeLateFees(
    balanceCents,
    daysLate,
    Number(settings.finePct),
    Number(settings.interestPctMonth),
  );
  return {
    balanceCents,
    feeCents: f.totalCents,
    fees: {
      fine: fromCents(f.fineCents),
      interest: fromCents(f.interestCents),
      total: fromCents(f.totalCents),
      daysLate,
    },
  };
}

const newToken = () => randomBytes(32).toString('base64url');
const expiryFor = (dueDate: string, now: Date) => {
  const today = localDay(now).date;
  const base = dueDate > today ? dueDate : today;
  return new Date(Date.parse(`${base}T12:00:00Z`) + EXPIRY_DAYS * DAY_MS);
};

@Injectable()
export class ChargesService {
  constructor(
    @InjectDataSource() readonly dataSource: DataSource,
    readonly finance: FinanceService,
    readonly settings: ChargeSettingsService,
    readonly entitlements: EntitlementsService,
    readonly provider: PaymentProviderPort,
  ) {}

  // ---------- internals ----------

  readonly linkFor = (token: string) =>
    `${process.env.FRONTEND_URL ?? 'http://localhost:3001'}/pagar?t=${token}`;

  async load(tenantId: string, id: string, m?: EntityManager): Promise<Charge> {
    const c = await (m ?? this.dataSource.manager).findOneBy(Charge, {
      id,
      tenantId,
    });
    if (!c) throw notFound();
    return c;
  }

  async phones(tenantId: string, titles: TitleView[]) {
    const ids = [
      ...new Set(
        titles.map((t) => t.customerId).filter((x): x is string => !!x),
      ),
    ];
    if (!ids.length) return new Map<string, string>();
    const rows = await this.dataSource.manager.find(Customer, {
      where: { tenantId, id: In(ids) },
      select: ['id', 'phone'],
    });
    return new Map(rows.map((r) => [r.id, r.phone]));
  }

  /**
   * Builds the API view for charges of ONE tenant (titles already loaded) and persists an observed
   * paga/cancelada state, which frees the one-active-per-title index.
   */
  async toViews(
    tenantId: string,
    pairs: { charge: Charge; title: TitleView }[],
    now = new Date(),
  ): Promise<ChargeView[]> {
    const settings = await this.settings.find(tenantId);
    const phones = await this.phones(
      tenantId,
      pairs.map((p) => p.title),
    );
    const out: ChargeView[] = [];
    for (const { charge, title } of pairs) {
      const state = resolveChargeState(charge, title, now);
      if (
        (state === 'paga' || state === 'cancelada') &&
        charge.status !== state
      ) {
        charge.status = state;
        if (state === 'paga') charge.paidAt = now;
        else charge.cancelledAt = now;
        await this.dataSource.manager.update(
          Charge,
          { id: charge.id, tenantId },
          {
            status: state,
            paidAt: charge.paidAt,
            cancelledAt: charge.cancelledAt,
          },
        );
      }
      const { balanceCents, fees, feeCents } = amountsFor(title, settings, now);
      const amountDueCents = balanceCents + feeCents;
      const link = this.linkFor(charge.token);
      const phone = title.customerId
        ? (phones.get(title.customerId) ?? null)
        : null;
      const active = state === 'ativa';
      out.push({
        id: charge.id,
        titleId: charge.titleId,
        state,
        link,
        txid: charge.txid,
        provider: charge.provider,
        expiresAt: charge.expiresAt,
        paidAt: charge.paidAt,
        createdAt: charge.createdAt,
        title: {
          description: title.description,
          dueDate: title.dueDate,
          amount: title.amount,
          paidAmount: title.paidAmount,
          balance: title.balance,
          status: title.status,
          overdue: title.overdue,
          origin: title.origin,
          customerId: title.customerId,
          customerName: title.customerName,
          customerPhone: phone,
        },
        fees,
        amountDue: fromCents(amountDueCents),
        brCode:
          active && settings && amountDueCents > 0
            ? this.provider.createCharge({
                key: settings.pixKey,
                name: settings.merchantName,
                city: settings.merchantCity,
                amount: fromCents(amountDueCents),
                txid: charge.txid,
              }).brCode
            : null,
        waUrl: active
          ? buildWaUrl(
              phone,
              renderTemplate(
                (settings?.templates ?? DEFAULT_TEMPLATES)[
                  reminderKind(offsetFor(title.dueDate, now))
                ],
                {
                  nome: title.customerName ?? '',
                  valor: fromCents(amountDueCents),
                  vencimento: title.dueDate,
                  link,
                },
              ),
            )
          : null,
      });
    }
    return out;
  }

  async viewOne(tenantId: string, charge: Charge): Promise<ChargeView> {
    const title = await this.finance.getTitle(tenantId, charge.titleId);
    return (await this.toViews(tenantId, [{ charge, title }]))[0];
  }

  /** Race-safe get-or-create of the single active charge of a title (caller validated the title). */
  async ensureCharge(
    tenantId: string,
    title: TitleView,
    userId: string | null,
    now = new Date(),
  ): Promise<Charge> {
    // An active row past its expiry is persisted as expirada (frees the one-active index) and replaced.
    await this.dataSource.query(
      `UPDATE charges SET status = 'expirada'
        WHERE "tenantId" = $1 AND "titleId" = $2 AND status = 'ativa' AND "expiresAt" < $3`,
      [tenantId, title.id, now],
    );
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO charges (id, "tenantId", "titleId", token, txid, provider, "expiresAt", "createdBy")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [
        id,
        tenantId,
        title.id,
        newToken(),
        txidFromId(id),
        this.provider.name,
        expiryFor(title.dueDate, now),
        userId,
      ],
    );
    return this.dataSource.manager.findOneByOrFail(Charge, {
      tenantId,
      titleId: title.id,
      status: 'ativa',
    });
  }

  // ---------- B3 operations ----------

  async create(
    tenantId: string,
    userId: string,
    titleId: string,
  ): Promise<ChargeView> {
    const title = await this.finance.getTitle(tenantId, titleId);
    if (title.type !== 'receber') throw notFound();
    if (!OPEN.includes(title.status))
      throw new ConflictException({
        code: 'RECEIVABLE_NOT_OPEN',
        message: 'O título não está em aberto',
      });
    if (!(await this.settings.find(tenantId)))
      throw new UnprocessableEntityException({
        code: 'PIX_KEY_MISSING',
        message: 'Configure a chave PIX antes de gerar cobranças',
      });
    const charge = await this.ensureCharge(tenantId, title, userId);
    return (await this.toViews(tenantId, [{ charge, title }]))[0];
  }

  async byTitle(tenantId: string, titleId: string): Promise<ChargeView | null> {
    const rows = await this.dataSource.manager.find(Charge, {
      where: { tenantId, titleId },
      order: { createdAt: 'DESC' },
    });
    const charge = rows.find((c) => c.status === 'ativa') ?? rows[0];
    return charge ? this.viewOne(tenantId, charge) : null;
  }

  async list(tenantId: string, q: ListChargesDto) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    const qb = this.dataSource
      .getRepository(Charge)
      .createQueryBuilder('c')
      .innerJoin(FinancialTitle, 't', 't.id = c.titleId')
      .where('c.tenantId = :tenantId', { tenantId });
    if (q.customerId) qb.andWhere('t.customerId = :cu', { cu: q.customerId });
    if (q.dueFrom) qb.andWhere('t.dueDate >= :df', { df: q.dueFrom });
    if (q.dueTo) qb.andWhere('t.dueDate <= :dt', { dt: q.dueTo });
    const cancelled = `(t.status = 'cancelado' OR c.status = 'cancelada')`;
    const paid = `(t.status = 'pago' OR c.status = 'paga')`;
    if (q.state === 'cancelada') qb.andWhere(cancelled);
    else if (q.state === 'paga') qb.andWhere(`NOT ${cancelled} AND ${paid}`);
    else if (q.state)
      qb.andWhere(
        `NOT ${cancelled} AND NOT ${paid} AND c.expiresAt ${q.state === 'ativa' ? '>=' : '<'} now()`,
      );
    const [rows, total] = await qb
      .orderBy('c.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    const titles = await this.finance.getTitles(
      tenantId,
      rows.map((r) => r.titleId),
    );
    const byId = new Map(titles.map((t) => [t.id, t]));
    const pairs = rows.flatMap((charge) => {
      const title = byId.get(charge.titleId);
      return title ? [{ charge, title }] : [];
    });
    return { items: await this.toViews(tenantId, pairs), total };
  }

  async cancel(tenantId: string, id: string): Promise<ChargeView> {
    const charge = await this.load(tenantId, id);
    const view = await this.viewOne(tenantId, charge);
    if (view.state === 'paga')
      throw new ConflictException({
        code: 'CHARGE_PAID',
        message: 'Cobrança já paga',
      });
    if (view.state === 'cancelada') return view;
    charge.status = 'cancelada';
    charge.cancelledAt = new Date();
    await this.dataSource.manager.save(charge);
    this.provider.cancelCharge(charge.providerRef);
    return this.viewOne(tenantId, charge);
  }

  async regenerate(tenantId: string, id: string): Promise<ChargeView> {
    const charge = await this.load(tenantId, id);
    const title = await this.finance.getTitle(tenantId, charge.titleId);
    if (!OPEN.includes(title.status))
      throw new ConflictException({
        code: 'RECEIVABLE_NOT_OPEN',
        message: 'O título não está em aberto',
      });
    if (charge.status === 'cancelada')
      throw new ConflictException({
        code: 'CHARGE_CANCELLED',
        message: 'Cobrança cancelada; gere uma nova',
      });
    // An expired row was replaced (or can be): refresh the title's current active charge instead.
    const target =
      charge.status === 'expirada'
        ? await this.ensureCharge(tenantId, title, null)
        : charge;
    target.token = newToken();
    target.expiresAt = expiryFor(title.dueDate, new Date());
    await this.dataSource.manager.save(target);
    return (await this.toViews(tenantId, [{ charge: target, title }]))[0];
  }

  // ---------- B4 payments ----------

  /**
   * Principal first, excess to a separate "Multa e juros" title, all in ONE transaction.
   * Refs `cob:<key>:p|f` make double clicks / webhook replays settle once.
   */
  async applyPayment(
    tenantId: string,
    charge: Charge,
    p: {
      amountCents: number;
      method: PaymentMethod;
      paidAt?: string;
      key: string;
      userId: string | null;
    },
  ): Promise<{
    principalPaid: number;
    feesPaid: number;
    alreadyApplied: boolean;
  }> {
    const refP = `cob:${p.key}:p`;
    const refF = `cob:${p.key}:f`;
    const settings = await this.settings.find(tenantId);
    // Late fees accrue until the payment date, not until the moment the payment is recorded.
    const asOf = p.paidAt ? new Date(`${p.paidAt}T12:00:00Z`) : new Date();
    return this.dataSource.transaction(async (m) => {
      // Lock first: concurrent same-key requests serialize and the losers see the winner's payment.
      await this.finance.lockTitle(m, tenantId, charge.titleId);
      const title = await this.finance.getTitle(tenantId, charge.titleId, m);
      const prior = await m.findOneBy(FinancialTitlePayment, {
        tenantId,
        externalRef: refP,
      });
      if (prior) {
        if (prior.titleId !== title.id)
          throw new ConflictException({
            code: 'EXTERNAL_REF_REUSED',
            message: 'Chave de idempotência já usada em outro título',
          });
        const fee = await m.findOneBy(FinancialTitlePayment, {
          tenantId,
          externalRef: refF,
        });
        return {
          principalPaid: Number(prior.amount),
          feesPaid: fee ? Number(fee.amount) : 0,
          alreadyApplied: true,
        };
      }
      if (!OPEN.includes(title.status))
        throw new ConflictException({
          code: 'TITLE_NOT_OPEN',
          message: 'O título não está em aberto',
        });
      const { balanceCents, feeCents } = amountsFor(title, settings, asOf);
      const alloc = allocatePayment(p.amountCents, balanceCents, feeCents);
      if (!alloc)
        throw new UnprocessableEntityException({
          code: 'AMOUNT_EXCEEDS_BALANCE',
          balance: fromCents(balanceCents + feeCents),
          message: 'O valor excede o saldo em aberto mais encargos',
        });
      const base = {
        paymentMethod: p.method,
        paidAt: p.paidAt,
        source: 'cobranca' as const,
        registerCash: false, // TECHPLAN: charge payments never touch the cash register
      };
      await this.finance.settle(
        tenantId,
        title.id,
        { ...base, amount: fromCents(alloc.principalCents), externalRef: refP },
        p.userId,
        m,
      );
      if (alloc.feeCents > 0) {
        const [feeTitle] = await this.finance.createTitles(
          tenantId,
          {
            type: 'receber',
            description: `Multa e juros — ${title.description}`.slice(0, 200),
            categoryId: await ensureSystemCategory(
              m,
              tenantId,
              'Juros e multas recebidos',
            ),
            customerId: title.customerId,
            dueDate: localDay(new Date()).date,
            amount: fromCents(alloc.feeCents),
          },
          p.userId,
          m,
        );
        await this.finance.settle(
          tenantId,
          feeTitle.id,
          { ...base, amount: fromCents(alloc.feeCents), externalRef: refF },
          p.userId,
          m,
        );
      }
      return {
        principalPaid: fromCents(alloc.principalCents),
        feesPaid: fromCents(alloc.feeCents),
        alreadyApplied: false,
      };
    });
  }

  async pay(
    tenantId: string,
    userId: string,
    id: string,
    dto: ChargePaymentDto,
  ) {
    const charge = await this.load(tenantId, id);
    if (charge.status === 'cancelada')
      throw new ConflictException({
        code: 'CHARGE_CANCELLED',
        message: 'Cobrança cancelada',
      });
    const r = await this.applyPayment(tenantId, charge, {
      amountCents: toCents(dto.amount),
      method: dto.paymentMethod,
      paidAt: dto.paidAt,
      key: dto.idempotencyKey,
      userId,
    });
    return { charge: await this.viewOne(tenantId, charge), ...r };
  }

  /** Provider webhook (STUB): authenticated by the adapter, idempotent on the event id. */
  async webhook(
    providerName: string,
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer | undefined,
  ): Promise<{ ok: true }> {
    if (providerName.toUpperCase() !== this.provider.name)
      throw new NotFoundException();
    const ev = this.provider.parseWebhook(headers, rawBody);
    const charge = await this.dataSource.manager.findOneBy(Charge, {
      txid: ev.txid,
    });
    if (
      !charge ||
      !(await this.entitlements.isEnabled(charge.tenantId, ModuleKey.COBRANCA))
    )
      throw notFound();
    await this.applyPayment(charge.tenantId, charge, {
      amountCents: ev.amountCents,
      method: PaymentMethod.PIX,
      paidAt: localDay(new Date(ev.paidAt)).date,
      key: `${providerName.toLowerCase()}:${ev.eventId}`,
      userId: null,
    });
    return { ok: true };
  }

  // ---------- public ----------

  async publicView(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound();
    const charge = await this.dataSource.manager.findOneBy(Charge, { token });
    if (
      !charge ||
      !(await this.entitlements.isEnabled(charge.tenantId, ModuleKey.COBRANCA))
    )
      throw notFound();
    const title = await this.finance.getTitle(charge.tenantId, charge.titleId);
    const v = (await this.toViews(charge.tenantId, [{ charge, title }]))[0];
    if (v.state === 'expirada')
      throw new GoneException({
        code: 'CHARGE_EXPIRED',
        message: 'Cobrança expirada',
      });
    const [tenant] = await this.dataSource.query<{ name: string }[]>(
      `SELECT name FROM tenants WHERE id = $1`,
      [charge.tenantId],
    );
    return {
      state: v.state,
      tenantName: tenant?.name ?? '',
      customerFirstName: v.title.customerName?.trim().split(/\s+/)[0] ?? null,
      description: v.title.description,
      dueDate: v.title.dueDate,
      balance: v.title.balance,
      fees: v.fees,
      amountDue: v.amountDue,
      brCode: v.brCode,
      paidAt: v.paidAt,
    };
  }
}
