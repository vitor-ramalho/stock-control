const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface PricedLine {
  quantity: number;
  unitPrice: number;
}

/** Server-side totals: item total = qty*unitPrice, total = subtotal - discount (>= 0 enforced by caller). */
export function computeTotals(lines: PricedLine[], discount: number) {
  const itemTotals = lines.map((l) => round2(l.quantity * l.unitPrice));
  const subtotal = round2(itemTotals.reduce((a, b) => a + b, 0));
  return { itemTotals, subtotal, total: round2(subtotal - discount) };
}
