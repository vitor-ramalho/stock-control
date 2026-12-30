export type RuleType = 'per_visit' | 'per_amount';
export type RedeemMode = 'reset' | 'subtract';
export type MovementKind = 'credit' | 'reversal' | 'redeem' | 'adjust';
export type MovementOrigin = 'manual' | 'caixa' | 'agendador' | 'qr' | 'web';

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
  ruleType: RuleType;
  goal: number;
  rewardDescription: string;
  ruleText: string;
  termsText: string | null;
  contactText: string | null;
  /** v1.3: the scan asks for the browser position first. */
  locationRequired: boolean;
}

export type PublicProgramResponse =
  | { available: true; tenantName: string; program: PublicProgram; hasCard: boolean }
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
  /** Only the browser holding the card cookie may redeem or delete. */
  canManage: boolean;
}

/** Re-enrollment or scan by phone from another browser: no name, no token. */
export interface MinimalCard {
  initial: string;
  points: number;
  goal: number;
  progressText: string;
}

export type EnrollResponse =
  | { token: string; created: boolean }
  | { created: false; minimal: MinimalCard; wallet: { google: string | null } };

export type ScanResponse =
  | { status: 'need_phone' }
  | { status: 'need_enroll' }
  | {
      status: 'credited';
      added: number;
      card?: PublicCardResponse['card'];
      token?: string;
      minimal?: MinimalCard;
      wallet: { google: string | null };
    };

export interface SelfRedeemResponse {
  status: 'redeemed' | 'duplicate';
  reward: string;
  points: number;
  redeemedAt: string;
}
