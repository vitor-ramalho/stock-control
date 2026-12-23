import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { localDay } from '../recurrence/recurrence-schedule';
import { addDays } from './finance-schedule';
import { fromCents, toCents } from './money';

type Group = 'day' | 'month';
interface Row {
  k: string;
  type: string;
  s: string;
}

// Timestamps are UTC-naive: bucket them by the local (Sao_Paulo) calendar day.
const LOCAL_TS = (col: string) =>
  `(${col} AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date`;
const keyOf = (dateExpr: string, g: Group) =>
  `to_char(${dateExpr}, '${g === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM'}')`;

const isDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export interface DreSide {
  category: string;
  amount: number;
}
export interface DreMonth {
  month: string;
  receitas: DreSide[];
  despesas: DreSide[];
  totalReceitas: number;
  totalDespesas: number;
  result: number;
}

const AVULSO = 'Caixa (avulso)';

@Injectable()
export class FinanceReportsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async cashFlow(
    tenantId: string,
    from: string,
    to: string,
    groupBy: Group = 'day',
  ) {
    if (!isDate(from) || !isDate(to) || from > to) {
      throw new BadRequestException('Período inválido');
    }
    if (daysBetween(from, to) > 366) {
      throw new BadRequestException('O período não pode exceder 366 dias');
    }
    const today = localDay(new Date()).date;
    const g = groupBy;
    const [sales, payments, entries, forecast, overdue] = await Promise.all([
      this.ds.query<Row[]>(
        `SELECT ${keyOf(LOCAL_TS('"createdAt"'), g)} AS k, 'in' AS type, SUM(total)::text AS s
           FROM sales WHERE "tenantId" = $1 AND status = 'closed'
            AND ${LOCAL_TS('"createdAt"')} BETWEEN $2 AND $3 GROUP BY 1`,
        [tenantId, from, to],
      ),
      this.ds.query<Row[]>(
        `SELECT ${keyOf('p."paidAt"', g)} AS k, CASE t.type WHEN 'receber' THEN 'in' ELSE 'out' END AS type,
                SUM(p.amount)::text AS s
           FROM financial_title_payments p JOIN financial_titles t ON t.id = p."titleId"
          WHERE p."tenantId" = $1 AND p."reversedAt" IS NULL AND p."paidAt" BETWEEN $2 AND $3
          GROUP BY 1, 2`,
        [tenantId, from, to],
      ),
      this.ds.query<Row[]>(
        `SELECT ${keyOf(LOCAL_TS('"createdAt"'), g)} AS k, type::text AS type, SUM(value)::text AS s
           FROM financial_entries
          WHERE "tenantId" = $1 AND "saleId" IS NULL AND "titleId" IS NULL
            AND ${LOCAL_TS('"createdAt"')} BETWEEN $2 AND $3 GROUP BY 1, 2`,
        [tenantId, from, to],
      ),
      // forecast = open balance not yet due-passed; overdue balances live in "Vencidos"
      this.ds.query<Row[]>(
        `SELECT ${keyOf('"dueDate"', g)} AS k, CASE type WHEN 'receber' THEN 'in' ELSE 'out' END AS type,
                SUM(amount - "paidAmount")::text AS s
           FROM financial_titles
          WHERE "tenantId" = $1 AND status IN ('aberto','parcial')
            AND "dueDate" >= GREATEST($2::date, $4::date) AND "dueDate" <= $3
          GROUP BY 1, 2`,
        [tenantId, from, to, today],
      ),
      this.ds.query<Row[]>(
        `SELECT '' AS k, CASE type WHEN 'receber' THEN 'in' ELSE 'out' END AS type,
                SUM(amount - "paidAmount")::text AS s
           FROM financial_titles
          WHERE "tenantId" = $1 AND status IN ('aberto','parcial') AND "dueDate" < $2
          GROUP BY 2`,
        [tenantId, today],
      ),
    ]);

    const acc = new Map<
      string,
      { rIn: number; rOut: number; fIn: number; fOut: number }
    >();
    for (const k of this.bucketKeys(from, to, g)) {
      acc.set(k, { rIn: 0, rOut: 0, fIn: 0, fOut: 0 });
    }
    const add = (
      rows: Row[],
      inField: 'rIn' | 'fIn',
      outField: 'rOut' | 'fOut',
    ) => {
      for (const r of rows) {
        const b = acc.get(r.k);
        if (b) b[r.type === 'in' ? inField : outField] += toCents(r.s);
      }
    };
    add(sales, 'rIn', 'rOut');
    add(payments, 'rIn', 'rOut');
    add(entries, 'rIn', 'rOut');
    add(forecast, 'fIn', 'fOut');

    let running = 0;
    const totals = { rIn: 0, rOut: 0, fIn: 0, fOut: 0 };
    const buckets = [...acc].map(([key, b]) => {
      running += b.rIn - b.rOut;
      totals.rIn += b.rIn;
      totals.rOut += b.rOut;
      totals.fIn += b.fIn;
      totals.fOut += b.fOut;
      return {
        key,
        realizedIn: fromCents(b.rIn),
        realizedOut: fromCents(b.rOut),
        forecastIn: fromCents(b.fIn),
        forecastOut: fromCents(b.fOut),
        balance: fromCents(running),
      };
    });
    const od = (t: string) =>
      fromCents(
        overdue
          .filter((r) => r.type === t)
          .reduce((s, r) => s + toCents(r.s), 0),
      );
    return {
      buckets,
      overdue: { in: od('in'), out: od('out') },
      totals: {
        realizedIn: fromCents(totals.rIn),
        realizedOut: fromCents(totals.rOut),
        forecastIn: fromCents(totals.fIn),
        forecastOut: fromCents(totals.fOut),
      },
    };
  }

  async dre(tenantId: string, month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException('Mês inválido (YYYY-MM)');
    }
    const prev = this.shiftMonth(month, -1);
    const [current, previous] = await Promise.all([
      this.dreMonth(tenantId, month),
      this.dreMonth(tenantId, prev),
    ]);
    return { ...current, previous };
  }

  async summary(tenantId: string) {
    const today = localDay(new Date());
    const rows = await this.ds.query<
      { type: string; bucket: string; n: number; s: string }[]
    >(
      `SELECT type, CASE WHEN "dueDate" = $2 THEN 'today' ELSE 'overdue' END AS bucket,
              count(*)::int AS n, SUM(amount - "paidAmount")::text AS s
         FROM financial_titles
        WHERE "tenantId" = $1 AND status IN ('aberto','parcial') AND "dueDate" <= $2
        GROUP BY 1, 2`,
      [tenantId, today.date],
    );
    const pick = (type: string, bucket: string) => {
      const r = rows.find((x) => x.type === type && x.bucket === bucket);
      return { count: r?.n ?? 0, sum: fromCents(r ? toCents(r.s) : 0) };
    };
    const first = `${today.competence}-01`;
    const last = addDays(this.shiftMonth(today.competence, 1) + '-01', -1);
    const flow = await this.cashFlow(tenantId, first, last, 'month');
    const t = flow.totals;
    return {
      today: today.date,
      payToday: pick('pagar', 'today'),
      receiveToday: pick('receber', 'today'),
      overduePay: pick('pagar', 'overdue'),
      overdueReceive: pick('receber', 'overdue'),
      // realized net of the month so far + open balances still to fall due this month
      monthProjected: fromCents(
        toCents(t.realizedIn) -
          toCents(t.realizedOut) +
          toCents(t.forecastIn) -
          toCents(t.forecastOut),
      ),
    };
  }

  // ---------- internals ----------

  /** Cash basis: sales + receber payments (+ avulso in) vs pagar payments (+ avulso out). */
  private async dreMonth(tenantId: string, month: string): Promise<DreMonth> {
    const from = `${month}-01`;
    const to = addDays(`${this.shiftMonth(month, 1)}-01`, -1);
    const [sales, payments, entries] = await Promise.all([
      this.ds.query<{ s: string }[]>(
        `SELECT SUM(total)::text AS s FROM sales
          WHERE "tenantId" = $1 AND status = 'closed' AND ${LOCAL_TS('"createdAt"')} BETWEEN $2 AND $3`,
        [tenantId, from, to],
      ),
      this.ds.query<{ category: string; type: string; s: string }[]>(
        `SELECT c.name AS category, t.type, SUM(p.amount)::text AS s
           FROM financial_title_payments p
           JOIN financial_titles t ON t.id = p."titleId"
           JOIN financial_categories c ON c.id = t."categoryId"
          WHERE p."tenantId" = $1 AND p."reversedAt" IS NULL AND p."paidAt" BETWEEN $2 AND $3
          GROUP BY 1, 2`,
        [tenantId, from, to],
      ),
      this.ds.query<{ type: string; s: string }[]>(
        `SELECT type::text AS type, SUM(value)::text AS s FROM financial_entries
          WHERE "tenantId" = $1 AND "saleId" IS NULL AND "titleId" IS NULL
            AND ${LOCAL_TS('"createdAt"')} BETWEEN $2 AND $3 GROUP BY 1`,
        [tenantId, from, to],
      ),
    ]);
    const receitas = new Map<string, number>();
    const despesas = new Map<string, number>();
    const bump = (m: Map<string, number>, k: string, cents: number) => {
      if (cents) m.set(k, (m.get(k) ?? 0) + cents);
    };
    bump(receitas, 'Vendas', toCents(sales[0]?.s ?? 0));
    for (const p of payments) {
      bump(
        p.type === 'receber' ? receitas : despesas,
        p.category,
        toCents(p.s),
      );
    }
    for (const e of entries) {
      bump(e.type === 'in' ? receitas : despesas, AVULSO, toCents(e.s));
    }
    const list = (m: Map<string, number>): DreSide[] =>
      [...m]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([category, c]) => ({ category, amount: fromCents(c) }));
    const sum = (m: Map<string, number>) =>
      [...m.values()].reduce((s, c) => s + c, 0);
    return {
      month,
      receitas: list(receitas),
      despesas: list(despesas),
      totalReceitas: fromCents(sum(receitas)),
      totalDespesas: fromCents(sum(despesas)),
      result: fromCents(sum(receitas) - sum(despesas)),
    };
  }

  private shiftMonth(month: string, n: number): string {
    const m = Number(month.slice(5)) - 1 + n;
    const y = Number(month.slice(0, 4)) + Math.floor(m / 12);
    return `${y}-${String((((m % 12) + 12) % 12) + 1).padStart(2, '0')}`;
  }

  /** Every bucket key of the range, so empty days/months still render. */
  private bucketKeys(from: string, to: string, g: Group): string[] {
    if (g === 'day') {
      const keys: string[] = [];
      for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d);
      return keys;
    }
    const keys: string[] = [];
    for (
      let m = from.slice(0, 7);
      m <= to.slice(0, 7);
      m = this.shiftMonth(m, 1)
    ) {
      keys.push(m);
    }
    return keys;
  }
}
