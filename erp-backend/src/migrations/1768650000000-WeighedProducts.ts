import { MigrationInterface, QueryRunner } from 'typeorm';

const QTY_TABLES = ['products', 'sale_items', 'stock_movements'] as const;

export class WeighedProducts1768650000000 implements MigrationInterface {
  name = 'WeighedProducts1768650000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const t of QTY_TABLES) {
      // Lossless: every existing integer keeps its exact value.
      await queryRunner.query(
        `ALTER TABLE "${t}" ALTER COLUMN "quantity" TYPE numeric(12,3) USING "quantity"::numeric`,
      );
    }
    await queryRunner.query(`
      ALTER TABLE "products"
        ADD COLUMN "unit" varchar(2) NOT NULL DEFAULT 'UN'
          CONSTRAINT "CHK_products_unit" CHECK ("unit" IN ('UN','KG','L','M')),
        ADD COLUMN "scaleCode" integer NULL`);
    await queryRunner.query(
      `ALTER TABLE "sale_items" ADD COLUMN "unit" varchar(2) NOT NULL DEFAULT 'UN'`,
    );
    await queryRunner.query(
      `ALTER TABLE "fiscal_document_items" ADD COLUMN "unit" varchar(2) NOT NULL DEFAULT 'UN'`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD COLUMN "scaleLabelConfig" jsonb NULL`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_products_tenant_scalecode" ON "products" ("tenantId", "scaleCode")
      WHERE "scaleCode" IS NOT NULL AND "isActive"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const t of QTY_TABLES) {
      const rows = await queryRunner.query(
        `SELECT 1 FROM "${t}" WHERE "quantity" <> trunc("quantity") LIMIT 1`,
      );
      if (rows.length > 0) {
        throw new Error(
          `Cannot revert WeighedProducts: "${t}" has fractional quantities. Round or remove them first.`,
        );
      }
    }
    await queryRunner.query(`DROP INDEX "UQ_products_tenant_scalecode"`);
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "scaleLabelConfig"`,
    );
    await queryRunner.query(
      `ALTER TABLE "fiscal_document_items" DROP COLUMN "unit"`,
    );
    await queryRunner.query(`ALTER TABLE "sale_items" DROP COLUMN "unit"`);
    await queryRunner.query(
      `ALTER TABLE "products" DROP COLUMN "scaleCode", DROP COLUMN "unit"`,
    );
    for (const t of QTY_TABLES) {
      await queryRunner.query(
        `ALTER TABLE "${t}" ALTER COLUMN "quantity" TYPE integer USING "quantity"::integer`,
      );
    }
  }
}
