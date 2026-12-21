import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Schema drift found by `migration:generate` against a DB migrated to head:
 * - financial_entries.paymentMethod existed on the entity but no migration created it
 *   (checkout and cash close failed with "column ... does not exist").
 * - tenants.isActive: entity default is false (ChangeTenantDefaultInactive never changed it).
 * The remaining diff is fiscal-module constraint/enum naming only (no functional change).
 */
export class AddFinancialEntryPaymentMethod1768000000000
  implements MigrationInterface
{
  name = 'AddFinancialEntryPaymentMethod1768000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "financial_entries" ADD COLUMN IF NOT EXISTS "paymentMethod" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ALTER COLUMN "isActive" SET DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenants" ALTER COLUMN "isActive" SET DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "financial_entries" DROP COLUMN IF EXISTS "paymentMethod"`,
    );
  }
}
