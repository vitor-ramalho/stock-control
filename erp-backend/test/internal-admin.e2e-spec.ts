import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { SOFTV_ADMIN_ACTOR_ID } from '../src/modules/entitlements/admin-actor-context';
import { IntegrationKeysService } from '../src/modules/integrations/integration-keys.service';
import { validationExceptionFactory } from '../src/common/validation-messages';

// Needs a migrated + seeded Postgres (DB_* env). softv-admin → Caixa contract (backoffice-unificado).
describe('Internal admin API E2E', () => {
  const TOKEN = 'e2e-'.padEnd(64, 'x');
  const ACTOR = 'ana@softv.cloud';
  const BASE = '/internal/admin/v1';
  const suffix = Date.now().toString(36);
  let app: INestApplication;
  let ds: DataSource;
  const t = { pending: '', active: '', suspended: '' };
  const http = () => request(app.getHttpServer());
  const auth = { Authorization: `Bearer ${TOKEN}`, 'X-Admin-Actor': ACTOR };
  const get = (path: string) => http().get(`${BASE}${path}`).set(auth);
  const post = (path: string, body: object = {}) =>
    http().post(`${BASE}${path}`).set(auth).send(body);
  const put = (path: string, body: object) =>
    http().put(`${BASE}${path}`).set(auth).send(body);

  async function mkTenant(
    tag: string,
    isActive: boolean,
    plan: string,
    status: string,
    trialEndsAt: string | null,
  ) {
    const name = `ia-${tag}-${suffix}`;
    const [row] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$1,$2) RETURNING id`,
      [name, isActive],
    );
    await ds.query(
      `INSERT INTO tenant_subscriptions ("tenantId","planId",status,"trialEndsAt")
       SELECT $1, id, $3, $4 FROM plans WHERE slug = $2`,
      [row.id, plan, status, trialEndsAt],
    );
    await ds.query(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'Dona',$3,true,'x')`,
      [row.id, `owner-${tag}-${suffix}@ia.test`, 'admin'],
    );
    return row.id as string;
  }

  beforeAll(async () => {
    process.env.ADMIN_INTERNAL_TOKEN = TOKEN;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: validationExceptionFactory,
      }),
    );
    await app.init();
    ds = app.get(DataSource);
    t.pending = await mkTenant('pending', false, 'essencial', 'trial', null);
    // cancelado = restricted subscription: mutations must still pass (no SubscriptionAccessInterceptor effect)
    t.active = await mkTenant('active', true, 'essencial', 'cancelado', null);
    t.suspended = await mkTenant(
      'suspended',
      false,
      'essencial',
      'trial',
      '2026-01-10',
    );
    await ds.query(
      `INSERT INTO establishments ("tenantId", "legalName", cnpj) VALUES ($1, 'Loja', $2)`,
      [t.active, `12${Date.now().toString().slice(-12)}`],
    );
  });

  afterAll(async () => {
    const ids: string[] = (
      await ds.query(`SELECT id FROM tenants WHERE slug LIKE 'ia-%'`)
    ).map((r: { id: string }) => r.id);
    const tables: { table_name: string }[] = await ds.query(
      `SELECT DISTINCT table_name FROM information_schema.columns
       WHERE column_name = 'tenantId' AND table_schema = 'public' AND table_name NOT IN ('tenants')`,
    );
    let pending = tables.map((x) => x.table_name);
    for (let pass = 0; pass < 8 && pending.length; pass++) {
      const next: string[] = [];
      for (const table of pending) {
        try {
          await ds.query(`DELETE FROM "${table}" WHERE "tenantId" = ANY($1)`, [
            ids,
          ]);
        } catch {
          next.push(table); // FK from another table: retry on the next pass
        }
      }
      pending = next;
    }
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [ids]);
    await app.close();
  });

  describe('auth', () => {
    it('401 without token, with wrong token; contract error shape', async () => {
      const res = await http().get(`${BASE}/health`).expect(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHORIZED', message: expect.any(String) },
      });
      await http()
        .get(`${BASE}/health`)
        .set({ ...auth, Authorization: 'Bearer nope' })
        .expect(401);
    });

    it('400 ADMIN_ACTOR_REQUIRED without X-Admin-Actor', async () => {
      const res = await http()
        .get(`${BASE}/health`)
        .set({ Authorization: `Bearer ${TOKEN}` })
        .expect(400);
      expect(res.body.error.code).toBe('ADMIN_ACTOR_REQUIRED');
    });

    it('the old /backoffice routes are gone: 404 even with the internal token', async () => {
      await http().get('/backoffice/tenants').set(auth).expect(404);
      await http().get('/backoffice/plans').set(auth).expect(404);
    });
  });

  it('health + stats', async () => {
    expect((await get('/health').expect(200)).body).toEqual({
      ok: true,
      product: 'caixa',
      version: expect.any(String),
    });
    const { tenants } = (await get('/stats').expect(200)).body;
    expect(tenants.pending).toBeGreaterThanOrEqual(1);
    expect(tenants.active).toBeGreaterThanOrEqual(1);
    expect(tenants.suspended).toBeGreaterThanOrEqual(1);
  });

  describe('list', () => {
    it('maps status and filters by it', async () => {
      const all = (await get(`/tenants?q=${suffix}`).expect(200)).body;
      expect(all.total).toBe(3);
      const byId = Object.fromEntries(
        all.items.map((i: { id: string; status: string }) => [i.id, i.status]),
      );
      expect(byId).toEqual({
        [t.pending]: 'pending',
        [t.active]: 'active',
        [t.suspended]: 'suspended',
      });
      const pend = (
        await get(`/tenants?status=pending&q=${suffix}`).expect(200)
      ).body;
      expect(pend.items.map((i: { id: string }) => i.id)).toEqual([t.pending]);
      expect(pend.items[0]).toMatchObject({
        name: `ia-pending-${suffix}`,
        slug: `ia-pending-${suffix}`,
        plan: { code: 'essencial', name: expect.any(String) },
        ownerEmail: `owner-pending-${suffix}@ia.test`,
        document: null,
      });
      expect(new Date(pend.items[0].createdAt).toISOString()).toBe(
        pend.items[0].createdAt,
      );
    });

    it('searches by owner e-mail and by CNPJ digits', async () => {
      const byEmail = (
        await get(`/tenants?q=owner-suspended-${suffix}`).expect(200)
      ).body;
      expect(byEmail.items.map((i: { id: string }) => i.id)).toEqual([
        t.suspended,
      ]);
      const [{ cnpj }] = await ds.query(
        `SELECT cnpj FROM establishments WHERE "tenantId" = $1`,
        [t.active],
      );
      const masked = `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
      const byDoc = (
        await get(`/tenants?q=${encodeURIComponent(masked)}`).expect(200)
      ).body;
      expect(
        byDoc.items.map((i: { id: string; document: string }) => [
          i.id,
          i.document,
        ]),
      ).toEqual([[t.active, cnpj]]);
    });

    it('paginates and validates', async () => {
      const p1 = (
        await get(`/tenants?q=${suffix}&page=1&pageSize=2`).expect(200)
      ).body;
      const p2 = (
        await get(`/tenants?q=${suffix}&page=2&pageSize=2`).expect(200)
      ).body;
      expect([p1.items.length, p2.items.length, p1.total, p2.total]).toEqual([
        2, 1, 3, 3,
      ]);
      expect(
        new Set([...p1.items, ...p2.items].map((i: { id: string }) => i.id))
          .size,
      ).toBe(3);
      await get('/tenants?pageSize=101').expect(400);
      await get('/tenants?status=bogus').expect(400);
    });
  });

  describe('detail', () => {
    it('returns users and extra', async () => {
      const d = (await get(`/tenants/${t.suspended}`).expect(200)).body;
      expect(d).toMatchObject({ id: t.suspended, status: 'suspended' });
      expect(d.users).toEqual([
        {
          id: expect.any(String),
          name: 'Dona',
          email: `owner-suspended-${suffix}@ia.test`,
          role: 'admin',
          active: true,
        },
      ]);
      expect(d.extra).toEqual({
        subscriptionStatus: 'trial',
        accessState: 'trial_expired',
        trialEndsAt: '2026-01-10',
      });
    });

    it('404 TENANT_NOT_FOUND, also for a malformed (non-UUID) id (CONTRACT v1.1)', async () => {
      const res = await get(
        '/tenants/00000000-0000-4000-8000-000000000001',
      ).expect(404);
      expect(res.body.error.code).toBe('TENANT_NOT_FOUND');
      for (const req of [
        () => get('/tenants/not-a-uuid'),
        () => get('/tenants/123/modules'),
        () => get('/tenants/not-a-uuid/loyalty/program'),
        () => get('/tenants/not-a-uuid/loyalty/program/qr.pdf'),
        () => post('/tenants/not-a-uuid/loyalty/program/rotate-qr'),
        () => put('/tenants/not-a-uuid/loyalty/program', {}),
      ]) {
        const r = await req().expect(404);
        expect(r.body.error.code).toBe('TENANT_NOT_FOUND');
      }
      expect(
        (
          await get(
            '/tenants/00000000-0000-4000-8000-000000000001/modules',
          ).expect(404)
        ).body.error.code,
      ).toBe('TENANT_NOT_FOUND');
    });
  });

  describe('transitions', () => {
    it('approve pending → active, starts the trial, audits the admin e-mail', async () => {
      const res = await post(`/tenants/${t.pending}/approve`).expect(200);
      expect(res.body).toMatchObject({ id: t.pending, status: 'active' });
      const [sub] = await ds.query(
        `SELECT "trialEndsAt"::text AS d, "updatedBy" FROM tenant_subscriptions WHERE "tenantId" = $1`,
        [t.pending],
      );
      expect(sub.d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(sub.updatedBy).toBe(SOFTV_ADMIN_ACTOR_ID);
      const rows = await ds.query(
        `SELECT action, "actorUserId", "actorEmail" FROM backoffice_audit_log WHERE "tenantId" = $1 ORDER BY "createdAt"`,
        [t.pending],
      );
      expect(rows.map((r: { action: string }) => r.action)).toEqual([
        'subscription.set',
        'tenant.status',
      ]);
      for (const r of rows)
        expect(r).toMatchObject({
          actorUserId: SOFTV_ADMIN_ACTOR_ID,
          actorEmail: ACTOR,
        });
    });

    it('409 INVALID_TRANSITION when not in the source state', async () => {
      const res = await post(`/tenants/${t.active}/approve`).expect(409);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
      await post(`/tenants/${t.active}/reactivate`).expect(409);
      await post(`/tenants/${t.suspended}/suspend`, { reason: 'x' }).expect(
        409,
      );
    });

    it('suspend requires a reason (≤500) and records it', async () => {
      expect(
        (await post(`/tenants/${t.active}/suspend`).expect(400)).body.error
          .code,
      ).toBe('BAD_REQUEST');
      await post(`/tenants/${t.active}/suspend`, { reason: '   ' }).expect(400);
      await post(`/tenants/${t.active}/suspend`, {
        reason: 'a'.repeat(501),
      }).expect(400);
      const res = await post(`/tenants/${t.active}/suspend`, {
        reason: 'Falta de pagamento',
      }).expect(200);
      expect(res.body.status).toBe('suspended');
      const [row] = await ds.query(
        `SELECT payload, "actorEmail" FROM backoffice_audit_log WHERE "tenantId" = $1 AND action = 'tenant.status'`,
        [t.active],
      );
      expect(row).toEqual({
        payload: { isActive: false, reason: 'Falta de pagamento' },
        actorEmail: ACTOR,
      });
    });

    it('reactivate suspended → active', async () => {
      expect(
        (await post(`/tenants/${t.suspended}/reactivate`).expect(200)).body
          .status,
      ).toBe('active');
    });
  });

  describe('extensions', () => {
    it('modules: list, set, unknown module 400', async () => {
      const list = (await get(`/tenants/${t.pending}/modules`).expect(200))
        .body;
      expect(
        list.find((m: { module: string }) => m.module === 'servicos'),
      ).toMatchObject({ override: null });
      await put(`/tenants/${t.pending}/modules/servicos`, {
        enabled: true,
      }).expect(200);
      const after = (await get(`/tenants/${t.pending}/modules`).expect(200))
        .body;
      expect(
        after.find((m: { module: string }) => m.module === 'servicos').override,
      ).toBe(true);
      // dependency rules come from EntitlementsService unchanged (nfce needs pdv)
      await put(`/tenants/${t.pending}/modules/pdv`, { enabled: false }).expect(
        409,
      );
      await put(`/tenants/${t.pending}/modules/nope`, { enabled: true }).expect(
        400,
      );
    });

    it('subscription: get + put (same shape as /backoffice)', async () => {
      const sub = (await get(`/tenants/${t.pending}/subscription`).expect(200))
        .body;
      expect(sub.plan.slug).toBe('essencial');
      const [plan] = await ds.query(
        `SELECT id FROM plans WHERE slug = 'completo'`,
      );
      const res = await put(`/tenants/${t.pending}/subscription`, {
        planId: plan.id,
        status: 'ativo',
      }).expect(200);
      expect(res.body).toMatchObject({
        plan: { slug: 'completo' },
        warnings: [],
      });
    });

    it('plans list', async () => {
      const plans = (await get('/plans').expect(200)).body;
      expect(plans.map((p: { slug: string }) => p.slug)).toEqual(
        expect.arrayContaining(['essencial', 'completo']),
      );
    });

    it('integration keys are always masked', async () => {
      await app
        .get(IntegrationKeysService)
        .create(t.pending, SOFTV_ADMIN_ACTOR_ID, 'ERP');
      const [key] = (
        await get(`/tenants/${t.pending}/integration-keys`).expect(200)
      ).body;
      expect(key).toMatchObject({ name: 'ERP', prefix: expect.any(String) });
      expect(Object.keys(key)).not.toEqual(expect.arrayContaining(['key']));
      expect(
        Object.keys(key).filter((k) => /key(Hash|Encrypted)?$/i.test(k)),
      ).toEqual([]);
    });

    it('users: list, create (audited with actor), audit trail shows the admin e-mail', async () => {
      await post(`/tenants/${t.suspended}/users`, {
        email: `caixa-${suffix}@ia.test`,
        name: 'Caixa',
        password: 'Senha-forte-123',
        role: 'cashier',
        ignoreLimit: true,
      }).expect(201);
      const users = (await get(`/tenants/${t.suspended}/users`).expect(200))
        .body;
      expect(users).toHaveLength(2);
      const audit = (await get(`/tenants/${t.suspended}/audit`).expect(200))
        .body;
      expect(audit.items[0]).toMatchObject({
        action: 'user.create',
        actorEmail: ACTOR,
        actorName: ACTOR,
      });
    });

    it('nfse readiness and fiscal lists answer for a tenant without setup', async () => {
      expect(
        (await get(`/tenants/${t.pending}/nfse-readiness`).expect(200)).body
          .ready,
      ).toBe(false);
      expect(
        (await get(`/tenants/${t.pending}/fiscal/documents`).expect(200)).body,
      ).toEqual([]);
      expect(
        (await get(`/tenants/${t.pending}/fiscal/queue/pending`).expect(200))
          .body,
      ).toEqual([]);
    });
  });

  describe('fiscal v1.2 (xml, danfe, stuck emissions)', () => {
    const doc = async (state: string, number: number, xml: string | null) => {
      const [row] = await ds.query(
        `INSERT INTO fiscal_documents ("tenantId","establishmentId","documentModel",environment,series,number,state,"schemaVersion","createdByUserId","authorizedXml")
         SELECT $1, e.id, 'NFCE_65', 'HOMOLOGATION', 1, $2, $3, '1', u.id, $4
         FROM establishments e JOIN users u ON u."tenantId" = e."tenantId" WHERE e."tenantId" = $1 LIMIT 1
         RETURNING id`,
        [t.active, number, state, xml],
      );
      return row.id as string;
    };
    const XML = '<nfeProc versao="4.00"><NFe>e2e</NFe></nfeProc>';

    it('xml: attachment with application/xml; 404 for other tenant, unknown and malformed ids', async () => {
      const id = await doc('AUTHORIZED', 7001, XML);
      const res = await get(`/tenants/${t.active}/fiscal/documents/${id}/xml`)
        .buffer(true)
        .parse((r, cb) => {
          let data = '';
          r.on('data', (c: Buffer) => (data += c.toString()));
          r.on('end', () => cb(null, data));
        })
        .expect(200);
      expect(res.headers['content-type']).toMatch(/^application\/xml/);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="nfe-7001.xml"',
      );
      expect(res.body).toBe(XML);
      for (const path of [
        `/tenants/${t.pending}/fiscal/documents/${id}/xml`,
        `/tenants/${t.active}/fiscal/documents/00000000-0000-4000-8000-000000000000/xml`,
        `/tenants/${t.active}/fiscal/documents/nope/xml`,
      ]) {
        const nf = await get(path).expect(404);
        expect(nf.body.error.code).toMatch(/NOT_FOUND/);
      }
    });

    it('danfe: html of the same document; 404 for another tenant', async () => {
      const id = await doc('AUTHORIZED', 7002, XML);
      const res = await get(
        `/tenants/${t.active}/fiscal/documents/${id}/danfe`,
      ).expect(200);
      expect(res.headers['content-type']).toMatch(/^text\/html/);
      expect(res.text).toContain('7002');
      await get(`/tenants/${t.pending}/fiscal/documents/${id}/danfe`).expect(
        404,
      );
    });

    it('stuck emissions: dry run counts, real run recovers and is audited with the admin e-mail', async () => {
      const id = await doc('TRANSMITTING', 7003, null);
      const path = `/tenants/${t.active}/fiscal/recovery/stuck-emissions`;
      const dry = (await post(path, { dryRun: true }).expect(201)).body;
      expect(dry).toMatchObject({
        dryRun: true,
        documentsFound: 1,
        documentsRecovered: 0,
        documentIds: [id],
      });
      await post(path, { limit: 0 }).expect(400);
      const run = (await post(path).expect(201)).body;
      expect(run).toMatchObject({
        dryRun: false,
        documentsFound: 1,
        documentsRecovered: 1,
      });
      const [{ state }] = await ds.query(
        `SELECT state FROM fiscal_documents WHERE id = $1`,
        [id],
      );
      expect(state).toBe('TECHNICAL_FAILURE');
      const [hist] = await ds.query(
        `SELECT "createdByUserId" FROM fiscal_state_history WHERE "fiscalDocumentId" = $1`,
        [id],
      );
      expect(hist.createdByUserId).toBeNull();
      const [audit] = await ds.query(
        `SELECT "actorEmail", payload FROM backoffice_audit_log WHERE "tenantId" = $1 AND action = 'fiscal.recover_stuck_emissions'`,
        [t.active],
      );
      expect(audit).toMatchObject({
        actorEmail: ACTOR,
        payload: { documentsRecovered: 1 },
      });
    });
  });

  it('hides internal tenants (SUPERADMIN user): out of list and stats, 404 on detail and mutations', async () => {
    const before = (await get('/stats').expect(200)).body;
    const id = await mkTenant('internal', true, 'essencial', 'trial', null);
    await ds.query(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'Root','superadmin',true,'x')`,
      [id, `root-${suffix}@ia.test`],
    );
    expect((await get('/stats').expect(200)).body).toEqual(before);
    expect(
      (await get(`/tenants?q=ia-internal-${suffix}`).expect(200)).body,
    ).toEqual({
      items: [],
      total: 0,
    });
    for (const res of [
      await get(`/tenants/${id}`).expect(404),
      await post(`/tenants/${id}/suspend`, { reason: 'x' }).expect(404),
      await get(`/tenants/${id}/users`).expect(404),
    ]) {
      expect(res.body.error.code).toBe('TENANT_NOT_FOUND');
    }
    const [{ isActive }] = await ds.query(
      `SELECT "isActive" FROM tenants WHERE id = $1`,
      [id],
    );
    expect(isActive).toBe(true);
  });
});
