import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRecurrence1768600000000 implements MigrationInterface {
  name = 'CreateRecurrence1768600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "recurring_contracts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "customerId" uuid NOT NULL REFERENCES "customers"("id"),
        "description" varchar(255) NOT NULL,
        "items" jsonb NOT NULL,
        "billingDay" integer NOT NULL CHECK ("billingDay" BETWEEN 1 AND 28),
        "startDate" date NOT NULL,
        "endDate" date,
        "status" varchar(20) NOT NULL DEFAULT 'ativo',
        "autoBill" boolean NOT NULL DEFAULT true,
        "paymentMethod" varchar(20),
        "autoNfse" boolean NOT NULL DEFAULT false,
        "createdBy" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_recurring_contracts_tenant_status" ON "recurring_contracts" ("tenantId", "status")`,
    );
    await queryRunner.query(`
      CREATE TABLE "recurring_runs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "contractId" uuid NOT NULL REFERENCES "recurring_contracts"("id") ON DELETE CASCADE,
        "competence" char(7) NOT NULL,
        "serviceOrderId" uuid REFERENCES "service_orders"("id"),
        "status" varchar(20) NOT NULL,
        "note" text,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_recurring_runs_contract_competence" UNIQUE ("contractId", "competence")
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "recurring_runs"`);
    await queryRunner.query(`DROP TABLE "recurring_contracts"`);
  }
}
