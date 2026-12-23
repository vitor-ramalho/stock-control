import { MigrationInterface, QueryRunner } from 'typeorm';

/** Expired charges are persisted as `expirada` (frees the one-active-per-title index for a fresh link). */
export class ChargeExpiredStatus1769000000000 implements MigrationInterface {
  name = 'ChargeExpiredStatus1769000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "charges" DROP CONSTRAINT "charges_status_check"`,
    );
    await q.query(
      `ALTER TABLE "charges" ADD CONSTRAINT "charges_status_check" CHECK ("status" IN ('ativa','paga','cancelada','expirada'))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "charges" SET "status" = 'cancelada' WHERE "status" = 'expirada'`,
    );
    await q.query(
      `ALTER TABLE "charges" DROP CONSTRAINT "charges_status_check"`,
    );
    await q.query(
      `ALTER TABLE "charges" ADD CONSTRAINT "charges_status_check" CHECK ("status" IN ('ativa','paga','cancelada'))`,
    );
  }
}
