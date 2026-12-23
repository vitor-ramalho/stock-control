// All amounts are integer cents; percentages are applied in integer math (hundredths of a percent).
const divHalfUp = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d));

export interface LateFees {
  fineCents: number;
  interestCents: number;
  totalCents: number;
}

export function computeLateFees(
  balanceCents: number,
  daysLate: number,
  finePct: number,
  interestPctMonth: number,
): LateFees {
  if (daysLate <= 0 || balanceCents <= 0)
    return { fineCents: 0, interestCents: 0, totalCents: 0 };
  const f = Math.round(finePct * 100);
  const i = Math.round(interestPctMonth * 100);
  const fineCents = divHalfUp(balanceCents * f, 10_000);
  const interestCents = divHalfUp(balanceCents * i * daysLate, 10_000 * 30);
  return { fineCents, interestCents, totalCents: fineCents + interestCents };
}

/** Principal first, the excess goes to fees; null when invalid or above balance+fees. */
export function allocatePayment(
  amountCents: number,
  balanceCents: number,
  feeCents: number,
): { principalCents: number; feeCents: number } | null {
  if (!Number.isInteger(amountCents) || amountCents <= 0) return null;
  if (amountCents > balanceCents + feeCents) return null;
  const principalCents = Math.min(amountCents, balanceCents);
  return { principalCents, feeCents: amountCents - principalCents };
}
