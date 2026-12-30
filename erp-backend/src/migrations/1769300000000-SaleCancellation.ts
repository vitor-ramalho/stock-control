import { MigrationInterface, QueryRunner } from 'typeorm';

/** Minimal sale cancellation (Fidelidade Q1): who cancelled, when and why. */
export class SaleCancellation1769300000000 implements MigrationInterface {
  name = 'SaleCancellation1769300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "sales" ADD "cancelledAt" TIMESTAMP WITH TIME ZONE`,
    );
    await q.query(`ALTER TABLE "sales" ADD "cancelledBy" uuid`);
    await q.query(`ALTER TABLE "sales" ADD "cancelReason" varchar(200)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "sales" DROP COLUMN "cancelReason"`);
    await q.query(`ALTER TABLE "sales" DROP COLUMN "cancelledBy"`);
    await q.query(`ALTER TABLE "sales" DROP COLUMN "cancelledAt"`);
  }
}
