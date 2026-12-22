import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { SecretCipherService } from '../../common/services/secret-cipher.service';
import { BackofficeAuditService } from '../entitlements/backoffice-audit.service';
import { IntegrationKey } from './entities/integration-key.entity';
import { generateKey, hashKey, keyPrefix } from './signature';

const PUBLIC_COLUMNS = [
  'id',
  'tenantId',
  'name',
  'prefix',
  'createdBy',
  'createdAt',
  'lastUsedAt',
  'revokedAt',
] as const;

@Injectable()
export class IntegrationKeysService {
  constructor(
    @InjectRepository(IntegrationKey)
    private readonly repo: Repository<IntegrationKey>,
    private readonly cipher: SecretCipherService,
    private readonly audit: BackofficeAuditService,
  ) {}

  async create(tenantId: string, userId: string, name: string) {
    const key = generateKey();
    const row = await this.repo.save(
      this.repo.create({
        tenantId,
        name,
        prefix: keyPrefix(key),
        keyHash: hashKey(key),
        // Encrypted (not just hashed) because the client signs HMAC with the raw key,
        // so the server needs the plaintext to verify; it is never returned again.
        keyEncrypted: this.cipher.encrypt(key),
        createdBy: userId,
      }),
    );
    await this.audit.record(userId, tenantId, 'integration_key.create', {
      keyId: row.id,
      name,
      prefix: row.prefix,
    });
    return {
      id: row.id,
      name,
      prefix: row.prefix,
      createdAt: row.createdAt,
      key,
    };
  }

  list(tenantId: string) {
    return this.repo.find({
      where: { tenantId },
      select: [...PUBLIC_COLUMNS],
      order: { createdAt: 'DESC' },
    });
  }

  async revoke(tenantId: string, userId: string, id: string) {
    const res = await this.repo.update(
      { id, tenantId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    if (!res.affected) throw new NotFoundException('Chave não encontrada');
    await this.audit.record(userId, tenantId, 'integration_key.revoke', {
      keyId: id,
    });
  }

  /** Returns the tenant + plaintext key for an active key, or null. */
  async resolve(
    presented: string,
  ): Promise<{ id: string; tenantId: string; key: string } | null> {
    const row = await this.repo.findOne({
      where: { keyHash: hashKey(presented), revokedAt: IsNull() },
      select: ['id', 'tenantId', 'keyEncrypted'],
    });
    return row
      ? {
          id: row.id,
          tenantId: row.tenantId,
          key: this.cipher.decrypt(row.keyEncrypted),
        }
      : null;
  }

  async isTenantActive(tenantId: string): Promise<boolean> {
    const rows: { isActive: boolean }[] = await this.repo.manager.query(
      `SELECT "isActive" FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return rows[0]?.isActive === true;
  }

  touch(id: string) {
    return this.repo.update({ id }, { lastUsedAt: new Date() });
  }
}
