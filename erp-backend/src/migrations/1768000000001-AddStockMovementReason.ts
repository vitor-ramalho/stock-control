import { MigrationInterface, QueryRunner } from 'typeorm';

/** Stores the stock modal's "Observação" (the API rejected it before: "property reason should not exist"). */
export class AddStockMovementReason1768000000001 implements MigrationInterface {
  name = 'AddStockMovementReason1768000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "stock_movements" ADD COLUMN IF NOT EXISTS "reason" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "stock_movements" DROP COLUMN IF EXISTS "reason"`,
    );
  }
}
