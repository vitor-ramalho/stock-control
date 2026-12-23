import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ModuleKey } from '../module-keys';

/** null = ilimitado */
export interface PlanLimits {
  maxUsers: number | null;
  maxOpenCashRegisters: number | null;
}

@Entity('plans')
export class Plan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 60, unique: true })
  slug: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'text', default: '' })
  description: string;

  @Column({ type: 'int', default: 0 })
  monthlyPriceCents: number;

  @Column({ type: 'int', nullable: true })
  annualPriceCents: number | null;

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  modules: ModuleKey[];

  @Column({ type: 'jsonb', default: () => `'{}'` })
  limits: Partial<PlanLimits>;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
