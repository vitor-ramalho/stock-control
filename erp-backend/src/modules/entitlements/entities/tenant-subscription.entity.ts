import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SubStatus } from '../subscription-access';
import { Plan } from './plan.entity';

@Entity('tenant_subscriptions')
export class TenantSubscription {
  @PrimaryColumn({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'uuid' })
  planId: string;

  @ManyToOne(() => Plan, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planId' })
  plan: Plan;

  @Column({ type: 'varchar', length: 14, default: 'ativo' })
  status: SubStatus;

  /** Local day (America/Sao_Paulo), inclusive. */
  @Column({ type: 'date', nullable: true })
  trialEndsAt: string | null;

  @Column({ type: 'smallint', nullable: true })
  billingDay: number | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
