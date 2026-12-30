import type { MovementOrigin, RuleType } from '../types/loyalty';

export const ORIGIN_LABEL: Record<MovementOrigin, string> = {
  manual: 'Manual',
  caixa: 'Caixa',
  agendador: 'Agendador',
  qr: 'QR',
  web: 'Cliente',
};

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "+5531999990001" → "(31) 9••••-0001". Display only. */
export function maskPhone(e164: string | null): string {
  const m = /^\+55(\d{2})(\d)\d{4}(\d{4})$/.exec(e164 ?? '');
  return m ? `(${m[1]}) ${m[2]}••••-${m[3]}` : '';
}

/** Typing mask "(31) 99999-0000". Display only: the server normalizes and validates. */
export function phoneInputMask(value: string): string {
  let d = value.replace(/\D/g, '');
  // Autofill brings the country code along.
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  const cut = d.length === 11 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, cut)}-${d.slice(cut)}`;
}

/** Preview of the server's R1 rule, for the "Creditar +N" label. */
export function creditPreview(rule: { ruleType: RuleType; amountPerPointCents: number | null }, amountCents: number): number {
  if (rule.ruleType === 'per_visit') return 1;
  return rule.amountPerPointCents ? Math.floor(amountCents / rule.amountPerPointCents) : 0;
}

/** Same copy as the server's progressText (passes and web card). */
export function progressText(points: number, goal: number): string {
  const left = goal - points;
  return left > 0 ? `${points}/${goal} — faltam ${left} pro prêmio` : `${points}/${goal} — prêmio liberado!`;
}

/** Stamp card ("cartela"), same rule as the server: one box per visit while they fit. */
export const isStampCard = (p: { ruleType: RuleType; goal: number }) => p.ruleType === 'per_visit' && p.goal <= 12;

export const stampFilled = (points: number, goal: number) => Math.min(points, goal);

export const pointsLabel = (n: number) => `${n} ${Math.abs(n) === 1 ? 'ponto' : 'pontos'}`;
export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Black or white text over the tenant's program color, whichever contrasts more (WCAG luminance). */
export function textOn(hex: string): '#000000' | '#ffffff' {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}
