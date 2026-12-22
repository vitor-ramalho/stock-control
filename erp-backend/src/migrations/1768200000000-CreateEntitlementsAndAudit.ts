import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEntitlementsAndAudit1768200000000 implements MigrationInterface {
  name = 'CreateEntitlementsAndAudit1768200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(`
      CREATE TABLE "tenant_modules" (
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "module" varchar(50) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedBy" uuid,
        CONSTRAINT "PK_tenant_modules" PRIMARY KEY ("tenantId", "module")
      )`);
    await queryRunner.query(`
      CREATE TABLE "backoffice_audit_log" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "actorUserId" uuid NOT NULL,
        "tenantId" uuid,
        "action" varchar(80) NOT NULL,
        "payload" jsonb NOT NULL DEFAULT '{}',
        "createdAt" TIMESTAMP NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_backoffice_audit_tenant_created" ON "backoffice_audit_log" ("tenantId", "createdAt")`,
    );

    // Backfill: existing tenants keep the product they already use.
    await queryRunner.query(`
      INSERT INTO "tenant_modules" ("tenantId", "module", "enabled")
      SELECT t."id", m."module", true
      FROM "tenants" t CROSS JOIN (VALUES ('pdv'), ('caixa'), ('estoque')) AS m("module")`);
    await queryRunner.query(`
      INSERT INTO "tenant_modules" ("tenantId", "module", "enabled")
      SELECT DISTINCT "tenantId", 'nfce', true
      FROM "establishment_fiscal_profiles" WHERE "documentModel" = 'NFCE_65'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "backoffice_audit_log"`);
    await queryRunner.query(`DROP TABLE "tenant_modules"`);
  }
}
