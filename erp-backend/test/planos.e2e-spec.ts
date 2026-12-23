import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { AppModule } from '../src/app.module';
import { CreatePlansAndSubscriptions1768900000000 } from '../src/migrations/1768900000000-CreatePlansAndSubscriptions';
import { EntitlementsService } from '../src/modules/entitlements/entitlements.service';

// Needs a migrated Postgres (see .env). Migration tests run inside a rolled-back transaction.
describe('Planos E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  let ent: EntitlementsService;
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    ds = app.get(DataSource);
    ent = app.get(EntitlementsService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function inTx(fn: (qr: QueryRunner) => Promise<void>) {
    const qr = ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      await fn(qr);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
  }

  async function fixtureTenant(qr: QueryRunner, tag: string, rows: [string, boolean][]) {
    const [t] = await qr.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$1,true) RETURNING id`,
      [`pl-${tag}-${suffix}`],
    );
    for (const [module, enabled] of rows) {
      await qr.query(
        `INSERT INTO tenant_modules ("tenantId", module, enabled) VALUES ($1,$2,$3)`,
        [t.id, module, enabled],
      );
    }
    return t.id as string;
  }

  /** The pre-planos definition of enabledSet, straight from tenant_modules. */
  const snapshotSql = async (qr: QueryRunner) => {
    const rows: { id: string; mods: string[] }[] = await qr.query(
      `SELECT t.id, coalesce((SELECT array_agg(module ORDER BY module) FROM tenant_modules m
         WHERE m."tenantId" = t.id AND m.enabled), '{}') AS mods FROM tenants t`,
    );
    return Object.fromEntries(rows.map((r) => [r.id, r.mods]));
  };

  it('AC7: effective modules of every tenant are identical before and after the migration', async () => {
    await inTx(async (qr) => {
      const migration = new CreatePlansAndSubscriptions1768900000000();
      await migration.down(qr);
      await fixtureTenant(qr, 'on', [
        ['pdv', true],
        ['caixa', true],
        ['estoque', true],
        ['nfce', true],
      ]);
      await fixtureTenant(qr, 'mixed', [
        ['caixa', true],
        ['servicos', false],
        ['financeiro', true],
        ['cobranca', true],
      ]);
      await fixtureTenant(qr, 'off', [['pdv', false]]);
      await fixtureTenant(qr, 'norows', []);
      const before = await snapshotSql(qr);

      await migration.up(qr);

      const after: Record<string, string[]> = {};
      for (const id of Object.keys(before)) {
        after[id] = [...(await ent.loadState(id, qr.manager)).effective].sort();
      }
      expect(after).toEqual(before);
      const [{ n }] = await qr.query(
        `SELECT count(*)::int n FROM tenant_subscriptions s JOIN plans p ON p.id = s."planId"
         WHERE p.slug = 'legado' AND s.status = 'ativo'`,
      );
      expect(n).toBe(Object.keys(before).length);
    });
  });

  it('migration throws with the tenant list when pruning would change access', async () => {
    await inTx(async (qr) => {
      const migration = new CreatePlansAndSubscriptions1768900000000();
      await migration.down(qr);
      const broken = await fixtureTenant(qr, 'broken', [['nfce', true]]); // nfce without pdv
      await expect(migration.up(qr)).rejects.toThrow(broken);
    });
  });

  it('seeds legado (inactive) and the 4 tiers at price 0 with [PREÇO A DEFINIR]', async () => {
    const plans = await ds.query(
      `SELECT slug, "monthlyPriceCents" p, "isActive" a, description d, modules FROM plans ORDER BY "sortOrder"`,
    );
    expect(plans.map((p: { slug: string }) => p.slug)).toEqual(
      expect.arrayContaining(['legado', 'essencial', 'comercio-plus', 'servicos', 'completo']),
    );
    for (const p of plans) expect(p.p).toBe(0);
    const legado = plans.find((p: { slug: string }) => p.slug === 'legado');
    expect(legado).toMatchObject({ a: false, modules: [] });
    const tiers = plans.filter((p: { slug: string }) => p.slug !== 'legado');
    for (const t of tiers) expect(t.d).toMatch(/^\[PREÇO A DEFINIR\]/);
    const plus = plans.find((p: { slug: string }) => p.slug === 'comercio-plus');
    expect(plus.modules).toEqual(expect.arrayContaining(['financeiro', 'cobranca']));
  });
});
