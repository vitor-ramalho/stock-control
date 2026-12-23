import { PaymentMethod } from '../pos/entities/sale.entity';
import { CategoryKind } from './finance-categories.seed';
import { PaymentSource } from './entities/financial-title-payment.entity';
import {
  TitleOrigin,
  TitleStatus,
  TitleType,
} from './entities/financial-title.entity';

export interface CategoryView {
  id: string;
  name: string;
  kind: CategoryKind;
  active: boolean;
  isSystem: boolean;
  inUse: boolean;
}

export interface TitleView {
  id: string;
  type: TitleType;
  description: string;
  categoryId: string;
  categoryName: string;
  customerId: string | null;
  customerName: string | null;
  counterpartyName: string | null;
  dueDate: string;
  amount: number;
  paidAmount: number;
  balance: number;
  status: TitleStatus;
  overdue: boolean;
  paidAt: string | null;
  origin: TitleOrigin;
  originId: string | null;
  notes: string | null;
  groupId: string | null;
  installmentNumber: number | null;
  installmentCount: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentView {
  id: string;
  titleId: string;
  amount: number;
  paidAt: string;
  paymentMethod: PaymentMethod;
  source: PaymentSource;
  externalRef: string | null;
  cashEntryId: string | null;
  reversedAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
}

/** Service-level input for creating titles (the HTTP DTO plus origin, used by OS billing / recurrence). */
export interface CreateTitlesInput {
  type: TitleType;
  description: string;
  categoryId: string;
  customerId?: string | null;
  counterpartyName?: string | null;
  dueDate: string;
  amount: number;
  notes?: string | null;
  schedule?: { mode: 'parcelas' | 'repetir'; count: number };
  origin?: TitleOrigin;
  originId?: string | null;
}
