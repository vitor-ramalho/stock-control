import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('charge_reminders')
export class ChargeReminder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  tenantId: string;

  @Column('uuid')
  chargeId: string;

  @Column({ type: 'int' })
  offset: number;

  @Column({ type: 'varchar', length: 20, default: 'whatsapp_manual' })
  channel: 'whatsapp_manual';

  @CreateDateColumn()
  at: Date;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;
}
