import { fitsBalance, titleState } from './finance-settle';

describe('titleState (AC11)', () => {
  const amount = 150000;
  it('aberto -> parcial -> pago, paidAt is the last payment date', () => {
    expect(titleState(amount, [])).toEqual({
      paidCents: 0,
      status: 'aberto',
      paidAt: null,
    });
    const p1 = { amountCents: 50000, paidAt: '2027-01-05' };
    expect(titleState(amount, [p1])).toEqual({
      paidCents: 50000,
      status: 'parcial',
      paidAt: '2027-01-05',
    });
    const p2 = { amountCents: 100000, paidAt: '2027-01-03' };
    expect(titleState(amount, [p1, p2])).toEqual({
      paidCents: 150000,
      status: 'pago',
      paidAt: '2027-01-05',
    });
  });

  it('estorno (payment removed from the active set) moves back', () => {
    expect(titleState(amount, [])).toMatchObject({ status: 'aberto' });
  });
});

describe('fitsBalance', () => {
  it('rejects zero, negative and above-balance amounts', () => {
    expect(fitsBalance(100000, 150000, 50000)).toBe(true);
    expect(fitsBalance(100001, 150000, 50000)).toBe(false);
    expect(fitsBalance(0, 150000, 0)).toBe(false);
    expect(fitsBalance(-1, 150000, 0)).toBe(false);
  });
});
