import { ConflictException } from '@nestjs/common';
import { ServiceOrderStatus as S } from './entities/service-order.entity';
import { nextStatus, ServiceOrderAction } from './service-order-state';
import { computeTotals } from './service-order-totals';
import { formatOsNumber } from './entities/service-order.entity';
import { SequenceService } from './sequence.service';

describe('nextStatus', () => {
  it.each([
    [S.ABERTA, 'start', S.EM_ANDAMENTO],
    [S.EM_ANDAMENTO, 'conclude', S.CONCLUIDA],
    [S.CONCLUIDA, 'bill', S.FATURADA],
    [S.ABERTA, 'cancel', S.CANCELADA],
    [S.EM_ANDAMENTO, 'cancel', S.CANCELADA],
    [S.CONCLUIDA, 'cancel', S.CANCELADA],
  ] as [S, ServiceOrderAction, S][])('%s + %s -> %s', (from, action, to) => {
    expect(nextStatus(from, action)).toBe(to);
  });

  it.each([
    [S.FATURADA, 'cancel'],
    [S.CANCELADA, 'start'],
    [S.ABERTA, 'conclude'],
    [S.ABERTA, 'bill'],
    [S.EM_ANDAMENTO, 'bill'],
    [S.FATURADA, 'start'],
  ] as [S, ServiceOrderAction][])('%s + %s is a 409', (from, action) => {
    expect(() => nextStatus(from, action)).toThrow(ConflictException);
  });
});

describe('computeTotals', () => {
  it('computes item totals, subtotal and total with rounding', () => {
    const r = computeTotals(
      [
        { quantity: 2, unitPrice: 10.1 },
        { quantity: 0.333, unitPrice: 3 },
      ],
      5,
    );
    expect(r.itemTotals).toEqual([20.2, 1]);
    expect(r.subtotal).toBe(21.2);
    expect(r.total).toBe(16.2);
  });
  it('yields a negative total when discount exceeds subtotal (caller rejects)', () => {
    expect(computeTotals([{ quantity: 1, unitPrice: 5 }], 6).total).toBe(-1);
  });
});

describe('numbering', () => {
  it('formats OS-000001', () => {
    expect(formatOsNumber(1)).toBe('OS-000001');
    expect(formatOsNumber(1234567)).toBe('OS-1234567');
  });
  it('SequenceService returns the upserted value', async () => {
    const manager = { query: jest.fn().mockResolvedValue([{ value: 7 }]) };
    const n = await new SequenceService().next(manager as never, 't', 'k');
    expect(n).toBe(7);
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('ON CONFLICT'),
      ['t', 'k'],
    );
  });
});
