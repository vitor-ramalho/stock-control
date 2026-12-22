import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('integration_keys')
export class IntegrationKey {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column('uuid')
  tenantId: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  /** First 12 chars of the key, for display only. */
  @Column({ type: 'varchar', length: 16 })
  prefix: string;

  /** sha256 hex of the key: lookup only. */
  @Index({ unique: true })
  @Column({ type: 'char', length: 64 })
  keyHash: string;

  /** Never serialized; see IntegrationKeysService (HMAC needs the plaintext key). */
  @Column({ type: 'text', select: false })
  keyEncrypted: string;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  lastUsedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  revokedAt: Date | null;
}
