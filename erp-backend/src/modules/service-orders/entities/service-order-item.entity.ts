import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ServiceOrder } from './service-order.entity';

export enum ServiceOrderItemType {
  SERVICE = 'service',
  PART = 'part',
}

const numeric = {
  to: (v: number) => v,
  from: (v: string | null) => (v === null ? v : Number(v)),
};

@Entity('service_order_items')
export class ServiceOrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  orderId: string;

  @ManyToOne(() => ServiceOrder, (o) => o.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'orderId' })
  order: ServiceOrder;

  @Column({ type: 'varchar', length: 10 })
  type: ServiceOrderItemType;

  @Column({ type: 'uuid', nullable: true })
  productId: string | null;

  @Column({ type: 'varchar', length: 255 })
  description: string;

  @Column({ type: 'numeric', precision: 12, scale: 3, transformer: numeric })
  quantity: number;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numeric })
  unitPrice: number;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numeric })
  total: number;
}
