import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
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
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const created = { tenants: [] as string[], plans: [] as string[] };
  let rootId: string;
  let root: string;

  async function mkTenant(tag: string) {
    const [t] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$1,true) RETURNING id`,
      [`pl-${tag}-${suffix}`],
    );
    created.tenants.push(t.id);
    return { id: t.id as string, slug: `pl-${tag}-${suffix}` };
  }
  async function mkUser(tenantId: string, email: string, role: string) {
    const [u] = await ds.query(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'T',$3,true,$4) RETURNING id`,
      [tenantId, email, role, await bcrypt.hash('Passw0rd!', 4)],
    );
    return u.id as string;
  }
  async function login(email: string, tenantSlug: string) {
    const res = await http()
      .post('/auth/login')
      .send({ email, password: 'Passw0rd!', tenantSlug })
      .expect(201);
    return res.body.access_token as string;
  }
  async function mkPlan(slug: string, modules: string[], extra: object = {}) {
    const res = await http()
      .post('/backoffice/plans')
      .set(bearer(root))
      .send({ slug: `${slug}-${suffix}`, name: slug, monthlyPriceCents: 0, modules, ...extra })
      .expect(201);
    created.plans.push(res.body.id);
    return res.body as { id: string; slug: string };
  }
  async function subscribe(tenantId: string, planId: string, status = 'ativo') {
    await ds.query(
      `INSERT INTO tenant_subscriptions ("tenantId","planId",status) VALUES ($1,$2,$3)
       ON CONFLICT ("tenantId") DO UPDATE SET "planId" = $2, status = $3`,
      [tenantId, planId, status],
    );
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    ds = app.get(DataSource);
    ent = app.get(EntitlementsService);
    const t = await mkTenant('root');
    rootId = await mkUser(t.id, `root-${suffix}@pl.test`, 'superadmin');
    root = await login(`root-${suffix}@pl.test`, t.slug);
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM backoffice_audit_log WHERE "actorUserId" = $1`, [rootId]);
    await ds.query(`DELETE FROM financial_categories WHERE "tenantId" = ANY($1)`, [created.tenants]);
    await ds.query(`DELETE FROM tenant_subscriptions WHERE "tenantId" = ANY($1)`, [created.tenants]);
    await ds.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [created.tenants]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [created.tenants]);
    await ds.query(`DELETE FROM plans WHERE id = ANY($1)`, [created.plans]);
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

  describe('plans CRUD (B2)', () => {
    it('AC1: nfse without servicos is 400 PLAN_DEPENDENCY_MISSING listing servicos', async () => {
      const res = await http()
        .post('/backoffice/plans')
        .set(bearer(root))
        .send({ slug: `dep-${suffix}`, name: 'x', monthlyPriceCents: 0, modules: ['nfse'] })
        .expect(400);
      expect(res.body).toMatchObject({ code: 'PLAN_DEPENDENCY_MISSING', missing: ['servicos'] });
    });

    it('AC3: negative price is 400; zero is accepted; slug taken 409; slug immutable', async () => {
      await http()
        .post('/backoffice/plans')
        .set(bearer(root))
        .send({ slug: `neg-${suffix}`, name: 'x', monthlyPriceCents: -1, modules: [] })
        .expect(400);
      const plan = await mkPlan('zero', ['caixa']);
      const dup = await http()
        .post('/backoffice/plans')
        .set(bearer(root))
        .send({ slug: plan.slug, name: 'x', monthlyPriceCents: 0, modules: [] })
        .expect(409);
      expect(dup.body.code).toBe('PLAN_SLUG_TAKEN');
      // production pipe forbids unknown fields (400); this app's pipe strips it. Either way the slug stays.
      await http().patch(`/backoffice/plans/${plan.id}`).set(bearer(root)).send({ slug: 'other' });
      const [{ slug }] = await ds.query(`SELECT slug FROM plans WHERE id = $1`, [plan.id]);
      expect(slug).toBe(plan.slug);
      await http()
        .patch(`/backoffice/plans/${plan.id}`)
        .set(bearer(root))
        .send({ monthlyPriceCents: -5 })
        .expect(400);
    });

    it('is superadmin only', async () => {
      const t = await mkTenant('adm');
      await mkUser(t.id, `adm-${suffix}@pl.test`, 'admin');
      const admin = await login(`adm-${suffix}@pl.test`, t.slug);
      await http().get('/backoffice/plans').set(bearer(admin)).expect(403);
    });

    it('lists with tenantsCount in sortOrder; limits are normalized (null = ilimitado)', async () => {
      const plan = await mkPlan('cnt', ['caixa'], { sortOrder: 9999, limits: { maxUsers: 2 } });
      const t = await mkTenant('cnt');
      await subscribe(t.id, plan.id);
      const list = await http().get('/backoffice/plans').set(bearer(root)).expect(200);
      const mine = list.body.find((p: { id: string }) => p.id === plan.id);
      expect(mine).toMatchObject({
        tenantsCount: 1,
        limits: { maxUsers: 2, maxOpenCashRegisters: null },
        annualPriceCents: null,
      });
      expect(list.body[list.body.length - 1].id).toBe(plan.id);
    });

    it('AC4: deactivating a plan keeps its tenants working, with an audit row', async () => {
      const plan = await mkPlan('deact', ['caixa', 'pdv']);
      const t = await mkTenant('deact');
      await mkUser(t.id, `d-${suffix}@pl.test`, 'admin');
      await subscribe(t.id, plan.id);
      const tok = await login(`d-${suffix}@pl.test`, t.slug);
      const mods = async () =>
        (await http().get('/me/modules').set(bearer(tok)).expect(200)).body
          .filter((m: { enabled: boolean }) => m.enabled)
          .map((m: { module: string }) => m.module);
      const before = await mods();
      const res = await http()
        .patch(`/backoffice/plans/${plan.id}`)
        .set(bearer(root))
        .send({ isActive: false })
        .expect(200);
      expect(res.body).toMatchObject({ isActive: false, tenantsCount: 1 });
      expect(await mods()).toEqual(before);
      const [{ n }] = await ds.query(
        `SELECT count(*)::int n FROM backoffice_audit_log WHERE action = 'plan.deactivate' AND "actorUserId" = $1 AND payload->'after'->>'id' = $2`,
        [rootId, plan.id],
      );
      expect(n).toBe(1);
    });

    it('AC5 + D10: module change reflects at once for its tenants and seeds financeiro categories', async () => {
      const plan = await mkPlan('chg', ['caixa']);
      const t = await mkTenant('chg');
      await mkUser(t.id, `c-${suffix}@pl.test`, 'admin');
      await subscribe(t.id, plan.id);
      const tok = await login(`c-${suffix}@pl.test`, t.slug);
      await http().get('/me/modules').set(bearer(tok)).expect(200); // warm the cache
      await http()
        .patch(`/backoffice/plans/${plan.id}`)
        .set(bearer(root))
        .send({ modules: ['caixa', 'financeiro'] })
        .expect(200);
      const mods = (await http().get('/me/modules').set(bearer(tok)).expect(200)).body;
      expect(mods.find((m: { module: string }) => m.module === 'financeiro')).toMatchObject({
        enabled: true,
        source: 'plano',
      });
      const [{ n }] = await ds.query(
        `SELECT count(*)::int n FROM financial_categories WHERE "tenantId" = $1`,
        [t.id],
      );
      expect(n).toBeGreaterThan(0);
      // removing it again: nothing is deleted, module just stops being effective
      await http()
        .patch(`/backoffice/plans/${plan.id}`)
        .set(bearer(root))
        .send({ modules: ['caixa'] })
        .expect(200);
      expect(await ent.isEnabled(t.id, 'financeiro' as never)).toBe(false);
    });

    it('AC6: delete is 409 PLAN_IN_USE while referenced; unused plan deletes (204) with audit', async () => {
      const plan = await mkPlan('del', ['caixa']);
      const t = await mkTenant('del');
      await subscribe(t.id, plan.id);
      const res = await http().delete(`/backoffice/plans/${plan.id}`).set(bearer(root)).expect(409);
      expect(res.body).toMatchObject({ code: 'PLAN_IN_USE', tenants: 1 });
      await ds.query(`DELETE FROM tenant_subscriptions WHERE "tenantId" = $1`, [t.id]);
      await http().delete(`/backoffice/plans/${plan.id}`).set(bearer(root)).expect(204);
      const [{ n }] = await ds.query(
        `SELECT count(*)::int n FROM backoffice_audit_log WHERE action = 'plan.delete' AND "actorUserId" = $1`,
        [rootId],
      );
      expect(n).toBe(1);
    });

    it('AC24 (plans): create and update write audit rows with before/after', async () => {
      const plan = await mkPlan('aud', ['caixa']);
      await http()
        .patch(`/backoffice/plans/${plan.id}`)
        .set(bearer(root))
        .send({ monthlyPriceCents: 1500 })
        .expect(200);
      const rows = await ds.query(
        `SELECT action, payload FROM backoffice_audit_log WHERE "actorUserId" = $1 AND payload->'after'->>'id' = $2 ORDER BY "createdAt"`,
        [rootId, plan.id],
      );
      expect(rows.map((r: { action: string }) => r.action)).toEqual(['plan.create', 'plan.update']);
      expect(rows[1].payload.before.monthlyPriceCents).toBe(0);
      expect(rows[1].payload.after.monthlyPriceCents).toBe(1500);
    });
  });
});
