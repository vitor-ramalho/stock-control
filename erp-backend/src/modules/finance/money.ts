/** Money is stored as decimal(12,2) (pg returns strings) and computed in integer cents. */
export const toCents = (v: string | number): number =>
  Math.round(Number(v) * 100);

export const fromCents = (c: number): number => c / 100;
