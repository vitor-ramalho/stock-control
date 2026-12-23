/**
 * Read-only pre-flight for the planos migration: lists enabled `tenant_modules` rows whose required module
 * is not enabled in the same tenant (the old runtime treated them as on; the plan resolver prunes them,
 * so the migration aborts). Fix each row in the backoffice (enable the dependency or disable the module),
 * then run the migration. Exit code 1 when orphans exist. Run: npm run planos:preflight
 */
import dataSource from '../config/typeorm.config';
import { MODULE_DEPENDENCIES } from '../modules/entitlements/module-keys';

async function main() {
  const pairs = Object.entries(MODULE_DEPENDENCIES).flatMap(([module, deps]) =>
    (deps ?? []).map((requires) => ({ module, requires })),
  );
  await dataSource.initialize();
  try {
    const rows: {
      tenantId: string;
      slug: string;
      module: string;
      missing: string;
    }[] = await dataSource.query(
      `SELECT tm."tenantId", t.slug, tm.module, d.requires AS missing
           FROM tenant_modules tm
           JOIN tenants t ON t.id = tm."tenantId"
           JOIN unnest($1::text[], $2::text[]) AS d(module, requires) ON d.module = tm.module
          WHERE tm.enabled = true
            AND NOT EXISTS (
              SELECT 1 FROM tenant_modules x
               WHERE x."tenantId" = tm."tenantId" AND x.module = d.requires AND x.enabled = true)
          ORDER BY t.slug, tm.module`,
      [pairs.map((p) => p.module), pairs.map((p) => p.requires)],
    );
    if (!rows.length) {
      console.log(
        'OK: no orphan module rows; the planos migration will not abort.',
      );
      return;
    }
    console.log(
      `${rows.length} orphan row(s) (module enabled without its dependency):`,
    );
    for (const r of rows)
      console.log(
        `  ${r.slug} (${r.tenantId}): ${r.module} requires ${r.missing}`,
      );
    process.exitCode = 1;
  } finally {
    await dataSource.destroy();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
