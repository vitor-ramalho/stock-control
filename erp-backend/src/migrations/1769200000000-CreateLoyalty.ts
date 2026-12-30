import { MigrationInterface, QueryRunner } from 'typeorm';

/** Fidelidade (CONTRACT v1 §1): own domain, FKs only to tenants and among loyalty_* tables. */
export class CreateLoyalty1769200000000 implements MigrationInterface {
  name = 'CreateLoyalty1769200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "loyalty_programs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL UNIQUE REFERENCES "tenants"("id") ON DELETE CASCADE,
        "name" varchar(60) NOT NULL,
        "logoUrl" varchar(500),
        "color" varchar(7) NOT NULL DEFAULT '#1d4ed8',
        "ruleType" varchar(12) NOT NULL CHECK ("ruleType" IN ('per_visit','per_amount')),
        "amountPerPointCents" int CHECK ("amountPerPointCents" > 0),
        "goal" int NOT NULL CHECK ("goal" > 0),
        "rewardDescription" varchar(120) NOT NULL,
        "redeemMode" varchar(10) NOT NULL DEFAULT 'reset' CHECK ("redeemMode" IN ('reset','subtract')),
        "lat" double precision,
        "lng" double precision,
        "radiusM" int NOT NULL DEFAULT 100,
        "relevantText" varchar(80),
        "contactText" varchar(200),
        "termsText" varchar(1000),
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CHECK ("ruleType" = 'per_visit' OR "amountPerPointCents" IS NOT NULL)
      )`);
    await q.query(`
      CREATE TABLE "loyalty_cards" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "programId" uuid NOT NULL REFERENCES "loyalty_programs"("id") ON DELETE CASCADE,
        "serial" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "authToken" varchar(64) NOT NULL,
        "customerName" varchar(80),
        "phoneE164" varchar(16),
        "points" int NOT NULL DEFAULT 0 CHECK ("points" >= 0),
        "status" varchar(8) NOT NULL DEFAULT 'active' CHECK ("status" IN ('active','deleted')),
        "consentAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "lastActivityAt" TIMESTAMP WITH TIME ZONE,
        "deletedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_loyalty_cards_serial" ON "loyalty_cards" ("serial")`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_loyalty_cards_token" ON "loyalty_cards" ("authToken")`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_loyalty_cards_phone" ON "loyalty_cards" ("tenantId", "phoneE164") WHERE "status" = 'active'`,
    );
    await q.query(
      `CREATE INDEX "IDX_loyalty_cards_tenant" ON "loyalty_cards" ("tenantId", "lastActivityAt")`,
    );
    await q.query(`
      CREATE TABLE "loyalty_movements" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "cardId" uuid NOT NULL REFERENCES "loyalty_cards"("id") ON DELETE CASCADE,
        "kind" varchar(10) NOT NULL CHECK ("kind" IN ('credit','reversal','redeem','adjust')),
        "origin" varchar(10) NOT NULL CHECK ("origin" IN ('manual','caixa','agendador')),
        "points" int NOT NULL,
        "balanceAfter" int NOT NULL CHECK ("balanceAfter" >= 0),
        "sourceRef" varchar(160) NOT NULL,
        "reason" varchar(200),
        "actorUserId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_loyalty_movements_source" ON "loyalty_movements" ("tenantId", "sourceRef", "kind")`,
    );
    await q.query(
      `CREATE INDEX "IDX_loyalty_movements_card" ON "loyalty_movements" ("cardId", "createdAt")`,
    );
    await q.query(
      `CREATE INDEX "IDX_loyalty_movements_tenant" ON "loyalty_movements" ("tenantId", "createdAt")`,
    );
    await q.query(`
      CREATE TABLE "loyalty_apple_devices" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "cardId" uuid NOT NULL REFERENCES "loyalty_cards"("id") ON DELETE CASCADE,
        "deviceLibraryId" varchar(128) NOT NULL,
        "pushToken" varchar(200) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        UNIQUE ("deviceLibraryId", "cardId")
      )`);
    await q.query(`
      CREATE TABLE "loyalty_wallet_outbox" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "cardId" uuid NOT NULL REFERENCES "loyalty_cards"("id") ON DELETE CASCADE,
        "attempts" int NOT NULL DEFAULT 0,
        "nextAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "lastError" varchar(300),
        "doneAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_loyalty_outbox_pending" ON "loyalty_wallet_outbox" ("cardId") WHERE "doneAt" IS NULL`,
    );
    await q.query(
      `CREATE INDEX "IDX_loyalty_outbox_due" ON "loyalty_wallet_outbox" ("nextAt") WHERE "doneAt" IS NULL`,
    );
    // Q3: a tenant approved on this plan is Fidelidade-only (no DEFAULT_MODULES).
    await q.query(
      `INSERT INTO "plans" ("slug","name","description","modules","limits","isActive","sortOrder")
       VALUES ('fidelidade','Cartão Fidelidade','[PREÇO A DEFINIR] Cartão de pontos na Apple/Google Wallet, sem PDV.',
               '{fidelidade}', $1, true, 50)
       ON CONFLICT ("slug") DO NOTHING`,
      [JSON.stringify({ maxUsers: 3, maxOpenCashRegisters: 0 })],
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DELETE FROM "plans" p WHERE p."slug" = 'fidelidade'
         AND NOT EXISTS (SELECT 1 FROM "tenant_subscriptions" s WHERE s."planId" = p."id")`,
    );
    await q.query(`DELETE FROM "tenant_modules" WHERE "module" = 'fidelidade'`);
    for (const t of [
      'loyalty_wallet_outbox',
      'loyalty_apple_devices',
      'loyalty_movements',
      'loyalty_cards',
      'loyalty_programs',
    ])
      await q.query(`DROP TABLE "${t}"`);
  }
}
