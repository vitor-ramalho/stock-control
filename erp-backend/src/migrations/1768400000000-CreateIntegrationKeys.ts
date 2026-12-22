import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIntegrationKeys1768400000000 implements MigrationInterface {
  name = 'CreateIntegrationKeys1768400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(`
      CREATE TABLE "integration_keys" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "name" varchar(100) NOT NULL,
        "prefix" varchar(16) NOT NULL,
        "keyHash" char(64) NOT NULL,
        "keyEncrypted" text NOT NULL,
        "createdBy" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "lastUsedAt" TIMESTAMP,
        "revokedAt" TIMESTAMP,
        CONSTRAINT "UQ_integration_keys_hash" UNIQUE ("keyHash")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_integration_keys_tenant" ON "integration_keys" ("tenantId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "integration_keys"`);
  }
}
