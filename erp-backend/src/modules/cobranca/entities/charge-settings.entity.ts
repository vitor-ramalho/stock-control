import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { ReminderTemplates } from '../reminders';
import { PixKeyType } from '../pix-key';

@Entity('charge_settings')
export class ChargeSettings {
  @PrimaryColumn('uuid')
  tenantId: string;

  @Column({ type: 'varchar', length: 10 })
  pixKeyType: PixKeyType;

  @Column({ type: 'varchar', length: 80 })
  pixKey: string;

  @Column({ type: 'varchar', length: 25 })
  merchantName: string;

  @Column({ type: 'varchar', length: 15 })
  merchantCity: string;

  @Column({ type: 'jsonb' })
  templates: ReminderTemplates;

  @Column({ type: 'int', array: true })
  reminderOffsets: number[];

  @Column({ type: 'boolean', default: false })
  feesEnabled: boolean;

  /** decimal => pg string. */
  @Column({ type: 'decimal', precision: 5, scale: 2, default: 2 })
  finePct: string;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 1 })
  interestPctMonth: string;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  updatedBy: string | null;
}
