import { BadRequestException } from '@nestjs/common';
import { localDay } from '../recurrence/recurrence-schedule';
import { fromCents, toCents } from './money';
import {
  addDays,
  addMonthsClamped,
  isOverdue,
  splitSchedule,
} from './finance-schedule';

describe('splitSchedule', () => {
  it('parcelas: 100,00 in 3 = 33,34/33,33/33,33 with clamped, non-chained dates (AC7)', () => {
    const r = splitSchedule(10000, '2027-01-31', {
      mode: 'parcelas',
      count: 3,
    });
    expect(r.map((i) => i.amountCents)).toEqual([3334, 3333, 3333]);
    expect(r.map((i) => i.dueDate)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
    expect(r.map((i) => i.installmentNumber)).toEqual([1, 2, 3]);
    expect(r[0].installmentCount).toBe(3);
  });

  it('repetir 12 of 1500,00 = 12 full titles on consecutive months (AC8)', () => {
    const r = splitSchedule(150000, '2027-01-10', {
      mode: 'repetir',
      count: 12,
    });
    expect(r).toHaveLength(12);
    expect(new Set(r.map((i) => i.amountCents))).toEqual(new Set([150000]));
    expect(r[11].dueDate).toBe('2027-12-10');
  });

  it('1,00 in 3 puts the remainder on #1; 0,02 in 3 is rejected (no zero installment)', () => {
    const r = splitSchedule(100, '2027-01-10', { mode: 'parcelas', count: 3 });
    expect(r.map((i) => i.amountCents)).toEqual([34, 33, 33]);
    expect(() =>
      splitSchedule(2, '2027-01-10', { mode: 'parcelas', count: 3 }),
    ).toThrow(BadRequestException);
  });

  it('rejects count outside 2-60 and returns a single unnumbered title without schedule', () => {
    for (const count of [1, 61, 2.5]) {
      expect(() =>
        splitSchedule(1000, '2027-01-10', { mode: 'repetir', count }),
      ).toThrow(BadRequestException);
    }
    expect(splitSchedule(1000, '2027-01-10')).toEqual([
      {
        dueDate: '2027-01-10',
        amountCents: 1000,
        installmentNumber: null,
        installmentCount: null,
      },
    ]);
  });
});

describe('addMonthsClamped', () => {
  it('crosses year and handles leap years', () => {
    expect(addMonthsClamped('2027-11-15', 3)).toBe('2028-02-15');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
  });
});

describe('isOverdue (America/Sao_Paulo)', () => {
  const t = { status: 'aberto', dueDate: '2027-01-10' };
  it('is false at 2027-01-11T02:30Z and true at 03:00Z (AC9)', () => {
    expect(isOverdue(t, localDay(new Date('2027-01-11T02:30:00Z')))).toBe(
      false,
    );
    expect(isOverdue(t, localDay(new Date('2027-01-11T03:00:00Z')))).toBe(true);
  });
  it('is never true for pago/cancelado, true for parcial', () => {
    const today = localDay(new Date('2027-02-01T12:00:00Z'));
    expect(isOverdue({ ...t, status: 'pago' }, today)).toBe(false);
    expect(isOverdue({ ...t, status: 'cancelado' }, today)).toBe(false);
    expect(isOverdue({ ...t, status: 'parcial' }, today)).toBe(true);
  });
});

describe('money', () => {
  it('sums in cents without float drift (AC23)', () => {
    expect(fromCents(toCents('0.1') + toCents('0.2'))).toBe(0.3);
    expect(toCents('1500.00')).toBe(150000);
    expect(toCents(19.99)).toBe(1999);
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-12-30', 5)).toBe('2027-01-04');
    expect(addDays('2028-02-27', 2)).toBe('2028-02-29');
    expect(addDays('2027-01-10', 0)).toBe('2027-01-10');
  });
});
