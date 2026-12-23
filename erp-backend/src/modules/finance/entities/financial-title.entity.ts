import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type TitleType = 'pagar' | 'receber';
export type TitleStatus = 'aberto' | 'parcial' | 'pago' | 'cancelado';
export type TitleOrigin = 'manual' | 'os' | 'recorrencia';

// Indexes (incl. the partial unique one per OS) live in the migration.
@Entity('financial_titles')
export class FinancialTitle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  tenantId: string;

  @Column({ type: 'varchar', length: 10 })
  type: TitleType;

  @Column({ type: 'varchar', length: 200 })
  description: string;

  @Column('uuid')
  categoryId: string;

  @Column({ type: 'uuid', nullable: true })
  customerId: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  counterpartyName: string | null;

  /** 'YYYY-MM-DD' (pg date comes back as string). */
  @Column({ type: 'date' })
  dueDate: string;

  /** decimal(12,2) => pg string; compute with toCents(). */
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  paidAmount: string;

  @Column({ type: 'varchar', length: 12, default: 'aberto' })
  status: TitleStatus;

  @Column({ type: 'date', nullable: true })
  paidAt: string | null;

  @Column({ type: 'varchar', length: 12, default: 'manual' })
  origin: TitleOrigin;

  @Column({ type: 'uuid', nullable: true })
  originId: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', nullable: true })
  groupId: string | null;

  @Column({ type: 'int', nullable: true })
  installmentNumber: number | null;

  @Column({ type: 'int', nullable: true })
  installmentCount: number | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
