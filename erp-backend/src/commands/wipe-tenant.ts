import { DataSource } from 'typeorm';

/** Dev seeds: deletes every tenant-scoped row, then the tenant (FK order found by retrying). */
export async function wipeTenant(ds: DataSource, tenantId: string) {
  const tables: { table_name: string }[] = await ds.query(
    `SELECT DISTINCT table_name FROM information_schema.columns
     WHERE column_name = 'tenantId' AND table_schema = 'public' AND table_name <> 'tenants'`,
  );
  let pending = tables.map((t) => t.table_name);
  // FKs between tenant tables: retry the failures until the dependencies are gone
  for (let pass = 0; pass < 8 && pending.length; pass++) {
    const next: string[] = [];
    for (const table of pending) {
      try {
        await ds.query(`DELETE FROM "${table}" WHERE "tenantId" = $1`, [
          tenantId,
        ]);
      } catch {
        next.push(table);
      }
    }
    pending = next;
  }
  if (pending.length) throw new Error(`could not wipe: ${pending.join(', ')}`);
  await ds.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
}
