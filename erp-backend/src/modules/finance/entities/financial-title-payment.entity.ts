import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PaymentMethod } from '../../pos/entities/sale.entity';

export type PaymentSource = 'manual' | 'cobranca';

@Entity('financial_title_payments')
export class FinancialTitlePayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  tenantId: string;

  @Column('uuid')
  titleId: string;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  /** 'YYYY-MM-DD' local day. */
  @Column({ type: 'date' })
  paidAt: string;

  @Column({ type: 'varchar', length: 20 })
  paymentMethod: PaymentMethod;

  @Column({ type: 'varchar', length: 10, default: 'manual' })
  source: PaymentSource;

  @Column({ type: 'varchar', length: 120, nullable: true })
  externalRef: string | null;

  @Column({ type: 'uuid', nullable: true })
  cashEntryId: string | null;

  @Column({ type: 'timestamp', nullable: true })
  reversedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  reversedBy: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
