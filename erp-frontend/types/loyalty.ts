export type RuleType = 'per_visit' | 'per_amount';
export type RedeemMode = 'reset' | 'subtract';
export type MovementKind = 'credit' | 'reversal' | 'redeem' | 'adjust';
export type MovementOrigin = 'manual' | 'caixa' | 'agendador';

export interface ProgramInput {
  name: string;
  logoUrl: string | null;
  color: string;
  ruleType: RuleType;
  amountPerPointCents: number | null;
  goal: number;
  rewardDescription: string;
  redeemMode: RedeemMode;
  lat: number | null;
  lng: number | null;
  radiusM: number;
  relevantText: string | null;
  contactText: string | null;
  termsText: string | null;
}

export interface ProgramResponse {
  program: ProgramInput | null;
  slug: string | null;
}

export interface LoyaltyCard {
  id: string;
  serial: string;
  customerName: string | null;
  phoneE164: string | null;
  points: number;
  lastActivityAt: string | null;
  createdAt: string;
}

export interface Movement {
  id: string;
  cardId: string;
  kind: MovementKind;
  origin: MovementOrigin;
  points: number;
  balanceAfter: number;
  reason: string | null;
  createdAt: string;
  customerName: string | null;
  cardStatus: string;
}

export interface Metrics {
  cardsIssued: number;
  cardsActive30d: number;
  rewardsRedeemed: number;
  lastActivityAt: string | null;
  recentCredits: Array<Pick<Movement, 'id' | 'origin' | 'points' | 'createdAt' | 'customerName'>>;
}

export interface LedgerResult {
  status: 'credited' | 'reversed' | 'redeemed' | 'adjusted' | 'duplicate';
  cardId?: string;
  /** Balance after the operation. */
  points: number;
}

export interface PublicProgram {
  name: string;
  logoUrl: string | null;
  color: string;
  goal: number;
  rewardDescription: string;
  ruleText: string;
  termsText: string | null;
  contactText: string | null;
}

export type PublicProgramResponse =
  | { available: true; tenantName: string; program: PublicProgram }
  | { available: false; tenantName: string };

export interface PublicCardResponse {
  available: boolean;
  program: PublicProgram;
  card: {
    firstName: string;
    phoneMasked: string;
    points: number;
    goal: number;
    progressText: string;
    serial: string;
  };
  wallet: { google: string | null; apple: string | null };
}
