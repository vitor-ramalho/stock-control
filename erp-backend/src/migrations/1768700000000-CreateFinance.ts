import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFinance1768700000000 implements MigrationInterface {
  name = 'CreateFinance1768700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "financial_categories" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "name" varchar(60) NOT NULL,
        "kind" varchar(10) NOT NULL CHECK ("kind" IN ('receita','despesa')),
        "active" boolean NOT NULL DEFAULT true,
        "isSystem" boolean NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_financial_categories_name" ON "financial_categories" ("tenantId", "kind", lower("name"))`,
    );
    await q.query(`
      CREATE TABLE "financial_titles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "type" varchar(10) NOT NULL CHECK ("type" IN ('pagar','receber')),
        "description" varchar(200) NOT NULL,
        "categoryId" uuid NOT NULL REFERENCES "financial_categories"("id"),
        "customerId" uuid REFERENCES "customers"("id"),
        "counterpartyName" varchar(120),
        "dueDate" date NOT NULL,
        "amount" decimal(12,2) NOT NULL CHECK ("amount" > 0),
        "paidAmount" decimal(12,2) NOT NULL DEFAULT 0,
        "status" varchar(12) NOT NULL DEFAULT 'aberto' CHECK ("status" IN ('aberto','parcial','pago','cancelado')),
        "paidAt" date,
        "origin" varchar(12) NOT NULL DEFAULT 'manual' CHECK ("origin" IN ('manual','os','recorrencia')),
        "originId" uuid,
        "notes" text,
        "groupId" uuid,
        "installmentNumber" int,
        "installmentCount" int,
        "createdBy" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX "IDX_financial_titles_due" ON "financial_titles" ("tenantId", "type", "status", "dueDate")`,
    );
    await q.query(
      `CREATE INDEX "IDX_financial_titles_group" ON "financial_titles" ("tenantId", "groupId")`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_financial_titles_os" ON "financial_titles" ("tenantId", "originId") WHERE "origin" = 'os'`,
    );
    await q.query(`
      CREATE TABLE "financial_title_payments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "titleId" uuid NOT NULL REFERENCES "financial_titles"("id") ON DELETE CASCADE,
        "amount" decimal(12,2) NOT NULL CHECK ("amount" > 0),
        "paidAt" date NOT NULL,
        "paymentMethod" varchar(20) NOT NULL,
        "source" varchar(10) NOT NULL DEFAULT 'manual' CHECK ("source" IN ('manual','cobranca')),
        "externalRef" varchar(120),
        "cashEntryId" uuid,
        "reversedAt" TIMESTAMP,
        "reversedBy" uuid,
        "createdBy" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX "IDX_financial_title_payments_title" ON "financial_title_payments" ("tenantId", "titleId")`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_financial_title_payments_ref" ON "financial_title_payments" ("tenantId", "externalRef") WHERE "externalRef" IS NOT NULL`,
    );
    await q.query(
      `CREATE INDEX "IDX_financial_title_payments_paid" ON "financial_title_payments" ("tenantId", "paidAt")`,
    );
    await q.query(
      `ALTER TABLE "financial_entries" ADD COLUMN "titleId" uuid REFERENCES "financial_titles"("id") ON DELETE SET NULL`,
    );
    await q.query(
      `CREATE INDEX "IDX_financial_entries_title" ON "financial_entries" ("titleId")`,
    );
    await q.query(
      `ALTER TABLE "recurring_contracts" ADD COLUMN "dueDays" int NOT NULL DEFAULT 5`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "recurring_contracts" DROP COLUMN "dueDays"`);
    await q.query(`DROP INDEX "IDX_financial_entries_title"`);
    await q.query(`ALTER TABLE "financial_entries" DROP COLUMN "titleId"`);
    await q.query(`DROP TABLE "financial_title_payments"`);
    await q.query(`DROP TABLE "financial_titles"`);
    await q.query(`DROP TABLE "financial_categories"`);
  }
}
