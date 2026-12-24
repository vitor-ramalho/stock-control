import { MigrationInterface, QueryRunner } from 'typeorm';

export class AuditActorEmail1769100000000 implements MigrationInterface {
  name = 'AuditActorEmail1769100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "backoffice_audit_log" ADD "actorEmail" varchar(254)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "backoffice_audit_log" DROP COLUMN "actorEmail"`,
    );
  }
}
