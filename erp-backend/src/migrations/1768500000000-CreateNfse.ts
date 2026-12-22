import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNfse1768500000000 implements MigrationInterface {
  name = 'CreateNfse1768500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const type of [
      'establishment_fiscal_profiles_documentmodel_enum', // also used by fiscal_documents
      'fiscal_series_controls_documentmodel_enum',
      'fiscal_readiness_reviews_documentmodel_enum',
    ]) {
      await queryRunner.query(
        `ALTER TYPE "${type}" ADD VALUE IF NOT EXISTS 'NFSE'`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "fiscal_documents" ALTER COLUMN "accessKey" TYPE varchar(50)`,
    );
    await queryRunner.query(`
      ALTER TABLE "fiscal_documents"
        ADD COLUMN "serviceOrderId" uuid NULL REFERENCES "service_orders"("id") ON DELETE SET NULL,
        ADD COLUMN "dpsId" varchar(45) NULL,
        ADD COLUMN "nfseNumber" varchar(20) NULL`);
    await queryRunner.query(
      `CREATE INDEX "IDX_FISCAL_DOCUMENT_SERVICE_ORDER" ON "fiscal_documents" ("serviceOrderId")`,
    );
    // DB-level guard: at most one live NFS-e per service order (rejected/canceled ones are history).
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_FISCAL_DOCUMENT_ORDER_LIVE" ON "fiscal_documents" ("serviceOrderId")
      WHERE "serviceOrderId" IS NOT NULL
        AND state IN ('PREPARED','QUEUED','TRANSMITTING','UNKNOWN_RESULT','AUTHORIZED','CANCEL_REQUESTED')`);
    await queryRunner.query(`
      CREATE TABLE "establishment_nfse_configs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "establishmentId" uuid NOT NULL REFERENCES "establishments"("id") ON DELETE CASCADE,
        "environment" varchar(20) NOT NULL DEFAULT 'HOMOLOGATION',
        "municipalRegistration" varchar(15),
        "defaultCTribNac" varchar(6),
        "defaultCNbs" varchar(9),
        "defaultServiceDescription" varchar(500),
        "opSimpNac" smallint NOT NULL DEFAULT 3,
        "regApTribSN" smallint DEFAULT 1,
        "issRetido" boolean NOT NULL DEFAULT false,
        "aliquotaIss" numeric(5,2),
        "dpsSerie" varchar(5) NOT NULL DEFAULT '1',
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_nfse_config_establishment" UNIQUE ("establishmentId")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_nfse_config_tenant" ON "establishment_nfse_configs" ("tenantId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "establishment_nfse_configs"`);
    await queryRunner.query(`DROP INDEX "UQ_FISCAL_DOCUMENT_ORDER_LIVE"`);
    await queryRunner.query(`DROP INDEX "IDX_FISCAL_DOCUMENT_SERVICE_ORDER"`);
    await queryRunner.query(`
      ALTER TABLE "fiscal_documents" DROP COLUMN "nfseNumber", DROP COLUMN "dpsId", DROP COLUMN "serviceOrderId"`);
    // Enum values cannot be dropped in Postgres; NFSE stays. accessKey stays varchar(50).
  }
}
