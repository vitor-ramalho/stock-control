import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('tenant_sequences')
export class TenantSequence {
  @PrimaryColumn('uuid')
  tenantId: string;

  @PrimaryColumn({ type: 'varchar', length: 50 })
  key: string;

  @Column('int', { default: 0 })
  value: number;
}
