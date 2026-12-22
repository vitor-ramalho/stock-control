import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Establishment } from '../../fiscal-config/entities/establishment.entity';
import { FiscalEnvironment } from '../../fiscal-config/enums/fiscal.enums';

const numeric = {
  to: (v: number | null) => v,
  from: (v: string | null) => (v === null ? v : Number(v)),
};

/**
 * One row per establishment. Separate from EstablishmentFiscalProfile, which is per model+env
 * and carries NFC-e/ICMS-specific fields (CRT, CSC, ...) that do not apply to services.
 */
@Entity('establishment_nfse_configs')
@Index('IDX_nfse_config_tenant', ['tenantId'])
@Index('UQ_nfse_config_establishment', ['establishmentId'], { unique: true })
export class EstablishmentNfseConfig {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  tenantId: string;

  @Column('uuid')
  establishmentId: string;

  @OneToOne(() => Establishment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'establishmentId' })
  establishment: Establishment;

  @Column({
    type: 'varchar',
    length: 20,
    default: FiscalEnvironment.HOMOLOGATION,
  })
  environment: FiscalEnvironment;

  /** Inscrição Municipal (IM). */
  @Column({ type: 'varchar', length: 15, nullable: true })
  municipalRegistration: string | null;

  /** National service code: LC 116 item(2) + subitem(2) + national breakdown(2). */
  @Column({ type: 'varchar', length: 6, nullable: true })
  defaultCTribNac: string | null;

  @Column({ type: 'varchar', length: 9, nullable: true })
  defaultCNbs: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  defaultServiceDescription: string | null;

  /** 1 = not Simples Nacional, 2 = MEI, 3 = ME/EPP. */
  @Column({ type: 'smallint', default: 3 })
  opSimpNac: number;

  /** 1/2/3, required when opSimpNac = 3 (1 = ISS inside the DAS). */
  @Column({ type: 'smallint', nullable: true, default: 1 })
  regApTribSN: number | null;

  @Column({ default: false })
  issRetido: boolean;

  /** Sent only when ISS is retained by a Simples ME/EPP (1.8 to 5). Never for other regimes. */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    nullable: true,
    transformer: numeric,
  })
  aliquotaIss: number | null;

  @Column({ type: 'varchar', length: 5, default: '1' })
  dpsSerie: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
