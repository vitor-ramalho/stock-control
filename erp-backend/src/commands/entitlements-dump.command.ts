/**
 * Prints {tenantId: sorted effective modules} from EntitlementsService, for the before/after diff
 * of the planos migration. Run: npm run entitlements:dump > after.json
 */
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { EntitlementsService } from '../modules/entitlements/entitlements.service';

async function main() {
  process.env.RECURRENCE_JOB_DISABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
  });
  try {
    const ent = app.get(EntitlementsService);
    const tenants: { id: string }[] = await app
      .get(DataSource)
      .query(`SELECT id FROM tenants ORDER BY id`);
    const out: Record<string, string[]> = {};
    for (const { id } of tenants) {
      out[id] = [...(await ent.state(id)).effective].sort();
    }
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
