import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('loyalty_cards')
export class LoyaltyCard {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column('uuid') tenantId: string;
  @Column('uuid') programId: string;
  @Column({ type: 'uuid', insert: false, update: false }) serial: string;
  /** 256-bit random secret: web card link and Apple authenticationToken. Never logged. */
  @Column({ select: false }) authToken: string;
  @Column({ type: 'varchar', nullable: true }) customerName: string | null;
  @Column({ type: 'varchar', nullable: true }) phoneE164: string | null;
  @Column('int') points: number;
  @Column({ type: 'varchar' }) status: 'active' | 'deleted';
  @Column({ type: 'timestamptz' }) consentAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) lastActivityAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) deletedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
