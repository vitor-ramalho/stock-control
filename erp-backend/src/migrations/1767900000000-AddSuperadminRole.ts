import { MigrationInterface, QueryRunner } from 'typeorm';

// UserRole.SUPERADMIN exists in code but InitialSchema never added it to the DB enum.
export class AddSuperadminRole1767900000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "users_role_enum" ADD VALUE IF NOT EXISTS 'superadmin'`);
  }

  public async down(): Promise<void> {
    // Postgres cannot drop a single enum value; leaving it is harmless.
  }
}
