import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { DataSource, QueryRunner } from 'typeorm';
import { AppModule } from '../src/app.module';
import { SOFTV_ADMIN_ACTOR_ID } from '../src/modules/entitlements/admin-actor-context';
import { enableInternalAdmin, IA, iaAuth } from './internal-admin-auth';
import { CreatePlansAndSubscriptions1768900000000 } from '../src/migrations/1768900000000-CreatePlansAndSubscriptions';
import { addDays } from '../src/modules/finance/finance-schedule';
import { localDay } from '../src/modules/recurrence/recurrence-schedule';
import { ModulesContainer } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ALLOW_WHEN_RESTRICTED_KEY } from '../src/modules/entitlements/allow-when-restricted.decorator';
import { RecurrenceService } from '../src/modules/recurrence/recurrence.service';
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
  let rootId: string; // a real user: fiscal_documents.createdByUserId has an FK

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
      .post(`${IA}/plans`)
      .set(iaAuth)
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
    enableInternalAdmin();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    ds = app.get(DataSource);
    ent = app.get(EntitlementsService);
    const t = await mkTenant('root');
    rootId = await mkUser(t.id, `root-${suffix}@pl.test`, 'admin');
  });

  afterAll(async () => {
    // Every pl-* tenant belongs to this suite (also leftovers of an aborted run).
    const ids: string[] = (await ds.query(`SELECT id FROM tenants WHERE slug LIKE 'pl-%'`)).map(
      (r: { id: string }) => r.id,
    );
    const tables: { table_name: string }[] = await ds.query(
      `SELECT DISTINCT table_name FROM information_schema.columns
       WHERE column_name = 'tenantId' AND table_schema = 'public' AND table_name NOT IN ('tenants')`,
    );
    let pending = tables.map((t) => t.table_name);
    for (let pass = 0; pass < 8 && pending.length; pass++) {
      const next: string[] = [];
      for (const table of pending) {
        try {
          await ds.query(`DELETE FROM "${table}" WHERE "tenantId" = ANY($1)`, [ids]);
        } catch {
          next.push(table); // FK from another table: retry on the next pass
        }
      }
      pending = next;
    }
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [ids]);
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
        .post(`${IA}/plans`)
        .set(iaAuth)
        .send({ slug: `dep-${suffix}`, name: 'x', monthlyPriceCents: 0, modules: ['nfse'] })
        .expect(400);
      expect(res.body.error).toMatchObject({ code: 'PLAN_DEPENDENCY_MISSING', message: expect.stringContaining('servicos') });
    });

    it('AC3: negative price is 400; zero is accepted; slug taken 409; slug immutable', async () => {
      await http()
        .post(`${IA}/plans`)
        .set(iaAuth)
        .send({ slug: `neg-${suffix}`, name: 'x', monthlyPriceCents: -1, modules: [] })
        .expect(400);
      const plan = await mkPlan('zero', ['caixa']);
      const dup = await http()
        .post(`${IA}/plans`)
        .set(iaAuth)
        .send({ slug: plan.slug, name: 'x', monthlyPriceCents: 0, modules: [] })
        .expect(409);
      expect(dup.body.error.code).toBe('PLAN_SLUG_TAKEN');
      // production pipe forbids unknown fields (400); this app's pipe strips it. Either way the slug stays.
      await http().patch(`${IA}/plans/${plan.id}`).set(iaAuth).send({ slug: 'other' });
      const [{ slug }] = await ds.query(`SELECT slug FROM plans WHERE id = $1`, [plan.id]);
      expect(slug).toBe(plan.slug);
      await http()
        .patch(`${IA}/plans/${plan.id}`)
        .set(iaAuth)
        .send({ monthlyPriceCents: -5 })
        .expect(400);
    });

    it('internal admin only: a user JWT is 401, the old /backoffice/plans is gone (404)', async () => {
      const t = await mkTenant('adm');
      await mkUser(t.id, `adm-${suffix}@pl.test`, 'admin');
      const admin = await login(`adm-${suffix}@pl.test`, t.slug);
      await http().get(`${IA}/plans`).set(bearer(admin)).expect(401);
      await http().get('/backoffice/plans').set(bearer(admin)).expect(404);
    });

    it('lists with tenantsCount in sortOrder; limits are normalized (null = ilimitado)', async () => {
      const plan = await mkPlan('cnt', ['caixa'], { sortOrder: 9999, limits: { maxUsers: 2 } });
      const t = await mkTenant('cnt');
      await subscribe(t.id, plan.id);
      const list = await http().get(`${IA}/plans`).set(iaAuth).expect(200);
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
        .patch(`${IA}/plans/${plan.id}`)
        .set(iaAuth)
        .send({ isActive: false })
        .expect(200);
      expect(res.body).toMatchObject({ isActive: false, tenantsCount: 1 });
      expect(await mods()).toEqual(before);
      const [{ n }] = await ds.query(
        `SELECT count(*)::int n FROM backoffice_audit_log WHERE action = 'plan.deactivate' AND "actorUserId" = $1 AND payload->'after'->>'id' = $2`,
        [SOFTV_ADMIN_ACTOR_ID, plan.id],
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
        .patch(`${IA}/plans/${plan.id}`)
        .set(iaAuth)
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
        .patch(`${IA}/plans/${plan.id}`)
        .set(iaAuth)
        .send({ modules: ['caixa'] })
        .expect(200);
      expect(await ent.isEnabled(t.id, 'financeiro' as never)).toBe(false);
    });

    it('AC6: delete is 409 PLAN_IN_USE while referenced; unused plan deletes (204) with audit', async () => {
      const plan = await mkPlan('del', ['caixa']);
      const t = await mkTenant('del');
      await subscribe(t.id, plan.id);
      const res = await http().delete(`${IA}/plans/${plan.id}`).set(iaAuth).expect(409);
      expect(res.body.error).toMatchObject({ code: 'PLAN_IN_USE', message: expect.stringContaining('1 tenant') });
      await ds.query(`DELETE FROM tenant_subscriptions WHERE "tenantId" = $1`, [t.id]);
      await http().delete(`${IA}/plans/${plan.id}`).set(iaAuth).expect(204);
      const [{ n }] = await ds.query(
        `SELECT count(*)::int n FROM backoffice_audit_log WHERE action = 'plan.delete' AND "actorUserId" = $1 AND payload->'before'->>'id' = $2`,
        [SOFTV_ADMIN_ACTOR_ID, plan.id],
      );
      expect(n).toBe(1);
    });

    it('AC24 (plans): create and update write audit rows with before/after', async () => {
      const plan = await mkPlan('aud', ['caixa']);
      await http()
        .patch(`${IA}/plans/${plan.id}`)
        .set(iaAuth)
        .send({ monthlyPriceCents: 1500 })
        .expect(200);
      const rows = await ds.query(
        `SELECT action, payload FROM backoffice_audit_log WHERE "actorUserId" = $1 AND payload->'after'->>'id' = $2 ORDER BY "createdAt"`,
        [SOFTV_ADMIN_ACTOR_ID, plan.id],
      );
      expect(rows.map((r: { action: string }) => r.action)).toEqual(['plan.create', 'plan.update']);
      expect(rows[1].payload.before.monthlyPriceCents).toBe(0);
      expect(rows[1].payload.after.monthlyPriceCents).toBe(1500);
    });
  });

  describe('subscription and overrides (B3)', () => {
    let planIds: Record<string, string>;
    const today = () => localDay(new Date()).date;

    beforeAll(async () => {
      const rows = await ds.query(`SELECT id, slug FROM plans`);
      planIds = Object.fromEntries(rows.map((r: { id: string; slug: string }) => [r.slug, r.id]));
    });

    async function tenantWithAdmin(tag: string, plan: string, status = 'ativo') {
      const t = await mkTenant(tag);
      await mkUser(t.id, `${tag}-${suffix}@pl.test`, 'admin');
      await subscribe(t.id, planIds[plan], status);
      const token = await login(`${tag}-${suffix}@pl.test`, t.slug);
      const mods = async () =>
        (await http().get('/me/modules').set(bearer(token)).expect(200)).body as {
          module: string;
          enabled: boolean;
          source: string;
        }[];
      const mod = async (m: string) => (await mods()).find((x) => x.module === m)!;
      return { ...t, token, mods, mod };
    }
    const putMod = (id: string, module: string, enabled: boolean | null) =>
      http().put(`${IA}/tenants/${id}/modules/${module}`).set(iaAuth).send({ enabled });
    const putSub = (id: string, body: object) =>
      http().put(`${IA}/tenants/${id}/subscription`).set(iaAuth).send(body);

    it('AC8: override on over a plan without the module is an add-on', async () => {
      const t = await tenantWithAdmin('ac8', 'essencial');
      expect(await t.mod('financeiro')).toMatchObject({ enabled: false, source: 'off' });
      const res = await putMod(t.id, 'financeiro', true).expect(200);
      expect(res.body.find((m: { module: string }) => m.module === 'financeiro')).toMatchObject({
        enabled: true,
        source: 'addon',
        override: true,
      });
      expect(await t.mod('financeiro')).toMatchObject({ enabled: true, source: 'addon' });
    });

    it('AC9: override off removes a plan module; its endpoints answer 403 MODULE_DISABLED', async () => {
      const t = await tenantWithAdmin('ac9', 'comercio-plus');
      expect(await t.mod('cobranca')).toMatchObject({ enabled: true, source: 'plano' });
      await putMod(t.id, 'cobranca', false).expect(200);
      expect(await t.mod('cobranca')).toMatchObject({ enabled: false, source: 'removido' });
      const res = await http().get('/charges').set(bearer(t.token)).expect(403);
      expect(res.body.code).toBe('MODULE_DISABLED');
    });

    it('AC10: add-on without its dependency is rejected, and reported inativo_dependencia after a plan change', async () => {
      const t = await tenantWithAdmin('ac10', 'essencial');
      const res = await putMod(t.id, 'cobranca', true).expect(400);
      expect(res.body.error.code).toBe('MODULE_DEPENDENCY_MISSING');
      // valid on comercio-plus-like state, then the plan changes underneath the override
      await putMod(t.id, 'financeiro', true).expect(200);
      await putMod(t.id, 'cobranca', true).expect(200);
      await putMod(t.id, 'financeiro', null).expect(200);
      expect(await t.mod('cobranca')).toMatchObject({ enabled: false, source: 'inativo_dependencia' });
    });

    it('AC11: "Seguir plano" (null) deletes the override row', async () => {
      const t = await tenantWithAdmin('ac11', 'comercio-plus');
      await putMod(t.id, 'cobranca', false).expect(200);
      const res = await putMod(t.id, 'cobranca', null).expect(200);
      expect(res.body.find((m: { module: string }) => m.module === 'cobranca')).toMatchObject({
        enabled: true,
        source: 'plano',
        override: null,
      });
      const rows = await ds.query(`SELECT 1 FROM tenant_modules WHERE "tenantId" = $1 AND module = 'cobranca'`, [t.id]);
      expect(rows).toHaveLength(0);
      await putMod(t.id, 'cobranca', 'yes' as never).expect(400);
    });

    it('AC13: a plan change above a limit is allowed with a warning', async () => {
      const t = await tenantWithAdmin('ac13', 'completo');
      for (const n of [1, 2, 3, 4]) await mkUser(t.id, `u${n}-${suffix}@ac13.test`, 'cashier');
      // admin + 4 cashiers = 5 active users; essencial allows 3
      const res = await putSub(t.id, { planId: planIds['essencial'], status: 'ativo' }).expect(200);
      expect(res.body.warnings).toEqual([{ limit: 'maxUsers', max: 3, current: 5 }]);
      expect(res.body.usage.users).toBe(5);
    });

    it('AC22/23: status drives access; extending the trial or setting ativo restores it at once', async () => {
      const t = await tenantWithAdmin('ac22', 'essencial', 'trial');
      await putSub(t.id, { planId: planIds['essencial'], status: 'trial', trialEndsAt: addDays(today(), -10) }).expect(200);
      let sub = (await http().get(`${IA}/tenants/${t.id}/subscription`).set(iaAuth).expect(200)).body;
      expect(sub.access).toMatchObject({ state: 'trial_expired', access: 'restrito' });
      await putSub(t.id, { planId: planIds['essencial'], status: 'cancelado' }).expect(200);
      sub = (await http().get(`${IA}/tenants/${t.id}/subscription`).set(iaAuth).expect(200)).body;
      expect(sub.access).toMatchObject({ state: 'cancelado', access: 'restrito' });
      await putSub(t.id, { planId: planIds['essencial'], status: 'ativo' }).expect(200);
      expect(await ent.access(t.id)).toMatchObject({ state: 'ativo', access: 'full' });
      await putSub(t.id, { planId: planIds['essencial'], status: 'trial', trialEndsAt: addDays(today(), -2) }).expect(200);
      expect(await ent.access(t.id)).toMatchObject({ state: 'grace', graceDaysLeft: 6 });
    });

    it('validates the subscription body (billing day, status, unknown plan)', async () => {
      const t = await tenantWithAdmin('val', 'essencial');
      const base = { planId: planIds['essencial'], status: 'ativo' };
      await putSub(t.id, { ...base, billingDay: 29 }).expect(400);
      await putSub(t.id, { ...base, status: 'pago' }).expect(400);
      await putSub(t.id, { ...base, trialEndsAt: '10/01/2027' }).expect(400);
      await putSub(t.id, { ...base, planId: '00000000-0000-4000-8000-000000000000' }).expect(404);
    });

    it('AC24: subscription changes are audited with before/after and listed on the tenant', async () => {
      const t = await tenantWithAdmin('ac24', 'essencial');
      await putSub(t.id, { planId: planIds['completo'], status: 'trial', trialEndsAt: addDays(today(), 5), billingDay: 10, notes: 'acordo' }).expect(200);
      await putMod(t.id, 'nfse', false).expect(200);
      const audit = (await http().get(`${IA}/tenants/${t.id}/audit`).set(iaAuth).expect(200)).body.items;
      const sub = audit.find((a: { action: string }) => a.action === 'subscription.set');
      expect(sub.payload.before).toMatchObject({ planSlug: 'essencial', status: 'ativo' });
      expect(sub.payload.after).toMatchObject({ status: 'trial', billingDay: 10, notes: 'acordo' });
      const mod = audit.find((a: { action: string }) => a.action === 'module.set');
      expect(mod.payload).toMatchObject({ module: 'nfse', before: null, after: false });
    });

    it('D10: moving to a plan with financeiro seeds the categories', async () => {
      const t = await tenantWithAdmin('d10', 'essencial');
      const count = async () =>
        (await ds.query(`SELECT count(*)::int n FROM financial_categories WHERE "tenantId" = $1`, [t.id]))[0].n;
      expect(await count()).toBe(0);
      await putSub(t.id, { planId: planIds['comercio-plus'], status: 'ativo' }).expect(200);
      expect(await count()).toBeGreaterThan(0);
    });

    it('approval with a plan starts a trial: trialEndsAt = today + N - 1 (default 14)', async () => {
      const pending = async (tag: string) => {
        const t = await mkTenant(tag);
        await ds.query(`UPDATE tenants SET "isActive" = false WHERE id = $1`, [t.id]);
        await ds.query(`INSERT INTO tenant_subscriptions ("tenantId","planId",status) VALUES ($1,$2,'trial')`, [t.id, planIds['essencial']]);
        return t;
      };
      const getSub = async (id: string) => (await http().get(`${IA}/tenants/${id}/subscription`).set(iaAuth).expect(200)).body;
      const t = await pending('act');
      await http().post(`${IA}/tenants/${t.id}/approve`).set(iaAuth).send({ planId: planIds['servicos'] }).expect(200);
      let sub = await getSub(t.id);
      expect(sub).toMatchObject({ status: 'trial', trialEndsAt: addDays(today(), 13) });
      expect(sub.plan.slug).toBe('servicos');
      const t3 = await pending('act3');
      await http().post(`${IA}/tenants/${t3.id}/approve`).set(iaAuth).send({ planId: planIds['servicos'], trialDays: 0 }).expect(400);
      await http().post(`${IA}/tenants/${t3.id}/approve`).set(iaAuth).send({ planId: planIds['servicos'], trialDays: 3 }).expect(200);
      expect((await getSub(t3.id)).trialEndsAt).toBe(addDays(today(), 2));
      // suspending keeps the subscription untouched
      await http().post(`${IA}/tenants/${t3.id}/suspend`).set(iaAuth).send({ reason: 'teste' }).expect(200);
      sub = await getSub(t3.id);
      expect(sub.trialEndsAt).toBe(addDays(today(), 2));
    });

    it('tenant list carries the plan; detail carries subscriptionStatus and accessState', async () => {
      const t = await tenantWithAdmin('lst', 'servicos', 'inadimplente');
      const res = await http().get(`${IA}/tenants?q=pl-lst-${suffix}`).set(iaAuth).expect(200);
      expect(res.body.items[0]).toMatchObject({ id: t.id, plan: { name: 'Serviços' } });
      const detail = await http().get(`${IA}/tenants/${t.id}`).set(iaAuth).expect(200);
      expect(detail.body.extra).toMatchObject({ subscriptionStatus: 'inadimplente', accessState: 'inadimplente' });
    });
  });

  describe('limits (B4)', () => {
    let planIds: Record<string, string>;
    beforeAll(async () => {
      const rows = await ds.query(`SELECT id, slug FROM plans`);
      planIds = Object.fromEntries(rows.map((r: { id: string; slug: string }) => [r.slug, r.id]));
    });
    const newUser = (email: string) => ({ email, password: 'Passw0rd!', name: 'N', role: 'cashier' });

    it('AC14: 4th user on maxUsers=3 is 403 PLAN_LIMIT_REACHED; reactivation too; superadmin can ignore (audited)', async () => {
      const t = await mkTenant('ac14');
      await subscribe(t.id, planIds['essencial']);
      await mkUser(t.id, `adm-ac14-${suffix}@pl.test`, 'admin');
      await mkUser(t.id, `m-ac14-${suffix}@pl.test`, 'manager');
      await mkUser(t.id, `c-ac14-${suffix}@pl.test`, 'cashier');
      const [{ id: inactiveId }] = await ds.query(
        `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'T','cashier',false,'x') RETURNING id`,
        [t.id, `off-ac14-${suffix}@pl.test`],
      );
      const admin = await login(`adm-ac14-${suffix}@pl.test`, t.slug);

      const blocked = await http().post('/users').set(bearer(admin)).send(newUser(`n-${suffix}@ac14.test`)).expect(403);
      expect(blocked.body).toMatchObject({ code: 'PLAN_LIMIT_REACHED', limit: 'maxUsers', max: 3, current: 3 });
      const react = await http().patch(`/users/${inactiveId}`).set(bearer(admin)).send({ isActive: true }).expect(403);
      expect(react.body.code).toBe('PLAN_LIMIT_REACHED');
      // unrelated edits are never blocked
      await http().patch(`/users/${inactiveId}`).set(bearer(admin)).send({ name: 'Renamed' }).expect(200);

      const bo = await http().post(`${IA}/tenants/${t.id}/users`).set(iaAuth).send(newUser(`bo-${suffix}@ac14.test`)).expect(403);
      expect(bo.body.error.code).toBe('PLAN_LIMIT_REACHED');
      await http().patch(`${IA}/tenants/${t.id}/users/${inactiveId}/status`).set(iaAuth).send({ isActive: true }).expect(403);
      await http().post(`${IA}/tenants/${t.id}/users`).set(iaAuth).send({ ...newUser(`ign-${suffix}@ac14.test`), ignoreLimit: true }).expect(201);
      const [{ n }] = await ds.query(
        `SELECT count(*)::int n FROM backoffice_audit_log WHERE "tenantId" = $1 AND action = 'user.create' AND payload->>'ignoredLimit' = 'true'`,
        [t.id],
      );
      expect(n).toBe(1);

      // raising the plan unblocks creation (usage now 4 <= completo's unlimited)
      await http().put(`${IA}/tenants/${t.id}/subscription`).set(iaAuth).send({ planId: planIds['completo'], status: 'ativo' }).expect(200);
      await http().post('/users').set(bearer(admin)).send(newUser(`ok-${suffix}@ac14.test`)).expect(201);
    });

    it('parallel user creates at the limit: only the free slots succeed (tenant row lock)', async () => {
      const t = await mkTenant('uslot');
      await subscribe(t.id, planIds['essencial']); // maxUsers 3
      await mkUser(t.id, `adm-us-${suffix}@pl.test`, 'admin');
      await mkUser(t.id, `m-us-${suffix}@pl.test`, 'manager');
      const admin = await login(`adm-us-${suffix}@pl.test`, t.slug);
      const rs = await Promise.all(
        [1, 2, 3, 4, 5].map((n) => http().post('/users').set(bearer(admin)).send(newUser(`p${n}-${suffix}@us.test`))),
      );
      expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
      expect(rs.filter((r) => r.status === 403)).toHaveLength(4);
      const [{ n }] = await ds.query(`SELECT count(*)::int n FROM users WHERE "tenantId" = $1`, [t.id]);
      expect(n).toBe(3);
      // internal admin path shares the lock
      const bo = await Promise.all(
        [1, 2, 3].map((k) => http().post(`${IA}/tenants/${t.id}/users`).set(iaAuth).send(newUser(`bo${k}-${suffix}@us.test`))),
      );
      expect(bo.every((r) => r.status === 403)).toBe(true);
    });

    it('legado tenants have no limits', async () => {
      const t = await mkTenant('lim-legado');
      await subscribe(t.id, planIds['legado']);
      await mkUser(t.id, `adm-lg-${suffix}@pl.test`, 'admin');
      const admin = await login(`adm-lg-${suffix}@pl.test`, t.slug);
      for (const n of [1, 2, 3, 4]) await http().post('/users').set(bearer(admin)).send(newUser(`l${n}-${suffix}@lg.test`)).expect(201);
    });

    it('AC15: two parallel opens on maxOpenCashRegisters=1 -> exactly one 201, the other 403', async () => {
      const t = await mkTenant('ac15');
      await subscribe(t.id, planIds['essencial']);
      await mkUser(t.id, `a-ac15-${suffix}@pl.test`, 'cashier');
      await mkUser(t.id, `b-ac15-${suffix}@pl.test`, 'cashier');
      const a = await login(`a-ac15-${suffix}@pl.test`, t.slug);
      const b = await login(`b-ac15-${suffix}@pl.test`, t.slug);
      const open = (tok: string) => http().post('/cash/open').set(bearer(tok)).send({ initialBalance: 10 });
      const [r1, r2] = await Promise.all([open(a), open(b)]);
      expect([r1.status, r2.status].sort()).toEqual([201, 403]);
      const denied = r1.status === 403 ? r1 : r2;
      expect(denied.body).toMatchObject({ code: 'PLAN_LIMIT_REACHED', limit: 'maxOpenCashRegisters', max: 1, current: 1 });
      const [{ n }] = await ds.query(`SELECT count(*)::int n FROM cash_registers WHERE "tenantId" = $1 AND status = 'open'`, [t.id]);
      expect(n).toBe(1);
      // the same user still gets the existing message, and closing frees the slot
      const winner = r1.status === 201 ? a : b;
      const loser = r1.status === 201 ? b : a;
      await open(winner).expect(400);
      await http().post('/cash/close').set(bearer(winner)).send({ finalBalance: 10 });
      await open(loser).expect(201);
      await ds.query(`DELETE FROM cash_registers WHERE "tenantId" = $1`, [t.id]);
    });

    it('unlimited plans open several registers at once', async () => {
      const t = await mkTenant('unl');
      await subscribe(t.id, planIds['completo']);
      await mkUser(t.id, `a-unl-${suffix}@pl.test`, 'cashier');
      await mkUser(t.id, `b-unl-${suffix}@pl.test`, 'cashier');
      const a = await login(`a-unl-${suffix}@pl.test`, t.slug);
      const b = await login(`b-unl-${suffix}@pl.test`, t.slug);
      await Promise.all([a, b].map((tok) => http().post('/cash/open').set(bearer(tok)).send({ initialBalance: 0 }).expect(201)));
      await ds.query(`DELETE FROM cash_registers WHERE "tenantId" = $1`, [t.id]);
    });
  });

  describe('restricted mode (B5)', () => {
    let planIds: Record<string, string>;
    const today = () => localDay(new Date()).date;
    beforeAll(async () => {
      const rows = await ds.query(`SELECT id, slug FROM plans`);
      planIds = Object.fromEntries(rows.map((r: { id: string; slug: string }) => [r.slug, r.id]));
    });
    const setSub = async (tenantId: string, status: string, trialEndsAt: string | null = null) => {
      await ds.query(
        `UPDATE tenant_subscriptions SET status = $2, "trialEndsAt" = $3 WHERE "tenantId" = $1`,
        [tenantId, status, trialEndsAt],
      );
      ent.invalidate(tenantId);
    };
    const productBody = (n: string) => ({ name: `P ${n}`, sku: `S-${n}-${suffix}`, price: 10, cost: 5 });

    it('the restricted-mode allowlist is exactly the approved list (pinned)', () => {
      const methods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL'];
      const found: string[] = [];
      for (const mod of app.get(ModulesContainer).values()) {
        for (const w of mod.controllers.values()) {
          const cls = w.metatype as (new () => object) | null;
          if (!cls) continue;
          const base = String(Reflect.getMetadata(PATH_METADATA, cls) ?? '');
          for (const name of Object.getOwnPropertyNames(cls.prototype)) {
            const handler = (cls.prototype as Record<string, unknown>)[name];
            if (typeof handler !== 'function' || Reflect.getMetadata(METHOD_METADATA, handler) === undefined) continue;
            const allowance =
              Reflect.getMetadata(ALLOW_WHEN_RESTRICTED_KEY, handler) ??
              Reflect.getMetadata(ALLOW_WHEN_RESTRICTED_KEY, cls);
            if (!allowance) continue;
            const path = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
            const verb = methods[Reflect.getMetadata(METHOD_METADATA, handler) as number];
            found.push(`${verb} /${[base, path].join('/')} [${allowance}]`.replace(/\/+/g, '/'));
          }
        }
      }
      expect(found.sort()).toEqual(
        [
          'GET /pos/sale/:id [always]', // PosController is allowlisted as a class; GETs are never blocked anyway
          'GET /pos/sales [always]',
          'GET /pos/stats [always]',
          'GET /pos/scale-label-config [always]',
          'PUT /pos/scale-label-config [never]', // label settings are not part of the shift
          'POST /pos/sale [always]',
          'POST /pos/sale/:id/items [always]',
          'POST /pos/sale/:id/close [always]',
          'POST /pos/checkout [always]',
          'POST /cash/close [always]',
          'POST /finance/entry [always]',
          'POST /fiscal/documents/emissions [always]',
          'POST /fiscal/documents/recovery/stuck-emissions [always]',
          'POST /fiscal/documents/:documentId/cancel [always]',
          'POST /fiscal/documents/:documentId/void-number [always]',
          'POST /fiscal/documents/:documentId/reconcile-status [always]',
          'POST /service-orders/:id/nfse [always]',
          'POST /nfse/:id/cancel [always]',
          'POST /finance/titles/:id/payments [receivable-title]',
          'POST /charges/:id/payments [always]',
          'PATCH /users/:id [self-password]',
        ].sort(),
      );
    });

    it('AC19/20/21/23: trial past grace blocks new writes but never cuts the open shift', async () => {
      const t = await mkTenant('rst');
      await subscribe(t.id, planIds['essencial'], 'ativo');
      await mkUser(t.id, `adm-rst-${suffix}@pl.test`, 'admin');
      await mkUser(t.id, `cx-rst-${suffix}@pl.test`, 'cashier');
      await mkUser(t.id, `cx2-rst-${suffix}@pl.test`, 'cashier');
      const admin = await login(`adm-rst-${suffix}@pl.test`, t.slug);
      const cashier = await login(`cx-rst-${suffix}@pl.test`, t.slug);
      const cashier2 = await login(`cx2-rst-${suffix}@pl.test`, t.slug);
      // shift opened BEFORE restriction, with a product and stock
      await http().post('/cash/open').set(bearer(cashier)).send({ initialBalance: 50 }).expect(201);
      const product = (await http().post('/products').set(bearer(admin)).send(productBody('rst')).expect(201)).body;
      await http().post('/stock/in').set(bearer(admin)).send({ productId: product.id, quantity: 20, origin: 'F', reason: 'NF' }).expect(201);

      // grace (expired 2 days ago): everything still works
      await setSub(t.id, 'trial', addDays(today(), -2));
      await http().post('/products').set(bearer(admin)).send(productBody('grace')).expect(201);

      // restrito (expired 10 days ago)
      await setSub(t.id, 'trial', addDays(today(), -10));
      const blocked = await http().post('/products').set(bearer(admin)).send(productBody('blocked')).expect(403);
      expect(blocked.body).toMatchObject({ code: 'SUBSCRIPTION_RESTRICTED', reason: 'trial_expired' });
      await http().patch(`/products/${product.id}`).set(bearer(admin)).send({ price: 11 }).expect(403);
      const noOpen = await http().post('/cash/open').set(bearer(cashier2)).send({ initialBalance: 0 }).expect(403);
      expect(noOpen.body.code).toBe('SUBSCRIPTION_RESTRICTED');
      await http().post('/users').set(bearer(admin)).send({ email: `x-${suffix}@rst.test`, password: 'Passw0rd!', name: 'X', role: 'cashier' }).expect(403);
      // reads, exports and login keep working
      await http().get('/products').set(bearer(admin)).expect(200);
      await http().get('/me/modules').set(bearer(admin)).expect(200);
      await login(`adm-rst-${suffix}@pl.test`, t.slug);

      // AC20: sales on the register opened before restriction, then closing it
      for (const n of [1, 2]) {
        await http()
          .post('/pos/checkout')
          .set(bearer(cashier))
          .send({ items: [{ productId: product.id, quantity: n, unitPrice: 10 }], paymentMethod: 'cash', total: 10 * n, amountReceived: 10 * n })
          .expect(201);
      }
      await http().post('/cash/close').set(bearer(cashier)).send({ finalBalance: 80 }).expect(201);
      await http().post('/cash/open').set(bearer(cashier)).send({ initialBalance: 0 }).expect(403);

      // AC21: fiscal document actions are never blocked by the subscription
      const doc = await http().post('/fiscal/documents/00000000-0000-4000-8000-000000000000/cancel').set(bearer(admin)).send({});
      expect(doc.body.code).not.toBe('SUBSCRIPTION_RESTRICTED');

      // AC23: cancelado is restrito too; ativo restores everything at once (AC22)
      await setSub(t.id, 'cancelado');
      const canc = await http().post('/products').set(bearer(admin)).send(productBody('canc')).expect(403);
      expect(canc.body).toMatchObject({ code: 'SUBSCRIPTION_RESTRICTED', reason: 'cancelado' });
      await setSub(t.id, 'ativo');
      await http().post('/products').set(bearer(admin)).send(productBody('back')).expect(201);
      await setSub(t.id, 'inadimplente');
      await http().post('/products').set(bearer(admin)).send(productBody('late')).expect(201);
    });

    it('money RECEIVED can still be recorded while restrito (receber titles, charges); pagar and new titles cannot', async () => {
      const t = await mkTenant('rcv');
      await subscribe(t.id, planIds['essencial'], 'ativo');
      await mkUser(t.id, `adm-rcv-${suffix}@pl.test`, 'admin');
      const admin = await login(`adm-rcv-${suffix}@pl.test`, t.slug);
      // moving to a plan with financeiro seeds the categories (D10)
      await http().put(`${IA}/tenants/${t.id}/subscription`).set(iaAuth).send({ planId: planIds['comercio-plus'], status: 'ativo' }).expect(200);
      const [{ id: customerId }] = await ds.query(
        `INSERT INTO customers ("tenantId", name, "isActive") VALUES ($1,'Cliente',true) RETURNING id`,
        [t.id],
      );
      const cat = async (name: string) =>
        (await ds.query(`SELECT id FROM financial_categories WHERE "tenantId" = $1 AND name = $2`, [t.id, name]))[0].id;
      const mkTitle = async (body: object) =>
        (await http().post('/finance/titles').set(bearer(admin)).send({ dueDate: '2099-01-10', amount: 100, ...body }).expect(201)).body[0].id as string;
      const receber = await mkTitle({ type: 'receber', description: 'R', categoryId: await cat('Serviços'), customerId });
      const pagar = await mkTitle({ type: 'pagar', description: 'P', categoryId: await cat('Aluguel'), counterpartyName: 'X' });

      await setSub(t.id, 'cancelado');
      await http().post(`/finance/titles/${receber}/payments`).set(bearer(admin)).send({ paymentMethod: 'pix', amount: 40 }).expect(201);
      const blockedPay = await http().post(`/finance/titles/${pagar}/payments`).set(bearer(admin)).send({ paymentMethod: 'pix', amount: 40 }).expect(403);
      expect(blockedPay.body.code).toBe('SUBSCRIPTION_RESTRICTED');
      await http().post('/finance/titles').set(bearer(admin)).send({ type: 'pagar', description: 'N', categoryId: await cat('Aluguel'), counterpartyName: 'X', dueDate: '2099-01-10', amount: 1 }).expect(403);
      const charge = await http().post('/charges/00000000-0000-4000-8000-000000000000/payments').set(bearer(admin)).send({});
      expect(charge.body.code).not.toBe('SUBSCRIPTION_RESTRICTED');
    });

    it('a restricted user can change their own password and nothing else', async () => {
      const t = await mkTenant('pwd');
      await subscribe(t.id, planIds['essencial'], 'ativo');
      const adminId = await mkUser(t.id, `adm-pwd-${suffix}@pl.test`, 'admin');
      const otherId = await mkUser(t.id, `c-pwd-${suffix}@pl.test`, 'cashier');
      const admin = await login(`adm-pwd-${suffix}@pl.test`, t.slug);
      await setSub(t.id, 'cancelado');
      const patch = (id: string, body: object) => http().patch(`/users/${id}`).set(bearer(admin)).send(body);
      expect((await patch(adminId, { name: 'Novo' }).expect(403)).body.code).toBe('SUBSCRIPTION_RESTRICTED');
      await patch(otherId, { password: 'Other-pass-1' }).expect(403);
      await patch(adminId, { password: 'Passw0rd!', role: 'cashier' }).expect(403);
      await patch(adminId, { password: 'New-Passw0rd!' }).expect(200);
      await http().post('/auth/login').send({ email: `adm-pwd-${suffix}@pl.test`, password: 'New-Passw0rd!', tenantSlug: t.slug }).expect(201);
    });

    it('AC12: downgrade keeps the data, the APIs answer 403, the job skips the tenant; back to Completo restores', async () => {
      const t = await mkTenant('dwn');
      await subscribe(t.id, planIds['completo'], 'ativo');
      await mkUser(t.id, `adm-dwn-${suffix}@pl.test`, 'admin');
      const admin = await login(`adm-dwn-${suffix}@pl.test`, t.slug);
      const [{ id: customerId }] = await ds.query(
        `INSERT INTO customers ("tenantId", name, "isActive") VALUES ($1,'Cliente',true) RETURNING id`,
        [t.id],
      );
      await http().post('/service-orders').set(bearer(admin)).send({ customerId, items: [{ type: 'service', description: 'MO', quantity: 1, unitPrice: 100 }] }).expect(201);
      await http().post('/recurring-contracts').set(bearer(admin)).send({ customerId, description: 'Mensal', items: [{ description: 'M', quantity: 1, unitPrice: 50 }], billingDay: 1, startDate: '2026-01-01', autoBill: false }).expect(201);

      const recurrence = app.get(RecurrenceService);
      const runDue = jest.spyOn(recurrence, 'runDue').mockResolvedValue([]); // never touch other tenants' data
      const ranFor = async () => {
        runDue.mockClear();
        await recurrence.runDueForEnabledTenants();
        return runDue.mock.calls.map((c) => c[1]);
      };
      try {
        expect(await ranFor()).toContain(t.id);

        await subscribe(t.id, planIds['essencial'], 'ativo');
        ent.invalidateAll();
        const so = await http().get('/service-orders').set(bearer(admin)).expect(403);
        expect(so.body.code).toBe('MODULE_DISABLED');
        expect(await ranFor()).not.toContain(t.id);

        await subscribe(t.id, planIds['completo'], 'ativo');
        ent.invalidateAll();
        expect((await http().get('/service-orders').set(bearer(admin)).expect(200)).body.total).toBe(1);
        expect(await ranFor()).toContain(t.id);

        // restrito tenants generate nothing either
        await setSub(t.id, 'cancelado');
        expect(await ranFor()).not.toContain(t.id);
      } finally {
        runDue.mockRestore();
      }
      await ds.query(`DELETE FROM recurring_contracts WHERE "tenantId" = $1`, [t.id]);
      await ds.query(`DELETE FROM service_orders WHERE "tenantId" = $1`, [t.id]);
      await ds.query(`DELETE FROM tenant_sequences WHERE "tenantId" = $1`, [t.id]);
      await ds.query(`DELETE FROM customers WHERE "tenantId" = $1`, [t.id]);
    });
  });

  describe('me/access and me/plan (B6)', () => {
    let planIds: Record<string, string>;
    beforeAll(async () => {
      const rows = await ds.query(`SELECT id, slug FROM plans`);
      planIds = Object.fromEntries(rows.map((r: { id: string; slug: string }) => [r.slug, r.id]));
    });

    async function tenantWith(tag: string, plan: string, status = 'ativo', trialEndsAt: string | null = null) {
      const t = await mkTenant(tag);
      await subscribe(t.id, planIds[plan], status);
      await ds.query(`UPDATE tenant_subscriptions SET "trialEndsAt" = $2 WHERE "tenantId" = $1`, [t.id, trialEndsAt]);
      const tokens: Record<string, string> = {};
      for (const role of ['admin', 'manager', 'cashier']) {
        await mkUser(t.id, `${role}-${tag}-${suffix}@pl.test`, role);
        tokens[role] = await login(`${role}-${tag}-${suffix}@pl.test`, t.slug);
      }
      return { ...t, tokens };
    }

    it('AC25: ADMIN gets /me/plan; MANAGER and CASHIER get 403; /me/access works for every role', async () => {
      const t = await tenantWith('pln', 'essencial', 'trial', localDay(new Date()).date);
      await http().get('/me/plan').set(bearer(t.tokens.manager)).expect(403);
      await http().get('/me/plan').set(bearer(t.tokens.cashier)).expect(403);
      for (const role of ['admin', 'manager', 'cashier']) {
        await http().get('/me/access').set(bearer(t.tokens[role])).expect(200);
      }
      const plan = (await http().get('/me/plan').set(bearer(t.tokens.admin)).expect(200)).body;
      expect(plan).toMatchObject({
        tenantName: `pl-pln-${suffix}`,
        planName: 'Essencial',
        status: 'trial',
        state: 'trial',
        access: 'full',
        daysLeft: 1,
        graceDaysLeft: null,
        plan: { slug: 'essencial', monthlyPriceCents: 0, limits: { maxUsers: 3, maxOpenCashRegisters: 1 } },
        limits: { maxUsers: 3, maxOpenCashRegisters: 1 },
        usage: { users: 3, openCashRegisters: 0, nfceMonth: 0, nfseMonth: 0, establishments: 0 },
      });
      expect(plan.plan.tenantsCount).toBeUndefined();
      expect(plan.modules.adicionais).toEqual([]);
      expect([...plan.modules.plano].sort()).toEqual(['caixa', 'estoque', 'nfce', 'pdv']);
    });

    it('/me/access exposes the WhatsApp number from SALES_WHATSAPP (digits only) or null', async () => {
      const t = await tenantWith('wpp', 'essencial');
      const res = (await http().get('/me/access').set(bearer(t.tokens.cashier)).expect(200)).body;
      expect(res.salesWhatsapp).toBe(process.env.SALES_WHATSAPP?.replace(/\D/g, '') || null);
      expect(res.tenantName).toBe(`pl-wpp-${suffix}`);
    });

    it('/me/plan splits plan modules from add-ons', async () => {
      const t = await tenantWith('mod', 'essencial');
      await http().put(`${IA}/tenants/${t.id}/modules/financeiro`).set(iaAuth).send({ enabled: true }).expect(200);
      const plan = (await http().get('/me/plan').set(bearer(t.tokens.admin)).expect(200)).body;
      expect(plan.modules.adicionais).toEqual(['financeiro']);
      expect(plan.modules.plano).not.toContain('financeiro');
    });

    it('AC26: suggestions name the cheapest-order active plan per locked module, null when none', async () => {
      const t = await tenantWith('sug', 'essencial');
      const sug = (await http().get('/me/access').set(bearer(t.tokens.cashier)).expect(200)).body.suggestions;
      expect(sug.servicos).toEqual({ slug: 'servicos', name: 'Serviços' });
      expect(sug.nfse).toEqual({ slug: 'servicos', name: 'Serviços' });
      expect(sug.financeiro).toEqual({ slug: 'comercio-plus', name: 'Comércio+' });
      expect(sug.pdv).toBeUndefined(); // already effective
      // a deactivated plan is never suggested
      const comercio = (await http().get(`${IA}/plans`).set(iaAuth).expect(200)).body.find((p: { slug: string }) => p.slug === 'comercio-plus');
      await http().patch(`${IA}/plans/${comercio.id}`).set(iaAuth).send({ isActive: false }).expect(200);
      try {
        const after = (await http().get('/me/access').set(bearer(t.tokens.cashier)).expect(200)).body.suggestions;
        expect(after.financeiro).toEqual({ slug: 'completo', name: 'Completo' });
      } finally {
        await http().patch(`${IA}/plans/${comercio.id}`).set(iaAuth).send({ isActive: true }).expect(200);
      }
    });

    it('AC16: NFC-e/NFS-e usage counts the Sao Paulo month and never blocks anything', async () => {
      const t = await tenantWith('fis', 'completo');
      const [{ id: est }] = await ds.query(
        `INSERT INTO establishments ("tenantId","legalName",cnpj) VALUES ($1,'E','11222333000181') RETURNING id`,
        [t.id],
      );
      const first = `${localDay(new Date()).competence}-01`;
      const doc = (model: string, n: number, createdAt: string) =>
        ds.query(
          `INSERT INTO fiscal_documents ("tenantId","establishmentId","documentModel",environment,series,number,state,"schemaVersion","createdByUserId","createdAt")
           VALUES ($1,$2,$3,'HOMOLOGATION',1,$4,'PREPARED','1',$5,$6)`,
          [t.id, est, model, n, rootId, createdAt],
        );
      await doc('NFCE_65', 1, `${first}T03:30:00Z`); // 00:30 SP on the 1st: this month
      await doc('NFCE_65', 2, `${first}T02:30:00Z`); // 23:30 SP on the last day of the previous month
      await doc('NFSE', 3, `${first}T12:00:00Z`);
      await doc('NFSE', 4, '2020-01-15T12:00:00Z');
      const { usage } = (await http().get('/me/plan').set(bearer(t.tokens.admin)).expect(200)).body;
      expect(usage).toMatchObject({ nfceMonth: 1, nfseMonth: 1, establishments: 1 });
    });
  });
});
