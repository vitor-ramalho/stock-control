import { EntryType } from '../financial-entry/entities/financial-entry.entity';

export interface CashSummaryEntry {
  type: EntryType;
  value: number | string;
  category?: string | null;
  paymentMethod?: string | null;
  saleId?: string | null;
}

export interface CashSummary {
  initialBalance: number;
  /** Closed sales by payment method (cash, pix, credit_card, debit_card...). */
  salesByMethod: Record<string, number>;
  salesTotal: number;
  salesCount: number;
  /** Manual cash movements (reinforcement / withdrawal), sales excluded. */
  cashIn: number;
  cashOut: number;
  /** Physical cash that should be in the drawer. */
  expectedCash: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const isSale = (e: CashSummaryEntry) => !!e.saleId || e.category === 'sales';

/** Legacy manual entries have no method: they were cash movements. */
const isCash = (e: CashSummaryEntry) =>
  !e.paymentMethod || e.paymentMethod === 'cash';

/**
 * Drawer cash = opening + cash sales + cash reinforcements - cash withdrawals.
 * PIX/card never enter the drawer; they are reported in salesByMethod only.
 * Sale entries carry the sale total, so change given back is already netted out.
 */
export function computeCashSummary(
  initialBalance: number | string,
  entries: CashSummaryEntry[],
): CashSummary {
  const salesByMethod: Record<string, number> = {};
  const saleIds = new Set<string>();
  let salesEntries = 0;
  let cashIn = 0;
  let cashOut = 0;

  for (const e of entries) {
    const value = Number(e.value);
    const sign = e.type === EntryType.OUT ? -1 : 1;
    if (isSale(e)) {
      const method = e.paymentMethod || 'cash';
      salesByMethod[method] = round2(
        (salesByMethod[method] ?? 0) + sign * value,
      );
      if (e.saleId) saleIds.add(e.saleId);
      else salesEntries++;
    } else if (isCash(e)) {
      if (sign > 0) cashIn += value;
      else cashOut += value;
    }
  }

  const salesTotal = Object.values(salesByMethod).reduce((s, v) => s + v, 0);
  const opening = Number(initialBalance);

  return {
    initialBalance: opening,
    salesByMethod,
    salesTotal: round2(salesTotal),
    salesCount: saleIds.size + salesEntries,
    cashIn: round2(cashIn),
    cashOut: round2(cashOut),
    expectedCash: round2(
      opening + (salesByMethod.cash ?? 0) + cashIn - cashOut,
    ),
  };
}
