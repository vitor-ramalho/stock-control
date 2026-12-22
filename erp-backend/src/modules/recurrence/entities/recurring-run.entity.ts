import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

export enum RunStatus {
  GENERATED = 'generated',
  BILLED = 'billed',
  NFSE_REQUESTED = 'nfse_requested',
  FAILED = 'failed',
}

@Entity('recurring_runs')
@Unique('UQ_recurring_runs_contract_competence', ['contractId', 'competence'])
export class RecurringRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  contractId: string;

  @Column({ type: 'char', length: 7 })
  competence: string;

  @Column({ type: 'uuid', nullable: true })
  serviceOrderId: string | null;

  @Column({ type: 'varchar', length: 20 })
  status: RunStatus;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
