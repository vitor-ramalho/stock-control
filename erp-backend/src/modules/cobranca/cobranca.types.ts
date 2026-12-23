import { ChargeState } from './charge-state';
import { ReminderKind, ReminderTemplates } from './reminders';
import { PixKeyType } from './pix-key';

export interface ChargeSettingsView {
  configured: true;
  pixKeyType: PixKeyType;
  pixKey: string;
  merchantName: string;
  merchantCity: string;
  templates: ReminderTemplates;
  reminderOffsets: number[];
  feesEnabled: boolean;
  finePct: number;
  interestPctMonth: number;
  updatedAt: Date;
}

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
  expiresAt: Date;
  paidAt: Date | null;
  createdAt: Date;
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
