import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { FinanceService } from '../finance/finance.service';
import { TitleView } from '../finance/finance.types';
import { fromCents } from '../finance/money';
import { localDay } from '../recurrence/recurrence-schedule';
import { ChargeSettingsService } from './charge-settings.service';
import { amountsFor, ChargesService } from './charges.service';
import { ReminderGroup } from './cobranca.types';
import { ChargeReminder } from './entities/charge-reminder.entity';
import { Charge } from './entities/charge.entity';
import {
  DEFAULT_REMINDER_OFFSETS,
  dueWindowFor,
  normalizePhone,
  offsetFor,
  reminderKind,
} from './reminders';

@Injectable()
export class ChargeRemindersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly finance: FinanceService,
    private readonly settings: ChargeSettingsService,
    private readonly charges: ChargesService,
  ) {}

  /** Open receivables hitting an offset today, charge created lazily, minus the already reminded. */
  async today(
    tenantId: string,
    userId: string,
  ): Promise<{ date: string; groups: ReminderGroup[] }> {
    const now = new Date();
    const date = localDay(now).date;
    const s = await this.settings.find(tenantId);
    if (!s) return { date, groups: [] };
    const offsets = s.reminderOffsets.length
      ? s.reminderOffsets
      : DEFAULT_REMINDER_OFFSETS;
    const titles = (
      await this.finance.listReceivables(tenantId, {
        status: ['aberto', 'parcial'],
        ...dueWindowFor(offsets, now),
      })
    ).filter((t) => offsets.includes(offsetFor(t.dueDate, now)));
    if (!titles.length) return { date, groups: [] };

    const em = this.dataSource.manager;
    const existing = await em.find(Charge, {
      where: {
        tenantId,
        status: 'ativa',
        titleId: In(titles.map((t) => t.id)),
      },
    });
    const byTitle = new Map(existing.map((c) => [c.titleId, c]));
    const pairs: { charge: Charge; title: TitleView }[] = [];
    for (const title of titles) {
      const charge =
        byTitle.get(title.id) ??
        (await this.charges.ensureCharge(tenantId, title, userId, now));
      pairs.push({ charge, title });
    }
    const reminded = await em.find(ChargeReminder, {
      where: { chargeId: In(pairs.map((p) => p.charge.id)) },
    });
    const done = new Set(reminded.map((r) => `${r.chargeId}:${r.offset}`));
    const views = await this.charges.toViews(tenantId, pairs, now);

    const groups: ReminderGroup[] = offsets
      .slice()
      .sort((a, b) => a - b)
      .map((offset) => ({ offset, kind: reminderKind(offset), items: [] }));
    for (const v of views) {
      const offset = offsetFor(v.title.dueDate, now);
      if (v.state !== 'ativa' || done.has(`${v.id}:${offset}`)) continue;
      groups
        .find((g) => g.offset === offset)
        ?.items.push({
          chargeId: v.id,
          titleId: v.titleId,
          customerName: v.title.customerName,
          phone: normalizePhone(v.title.customerPhone),
          amountDue: v.amountDue,
          dueDate: v.title.dueDate,
          waUrl: v.waUrl,
        });
    }
    return { date, groups: groups.filter((g) => g.items.length) };
  }

  async record(tenantId: string, userId: string, id: string, offset: number) {
    await this.charges.load(tenantId, id);
    const rows: { id: string; at: Date }[] = await this.dataSource.query(
      `INSERT INTO charge_reminders ("tenantId", "chargeId", "offset", "userId")
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id, at`,
      [tenantId, id, offset, userId],
    );
    if (!rows.length)
      throw new ConflictException({
        code: 'ALREADY_REMINDED',
        message: 'Lembrete já registrado para este vencimento',
      });
    return rows[0];
  }

  async overdue(tenantId: string) {
    const now = new Date();
    const [titles, s] = await Promise.all([
      this.finance.listReceivables(tenantId, {
        status: ['aberto', 'parcial'],
        overdue: true,
      }),
      this.settings.find(tenantId),
    ]);
    const charges = titles.length
      ? await this.dataSource.manager.find(Charge, {
          where: {
            tenantId,
            status: 'ativa',
            titleId: In(titles.map((t) => t.id)),
          },
        })
      : [];
    const chargeOf = new Map(charges.map((c) => [c.titleId, c.id]));
    const phones = await this.charges.phones(tenantId, titles);

    const byCustomer = new Map<
      string,
      {
        customerId: string | null;
        name: string;
        phone: string | null;
        totalCents: number;
        rows: object[];
      }
    >();
    let oldest = 0;
    let totalCents = 0;
    for (const t of titles) {
      const { balanceCents, fees, feeCents } = amountsFor(t, s, now);
      const daysLate = offsetFor(t.dueDate, now);
      oldest = Math.max(oldest, daysLate);
      totalCents += balanceCents + feeCents;
      const k = t.customerId ?? `n:${t.counterpartyName ?? ''}`;
      const g = byCustomer.get(k) ?? {
        customerId: t.customerId,
        name: t.customerName ?? t.counterpartyName ?? 'Sem cliente',
        phone: t.customerId ? (phones.get(t.customerId) ?? null) : null,
        totalCents: 0,
        rows: [],
      };
      g.totalCents += balanceCents + feeCents;
      g.rows.push({
        titleId: t.id,
        chargeId: chargeOf.get(t.id) ?? null,
        description: t.description,
        dueDate: t.dueDate,
        daysLate,
        balance: t.balance,
        fine: fees?.fine ?? 0,
        interest: fees?.interest ?? 0,
        total: fromCents(balanceCents + feeCents),
      });
      byCustomer.set(k, g);
    }
    const customers = [...byCustomer.values()]
      .sort((a, b) => b.totalCents - a.totalCents)
      .map(({ totalCents: c, ...g }) => ({ ...g, total: fromCents(c) }));
    return {
      kpis: {
        totalOverdue: fromCents(totalCents),
        customers: customers.length,
        oldestDaysLate: oldest,
      },
      customers,
    };
  }
}
