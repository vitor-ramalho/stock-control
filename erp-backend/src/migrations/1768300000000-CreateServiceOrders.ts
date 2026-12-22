import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateServiceOrders1768300000000 implements MigrationInterface {
  name = 'CreateServiceOrders1768300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(`
      CREATE TABLE "tenant_sequences" (
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "key" varchar(50) NOT NULL,
        "value" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_tenant_sequences" PRIMARY KEY ("tenantId", "key")
      )`);
    await queryRunner.query(`
      CREATE TABLE "service_orders" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "number" integer NOT NULL,
        "customerId" uuid NOT NULL REFERENCES "customers"("id"),
        "status" varchar(20) NOT NULL DEFAULT 'aberta',
        "origin" varchar(20) NOT NULL DEFAULT 'manual',
        "externalRef" varchar(120),
        "notes" text,
        "scheduledAt" TIMESTAMP,
        "professionalName" varchar(150),
        "subtotal" numeric(12,2) NOT NULL DEFAULT 0,
        "discount" numeric(12,2) NOT NULL DEFAULT 0,
        "total" numeric(12,2) NOT NULL DEFAULT 0,
        "paymentMethod" varchar(20),
        "billedAt" TIMESTAMP,
        "concludedAt" TIMESTAMP,
        "cancelledAt" TIMESTAMP,
        "createdBy" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_service_orders_tenant_number" UNIQUE ("tenantId", "number")
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_service_orders_external" ON "service_orders" ("tenantId", "origin", "externalRef") WHERE "externalRef" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_service_orders_tenant_status" ON "service_orders" ("tenantId", "status")`,
    );
    await queryRunner.query(`
      CREATE TABLE "service_order_items" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "orderId" uuid NOT NULL REFERENCES "service_orders"("id") ON DELETE CASCADE,
        "type" varchar(10) NOT NULL,
        "productId" uuid REFERENCES "products"("id"),
        "description" varchar(255) NOT NULL,
        "quantity" numeric(12,3) NOT NULL,
        "unitPrice" numeric(12,2) NOT NULL,
        "total" numeric(12,2) NOT NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_service_order_items_order" ON "service_order_items" ("orderId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "service_order_items"`);
    await queryRunner.query(`DROP TABLE "service_orders"`);
    await queryRunner.query(`DROP TABLE "tenant_sequences"`);
  }
}
