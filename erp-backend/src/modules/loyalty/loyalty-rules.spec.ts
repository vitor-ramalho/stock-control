import {
  distanceM,
  pointsFor,
  progressText,
  redeemCost,
  reversalCost,
} from './loyalty-rules';

describe('loyalty rules', () => {
  it('per_visit gives 1 point whatever the amount', () => {
    const r = { ruleType: 'per_visit' as const, amountPerPointCents: null };
    expect(pointsFor(r)).toBe(1);
    expect(pointsFor(r, 99999)).toBe(1);
  });

  it('per_amount floors amount / X and gives 0 below X or without amount', () => {
    const r = { ruleType: 'per_amount' as const, amountPerPointCents: 1000 };
    expect(pointsFor(r, 5000)).toBe(5);
    expect(pointsFor(r, 5999)).toBe(5);
    expect(pointsFor(r, 999)).toBe(0);
    expect(pointsFor(r, undefined)).toBe(0);
    expect(pointsFor(r, -100)).toBe(0);
  });

  it('redeem only at the goal; reset takes all, subtract takes the goal', () => {
    expect(redeemCost(9, 10, 'reset')).toBeNull();
    expect(redeemCost(12, 10, 'reset')).toBe(12);
    expect(redeemCost(12, 10, 'subtract')).toBe(10);
    expect(redeemCost(10, 10, 'subtract')).toBe(10);
  });

  it('reversal never goes below zero', () => {
    expect(reversalCost(5, 10)).toBe(5);
    expect(reversalCost(5, 3)).toBe(3);
    expect(reversalCost(5, 0)).toBe(0);
  });

  it('progress copy', () => {
    expect(progressText(8, 10)).toBe('8/10 — faltam 2 pro prêmio');
    expect(progressText(10, 10)).toBe('10/10 — prêmio liberado!');
  });

  it('distanceM: ~111 m per 0.001° of latitude, 0 for the same point', () => {
    const shop = { lat: -19.9245, lng: -43.9352 };
    expect(distanceM(shop, shop)).toBe(0);
    expect(distanceM(shop, { lat: -19.9255, lng: -43.9352 })).toBeCloseTo(
      111,
      0,
    );
  });
});
