export type RuleType = 'per_visit' | 'per_amount';
export type RedeemMode = 'reset' | 'subtract';
export type MovementKind = 'credit' | 'reversal' | 'redeem' | 'adjust';
export type MovementOrigin = 'manual' | 'caixa' | 'agendador' | 'qr' | 'web';

export interface PointsRule {
  ruleType: RuleType;
  amountPerPointCents: number | null;
}

/** R1: per_visit = 1 per event; per_amount = floor(amount / X), 0 below X or without an amount. */
export function pointsFor(
  rule: PointsRule,
  amountCents?: number | null,
): number {
  if (rule.ruleType === 'per_visit') return 1;
  if (!rule.amountPerPointCents || !amountCents || amountCents <= 0) return 0;
  return Math.floor(amountCents / rule.amountPerPointCents);
}

/** R2: points taken by a redeem, or null when the goal is not reached. */
export function redeemCost(
  points: number,
  goal: number,
  mode: RedeemMode,
): number | null {
  if (points < goal) return null;
  return mode === 'reset' ? points : goal;
}

/** R3: a reversal never takes the balance below zero; returns the points actually removed. */
export function reversalCost(credited: number, balance: number): number {
  return Math.max(0, Math.min(credited, balance));
}

export const UNDO_WINDOW_MS = 15 * 60_000;

/** "8/10 — faltam 2 pro prêmio" (card copy shared by passes and the web card). */
export function progressText(points: number, goal: number): string {
  const left = goal - points;
  return left > 0
    ? `${points}/${goal} — faltam ${left} pro prêmio`
    : `${points}/${goal} — prêmio liberado!`;
}

/** v1.3 location check: a scan counts within the program radius plus 200 m of GPS slack. */
export const LOCATION_SLACK_M = 200;

/** Great-circle distance in metres (haversine). */
export function distanceM(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}
