import { computeCashSummary } from './cash-summary';
import { EntryType } from '../financial-entry/entities/financial-entry.entity';

describe('computeCashSummary', () => {
  it('keeps PIX/card out of the drawer and reports them by method', () => {
    // QA case: opening + cash sales = 191,27 in the drawer; a 36,39 PIX sale must not count
    const s = computeCashSummary('100.00', [
      {
        type: EntryType.IN,
        value: '91.27',
        category: 'sales',
        paymentMethod: 'cash',
        saleId: 's1',
      },
      {
        type: EntryType.IN,
        value: '36.39',
        category: 'sales',
        paymentMethod: 'pix',
        saleId: 's2',
      },
      {
        type: EntryType.IN,
        value: 10,
        category: 'sales',
        paymentMethod: 'credit_card',
        saleId: 's3',
      },
    ]);
    expect(s.expectedCash).toBe(191.27);
    expect(s.salesByMethod).toEqual({
      cash: 91.27,
      pix: 36.39,
      credit_card: 10,
    });
    expect(s.salesTotal).toBe(137.66);
    expect(s.salesCount).toBe(3);
  });

  it('adds cash reinforcements, subtracts cash withdrawals, ignores non-cash manual entries', () => {
    const s = computeCashSummary(50, [
      {
        type: EntryType.IN,
        value: 20,
        category: 'other',
        paymentMethod: 'cash',
      },
      { type: EntryType.IN, value: 5, category: 'other' }, // legacy: no method = cash
      {
        type: EntryType.OUT,
        value: 30,
        category: 'expense',
        paymentMethod: 'cash',
      },
      {
        type: EntryType.IN,
        value: 99,
        category: 'other',
        paymentMethod: 'pix',
      },
    ]);
    expect(s).toMatchObject({
      cashIn: 25,
      cashOut: 30,
      expectedCash: 45,
      salesCount: 0,
      salesTotal: 0,
    });
  });

  it('counts the opening balance alone when there are no entries', () => {
    expect(computeCashSummary(0, []).expectedCash).toBe(0);
  });
});
