import { MigrationInterface, QueryRunner } from 'typeorm';

/** Drawer cash expected at close, so finalBalance (counted) has something to compare to. */
export class AddCashRegisterExpectedBalance1768100000000 implements MigrationInterface {
  name = 'AddCashRegisterExpectedBalance1768100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cash_registers" ADD COLUMN IF NOT EXISTS "expectedBalance" numeric(10,2)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cash_registers" DROP COLUMN IF EXISTS "expectedBalance"`,
    );
  }
}
