import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CONTRACT v1.3: printed fixed QR (qrKey, rotatable), anti-photo (cooldown, location check, one card per
 * device per cooldown) and customer self-redeem. New origins: 'qr' (scan) and 'web' (self-redeem).
 */
export class LoyaltyQr1769400000000 implements MigrationInterface {
  name = 'LoyaltyQr1769400000000';

  public async up(q: QueryRunner): Promise<void> {
    // Two v4 uuids = 244 random bits (≥128 required); new keys come from crypto.randomBytes(32).
    await q.query(`ALTER TABLE "loyalty_programs"
      ADD "qrKey" varchar(64) NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      ADD "qrRotatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      ADD "cooldownHours" int NOT NULL DEFAULT 12 CHECK ("cooldownHours" BETWEEN 1 AND 720),
      ADD "locationCheck" boolean NOT NULL DEFAULT true`);
    await q.query(`ALTER TABLE "loyalty_programs" ALTER "qrKey" DROP DEFAULT`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_loyalty_programs_qrKey" ON "loyalty_programs" ("qrKey")`,
    );
    await q.query(
      `ALTER TABLE "loyalty_movements" DROP CONSTRAINT "loyalty_movements_origin_check"`,
    );
    await q.query(`ALTER TABLE "loyalty_movements"
      ADD CONSTRAINT "loyalty_movements_origin_check" CHECK ("origin" IN ('manual','caixa','agendador','qr','web')),
      ADD "deviceHash" varchar(64)`);
    await q.query(
      `CREATE INDEX "IDX_loyalty_movements_qr_device" ON "loyalty_movements" ("tenantId", "deviceHash", "createdAt") WHERE origin = 'qr'`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_loyalty_movements_qr_device"`);
    await q.query(
      `DELETE FROM "loyalty_movements" WHERE origin IN ('qr','web')`,
    );
    await q.query(`ALTER TABLE "loyalty_movements" DROP COLUMN "deviceHash",
      DROP CONSTRAINT "loyalty_movements_origin_check"`);
    await q.query(`ALTER TABLE "loyalty_movements"
      ADD CONSTRAINT "loyalty_movements_origin_check" CHECK ("origin" IN ('manual','caixa','agendador'))`);
    await q.query(`DROP INDEX "UQ_loyalty_programs_qrKey"`);
    await q.query(`ALTER TABLE "loyalty_programs" DROP COLUMN "locationCheck", DROP COLUMN "cooldownHours",
      DROP COLUMN "qrRotatedAt", DROP COLUMN "qrKey"`);
  }
}
