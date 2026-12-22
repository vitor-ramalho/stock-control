import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

@Injectable()
export class SequenceService {
  /**
   * Next gapless value for (tenant, key). The upsert row-locks until the caller's
   * transaction ends, so a rollback also rolls the counter back.
   */
  async next(
    manager: EntityManager,
    tenantId: string,
    key: string,
  ): Promise<number> {
    const rows: { value: number }[] = await manager.query(
      `INSERT INTO "tenant_sequences" ("tenantId", "key", "value") VALUES ($1, $2, 1)
       ON CONFLICT ("tenantId", "key") DO UPDATE SET "value" = "tenant_sequences"."value" + 1
       RETURNING "value"`,
      [tenantId, key],
    );
    return rows[0].value;
  }
}
