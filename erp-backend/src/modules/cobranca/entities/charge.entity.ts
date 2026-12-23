import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

export type ChargeStatus = 'ativa' | 'paga' | 'cancelada' | 'expirada';

// Indexes (token/txid unique, partial unique one `ativa` per title) live in the migration.
@Entity('charges')
export class Charge {
  /** Generated in code (not by the DB) so txid can derive from it before the insert. */
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid')
  tenantId: string;

  @Column('uuid')
  titleId: string;

  @Column({ type: 'varchar', length: 64 })
  token: string;

  @Column({ type: 'varchar', length: 25 })
  txid: string;

  @Column({ type: 'varchar', length: 12 })
  provider: 'STATIC_PIX' | 'STUB';

  @Column({ type: 'varchar', length: 120, nullable: true })
  providerRef: string | null;

  @Column({ type: 'varchar', length: 10, default: 'ativa' })
  status: ChargeStatus;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
