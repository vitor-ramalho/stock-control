import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Customer } from '../../customers/entities/customer.entity';
import { PaymentMethod } from '../../pos/entities/sale.entity';
import { ServiceOrderItem } from './service-order-item.entity';

export enum ServiceOrderStatus {
  ABERTA = 'aberta',
  EM_ANDAMENTO = 'em_andamento',
  CONCLUIDA = 'concluida',
  FATURADA = 'faturada',
  CANCELADA = 'cancelada',
}

export enum ServiceOrderOrigin {
  MANUAL = 'manual',
  AGENDADOR = 'agendador',
  RECORRENCIA = 'recorrencia',
}

const numeric = {
  to: (v: number) => v,
  from: (v: string | null) => (v === null ? v : Number(v)),
};

/** Display number, e.g. OS-000001. */
export const formatOsNumber = (n: number) => `OS-${String(n).padStart(6, '0')}`;

// The partial unique index on (tenantId, origin, externalRef) is created by the migration.
@Entity('service_orders')
@Index('IDX_service_orders_tenant_status', ['tenantId', 'status'])
export class ServiceOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  tenantId: string;

  @Column('int')
  number: number;

  @Column('uuid')
  customerId: string;

  @ManyToOne(() => Customer)
  @JoinColumn({ name: 'customerId' })
  customer: Customer;

  @Column({ type: 'varchar', length: 20, default: ServiceOrderStatus.ABERTA })
  status: ServiceOrderStatus;

  @Column({ type: 'varchar', length: 20, default: ServiceOrderOrigin.MANUAL })
  origin: ServiceOrderOrigin;

  @Column({ type: 'varchar', length: 120, nullable: true })
  externalRef: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'timestamp', nullable: true })
  scheduledAt: Date | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  professionalName: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numeric })
  subtotal: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: numeric,
  })
  discount: number;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numeric })
  total: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  paymentMethod: PaymentMethod | null;

  @Column({ type: 'timestamp', nullable: true })
  billedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  concludedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @OneToMany(() => ServiceOrderItem, (i) => i.order, { cascade: true })
  items: ServiceOrderItem[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
