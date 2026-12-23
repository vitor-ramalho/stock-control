import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Customer } from '../../customers/entities/customer.entity';
import { PaymentMethod } from '../../pos/entities/sale.entity';

export enum ContractStatus {
  ATIVO = 'ativo',
  PAUSADO = 'pausado',
  ENCERRADO = 'encerrado',
}

export interface ContractItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

@Entity('recurring_contracts')
@Index('IDX_recurring_contracts_tenant_status', ['tenantId', 'status'])
export class RecurringContract {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  tenantId: string;

  @Column('uuid')
  customerId: string;

  @ManyToOne(() => Customer)
  @JoinColumn({ name: 'customerId' })
  customer: Customer;

  @Column({ type: 'varchar', length: 255 })
  description: string;

  @Column({ type: 'jsonb' })
  items: ContractItem[];

  @Column('int')
  billingDay: number;

  /** 'YYYY-MM-DD' (pg date comes back as string). */
  @Column({ type: 'date' })
  startDate: string;

  @Column({ type: 'date', nullable: true })
  endDate: string | null;

  @Column({ type: 'varchar', length: 20, default: ContractStatus.ATIVO })
  status: ContractStatus;

  @Column({ type: 'boolean', default: true })
  autoBill: boolean;

  @Column({ type: 'varchar', length: 20, nullable: true })
  paymentMethod: PaymentMethod | null;

  /** Days after the run date a prazo bills fall due (financeiro only). */
  @Column({ type: 'int', default: 5 })
  dueDays: number;

  @Column({ type: 'boolean', default: false })
  autoNfse: boolean;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
