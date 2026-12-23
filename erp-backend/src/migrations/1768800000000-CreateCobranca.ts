import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCobranca1768800000000 implements MigrationInterface {
  name = 'CreateCobranca1768800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "charge_settings" (
        "tenantId" uuid NOT NULL PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
        "pixKeyType" varchar(10) NOT NULL CHECK ("pixKeyType" IN ('cpf','cnpj','email','telefone','evp')),
        "pixKey" varchar(80) NOT NULL,
        "merchantName" varchar(25) NOT NULL,
        "merchantCity" varchar(15) NOT NULL,
        "templates" jsonb NOT NULL,
        "reminderOffsets" int[] NOT NULL,
        "feesEnabled" boolean NOT NULL DEFAULT false,
        "finePct" decimal(5,2) NOT NULL DEFAULT 2,
        "interestPctMonth" decimal(5,2) NOT NULL DEFAULT 1,
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedBy" uuid
      )`);
    await q.query(`
      CREATE TABLE "charges" (
        "id" uuid NOT NULL PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "titleId" uuid NOT NULL REFERENCES "financial_titles"("id") ON DELETE CASCADE,
        "token" varchar(64) NOT NULL,
        "txid" varchar(25) NOT NULL,
        "provider" varchar(12) NOT NULL,
        "providerRef" varchar(120),
        "status" varchar(10) NOT NULL DEFAULT 'ativa' CHECK ("status" IN ('ativa','paga','cancelada')),
        "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "paidAt" TIMESTAMP WITH TIME ZONE,
        "cancelledAt" TIMESTAMP WITH TIME ZONE,
        "createdBy" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_charges_token" ON "charges" ("token")`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_charges_txid" ON "charges" ("tenantId", "txid")`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_charges_active_title" ON "charges" ("tenantId", "titleId") WHERE "status" = 'ativa'`,
    );
    await q.query(
      `CREATE INDEX "IDX_charges_title" ON "charges" ("tenantId", "titleId")`,
    );
    await q.query(`
      CREATE TABLE "charge_reminders" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "chargeId" uuid NOT NULL REFERENCES "charges"("id") ON DELETE CASCADE,
        "offset" int NOT NULL,
        "channel" varchar(20) NOT NULL DEFAULT 'whatsapp_manual',
        "at" TIMESTAMP NOT NULL DEFAULT now(),
        "userId" uuid
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_charge_reminders" ON "charge_reminders" ("chargeId", "offset")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "charge_reminders"`);
    await q.query(`DROP TABLE "charges"`);
    await q.query(`DROP TABLE "charge_settings"`);
  }
}
