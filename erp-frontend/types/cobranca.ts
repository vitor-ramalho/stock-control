// Frozen API contract (docs/specs/cobranca/TECHPLAN.md). Money is a number in reais.
export type ChargeState = 'ativa' | 'paga' | 'cancelada' | 'expirada';
export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'telefone' | 'evp';
export type ReminderKind = 'antes' | 'hoje' | 'atraso';

export interface Fees {
  fine: number;
  interest: number;
  total: number;
  daysLate: number;
}

export interface ChargeView {
  id: string;
  titleId: string;
  state: ChargeState;
  link: string;
  txid: string;
  provider: 'STATIC_PIX' | 'STUB';
  expiresAt: string;
  paidAt: string | null;
  createdAt: string;
  title: {
    description: string;
    dueDate: string;
    amount: number;
    paidAmount: number;
    balance: number;
    status: string;
    overdue: boolean;
    origin: string;
    customerId: string | null;
    customerName: string | null;
    customerPhone: string | null;
  };
  fees: Fees | null;
  amountDue: number;
  brCode: string | null;
  waUrl: string | null;
}

export type ChargeTemplates = Record<ReminderKind, string>;

export interface ChargeSettings {
  configured?: true;
  pixKeyType: PixKeyType;
  pixKey: string;
  merchantName: string;
  merchantCity: string;
  templates: ChargeTemplates;
  reminderOffsets: number[];
  feesEnabled: boolean;
  finePct: number;
  interestPctMonth: number;
}

export type ChargeSettingsResponse = ChargeSettings | { configured: false };

export interface ReminderItem {
  chargeId: string;
  titleId: string;
  customerName: string | null;
  phone: string | null;
  amountDue: number;
  dueDate: string;
  waUrl: string | null;
}

export interface ReminderGroup {
  offset: number;
  kind: ReminderKind;
  items: ReminderItem[];
}

export interface OverdueRow {
  titleId: string;
  chargeId: string | null;
  description: string;
  dueDate: string;
  daysLate: number;
  balance: number;
  fine: number;
  interest: number;
  total: number;
}

export interface OverdueCustomer {
  customerId: string | null;
  name: string;
  phone: string | null;
  total: number;
  rows: OverdueRow[];
}

export interface OverdueView {
  kpis: { totalOverdue: number; customers: number; oldestDaysLate: number };
  customers: OverdueCustomer[];
}

export interface PaymentInput {
  amount: number;
  paymentMethod: string;
  paidAt?: string;
  idempotencyKey: string;
}

export interface PaymentResult {
  charge: ChargeView;
  principalPaid: number;
  feesPaid: number;
  alreadyApplied: boolean;
}

/** GET /public/charges/:token (no PII beyond first name). */
export interface PublicCharge {
  state: 'ativa' | 'paga' | 'cancelada';
  tenantName: string;
  customerFirstName: string | null;
  description: string;
  dueDate: string;
  balance: number;
  fees: Fees | null;
  amountDue: number;
  brCode: string | null;
  paidAt: string | null;
}
