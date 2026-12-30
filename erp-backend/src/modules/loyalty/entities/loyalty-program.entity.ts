import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { RedeemMode, RuleType } from '../loyalty-rules';

@Entity('loyalty_programs')
export class LoyaltyProgram {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column('uuid') tenantId: string;
  @Column() name: string;
  @Column({ type: 'varchar', nullable: true }) logoUrl: string | null;
  @Column() color: string;
  @Column({ type: 'varchar' }) ruleType: RuleType;
  @Column({ type: 'int', nullable: true }) amountPerPointCents: number | null;
  @Column('int') goal: number;
  @Column() rewardDescription: string;
  @Column({ type: 'varchar' }) redeemMode: RedeemMode;
  @Column({ type: 'double precision', nullable: true }) lat: number | null;
  @Column({ type: 'double precision', nullable: true }) lng: number | null;
  @Column('int') radiusM: number;
  @Column({ type: 'varchar', nullable: true }) relevantText: string | null;
  @Column({ type: 'varchar', nullable: true }) contactText: string | null;
  @Column({ type: 'varchar', nullable: true }) termsText: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
