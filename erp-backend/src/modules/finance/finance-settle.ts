import { TitleStatus } from './entities/financial-title.entity';

export interface ActivePayment {
  amountCents: number;
  paidAt: string; // YYYY-MM-DD
}

/** Derives paidAmount/status/paidAt from the non-reversed payments of a title. */
export function titleState(
  amountCents: number,
  active: ActivePayment[],
): { paidCents: number; status: TitleStatus; paidAt: string | null } {
  const paidCents = active.reduce((s, p) => s + p.amountCents, 0);
  const paidAt = active.reduce<string | null>(
    (max, p) => (max === null || p.paidAt > max ? p.paidAt : max),
    null,
  );
  const status: TitleStatus =
    paidCents <= 0 ? 'aberto' : paidCents >= amountCents ? 'pago' : 'parcial';
  return { paidCents, status, paidAt };
}

/** True when a settle of `cents` fits the open balance (0 < cents <= balance). */
export const fitsBalance = (
  cents: number,
  amountCents: number,
  paidCents: number,
): boolean => cents > 0 && cents <= amountCents - paidCents;
