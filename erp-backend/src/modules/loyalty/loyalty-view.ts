import { LoyaltyCard } from './entities/loyalty-card.entity';
import { LoyaltyProgram } from './entities/loyalty-program.entity';
import { progressText } from './loyalty-rules';

/** Display data shared by the web card and both Wallet passes (no phone, first name only). */
export interface PassData {
  tenantName: string;
  program: LoyaltyProgram;
  card: Pick<
    LoyaltyCard,
    | 'id'
    | 'serial'
    | 'customerName'
    | 'phoneE164'
    | 'points'
    | 'status'
    | 'authToken'
    | 'updatedAt'
  >;
  /** Public web card URL (also the pass back-field link). */
  cardUrl: string;
}

export const firstName = (name: string | null) =>
  (name ?? '').trim().split(/\s+/)[0] || 'Cliente';

export function ruleText(
  p: Pick<LoyaltyProgram, 'ruleType' | 'amountPerPointCents'>,
) {
  if (p.ruleType === 'per_visit') return '1 ponto por compra ou atendimento';
  const brl = ((p.amountPerPointCents ?? 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  return `1 ponto a cada ${brl}`;
}

/** Stamp card ("cartela"): visit programs small enough to draw one box per visit. */
export const isStampCard = (p: Pick<LoyaltyProgram, 'ruleType' | 'goal'>) =>
  p.ruleType === 'per_visit' && p.goal <= 12;

export const stampFilled = (points: number, goal: number) =>
  Math.min(points, goal);

export const passProgress = (d: PassData) =>
  progressText(d.card.points, d.program.goal);

/** "(31) 9••••-0001" from "+5531999990001". */
export function maskPhone(e164: string | null): string | null {
  const m = /^\+55(\d{2})(\d)\d{4}(\d{4})$/.exec(e164 ?? '');
  return m ? `(${m[1]}) ${m[2]}••••-${m[3]}` : null;
}

export function publicProgram(p: LoyaltyProgram) {
  return {
    name: p.name,
    logoUrl: p.logoUrl,
    color: p.color,
    ruleType: p.ruleType,
    goal: p.goal,
    rewardDescription: p.rewardDescription,
    ruleText: ruleText(p),
    termsText: p.termsText,
    contactText: p.contactText,
    /** v1.3: the scan page asks for the browser position before crediting. */
    locationRequired: p.locationCheck && p.lat != null && p.lng != null,
  };
}
