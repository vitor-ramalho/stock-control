import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('tenants')
export class Tenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  name: string;

  @Column({ unique: true })
  slug: string;

  @Column({ default: false })
  isActive: boolean;

  /** Scale-label (EAN-13 prefix 2) layout; null = disabled. */
  @Column({ type: 'jsonb', nullable: true })
  scaleLabelConfig: { codeLength: 4 | 5 | 6; valueType: 'price' | 'weight' } | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
