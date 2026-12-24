import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { enableInternalAdmin, IA, iaAuth } from './internal-admin-auth';
import { CreateEntitlementsAndAudit1768200000000 } from '../src/migrations/1768200000000-CreateEntitlementsAndAudit';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
describe('Entitlements E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: { tenantA?: string; tenantB?: string } = {};
  const tokens: { admin?: string } = {};
  const http = () => request(app.getHttpServer());
  const bearer = (t?: string) => ({ Authorization: `Bearer ${t}` });

  async function mkTenant(slug: string) {
    const [row] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$2,true) RETURNING id`,
      [slug, slug],
    );
    return row.id as string;
  }
  async function mkUser(tenantId: string, email: string, role: string) {
    const hash = await bcrypt.hash('Passw0rd!', 4);
    await ds.query(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'T',$3,true,$4)`,
      [tenantId, email, role, hash],
    );
  }
  async function login(email: string, tenantSlug: string) {
    const res = await http()
      .post('/auth/login')
      .send({ email, password: 'Passw0rd!', tenantSlug })
      .expect(201);
    return res.body.access_token as string;
  }

  beforeAll(async () => {
    enableInternalAdmin();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    ds = app.get(DataSource);

    ids.tenantA = await mkTenant(`ent-a-${suffix}`);
    ids.tenantB = await mkTenant(`ent-b-${suffix}`);
    await mkUser(ids.tenantA, `admin-${suffix}@a.test`, 'admin');
    tokens.admin = await login(`admin-${suffix}@a.test`, `ent-a-${suffix}`);
  });

  afterAll(async () => {
    await ds.query(
      `DELETE FROM backoffice_audit_log WHERE "tenantId" = ANY($1)`,
      [[ids.tenantA, ids.tenantB]],
    );
    await ds.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [
      [ids.tenantA, ids.tenantB],
    ]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [
      [ids.tenantA, ids.tenantB],
    ]);
    await app.close();
  });

  it('AC1: gated endpoint returns 403 MODULE_DISABLED when the module is off, 200 when on', async () => {
    // tenant A has no tenant_modules rows -> everything off
    const denied = await http()
      .get('/products')
      .set(bearer(tokens.admin))
      .expect(403);
    expect(denied.body).toMatchObject({
      code: 'MODULE_DISABLED',
      module: 'estoque',
    });

    await http()
      .put(`${IA}/tenants/${ids.tenantA}/modules/estoque`)
      .set(iaAuth)
      .send({ enabled: true })
      .expect(200);
    await http().get('/products').set(bearer(tokens.admin)).expect(200);
  });

  it('GET /me/modules lists every module for any tenant user', async () => {
    const res = await http()
      .get('/me/modules')
      .set(bearer(tokens.admin))
      .expect(200);
    expect(res.body).toHaveLength(10);
    expect(res.body).toContainEqual(
      expect.objectContaining({ module: 'estoque', enabled: true }),
    );
    expect(res.body).toContainEqual(
      expect.objectContaining({ module: 'nfse', enabled: false }),
    );
  });

  it('the old /backoffice routes are gone (404); the internal admin API refuses a user JWT', async () => {
    const t = ids.tenantA;
    await http().get('/backoffice/tenants').set(bearer(tokens.admin)).expect(404);
    await http()
      .put(`/backoffice/tenants/${t}/modules/pdv`)
      .set(bearer(tokens.admin))
      .send({ enabled: true })
      .expect(404);
    await http().get('/backoffice/plans').set(bearer(tokens.admin)).expect(404);
    await http()
      .get(`/backoffice/fiscal/tenants/${t}/documents`)
      .set(bearer(tokens.admin))
      .expect(404);
    await http()
      .post(`/backoffice/fiscal/tenants/${t}/recovery/stuck-emissions`)
      .set(bearer(tokens.admin))
      .send({})
      .expect(404);
    await http()
      .get(`/backoffice/fiscal/tenants/${t}/establishments`)
      .set(bearer(tokens.admin))
      .expect(404);
    await http()
      .put(`${IA}/tenants/${t}/modules/pdv`)
      .set(bearer(tokens.admin))
      .send({ enabled: true })
      .expect(401);
  });

  it('enforces dependencies in both directions and writes audit rows', async () => {
    const put = (m: string, enabled: boolean) =>
      http()
        .put(`${IA}/tenants/${ids.tenantA}/modules/${m}`)
        .set(iaAuth)
        .send({ enabled });

    await put('nfse', true).expect(400); // needs servicos
    await put('servicos', true).expect(200);
    await put('nfse', true).expect(200);
    await put('servicos', false).expect(409); // nfse depends on it
    await put('nfse', false).expect(200);
    await put('bogus', true).expect(400);

    const audit = await http()
      .get(`${IA}/tenants/${ids.tenantA}/audit?pageSize=50`)
      .set(iaAuth)
      .expect(200);
    const sets = audit.body.items.filter(
      (i: { action: string }) => i.action === 'module.set',
    );
    // estoque on, servicos on, nfse on, nfse off (rejected toggles are not logged)
    expect(sets).toHaveLength(4);
    expect(sets[0].payload).toMatchObject({ module: 'nfse', enabled: false });
    expect(audit.body).toMatchObject({ page: 1, pageSize: 50 });
  });

  it('modules list carries requires/dependents; nfse-readiness explains a missing establishment', async () => {
    const mods = await http()
      .get(`${IA}/tenants/${ids.tenantB}/modules`)
      .set(iaAuth)
      .expect(200);
    const by = (k: string) =>
      mods.body.find((m: { module: string }) => m.module === k);
    expect(by('nfse')).toMatchObject({
      requires: ['servicos'],
      dependents: [],
    });
    expect(by('servicos').dependents).toEqual(
      expect.arrayContaining(['nfse', 'recorrencia']),
    );
    const r = await http()
      .get(`${IA}/tenants/${ids.tenantB}/nfse-readiness`)
      .set(iaAuth)
      .expect(200);
    // Same shape as a real readiness: the backoffice card reads municipality.status.
    expect(r.body).toMatchObject({
      ready: false,
      municipality: { status: 'nao_verificado' },
      checks: [{ key: 'establishment', ok: false }],
    });
    // A tenant user's JWT is not the internal token.
    await http()
      .get(`${IA}/tenants/${ids.tenantB}/nfse-readiness`)
      .set(bearer(tokens.admin))
      .expect(401);
  });

  it('admin mutations are audited with the admin e-mail and tenant list is searchable', async () => {
    await http()
      .post(`${IA}/tenants/${ids.tenantB}/suspend`)
      .set(iaAuth)
      .send({ reason: 'teste' })
      .expect(200);
    const audit = await http()
      .get(`${IA}/tenants/${ids.tenantB}/audit`)
      .set(iaAuth)
      .expect(200);
    expect(audit.body.items[0]).toMatchObject({
      action: 'tenant.status',
      payload: { isActive: false, reason: 'teste' },
      actorName: iaAuth['X-Admin-Actor'],
    });

    const list = await http()
      .get(`${IA}/tenants?q=ent-b-${suffix}&page=1&pageSize=5`)
      .set(iaAuth)
      .expect(200);
    expect(list.body).toMatchObject({ total: 1 });
    expect(list.body.items[0].id).toBe(ids.tenantB);
  });

  it('new tenants start on Essencial/trial with no module rows (D12)', async () => {
    const reg = await http()
      .post('/auth/register')
      .send({
        company: {
          name: `ent-c-${suffix}`,
          email: `co-${suffix}@c.test`,
          phone: '31999999999',
        },
        user: {
          fullName: 'New',
          email: `new-${suffix}@c.test`,
          password: 'Passw0rd!',
        },
      });
    expect(reg.status).toBe(201);
    const tenantId = reg.body.tenant.id as string;
    const rows = await ds.query(
      `SELECT module FROM tenant_modules WHERE "tenantId"=$1`,
      [tenantId],
    );
    expect(rows).toEqual([]);
    const [sub] = await ds.query(
      `SELECT p.slug, s.status, s."trialEndsAt" FROM tenant_subscriptions s JOIN plans p ON p.id = s."planId" WHERE s."tenantId"=$1`,
      [tenantId],
    );
    expect(sub).toEqual({ slug: 'essencial', status: 'trial', trialEndsAt: null });
    await ds.query(`DELETE FROM tenant_subscriptions WHERE "tenantId"=$1`, [tenantId]);
    await ds.query(`DELETE FROM users WHERE "tenantId"=$1`, [tenantId]);
    await ds.query(`DELETE FROM tenants WHERE id=$1`, [tenantId]);
  });

  it('AC4: migration backfills pdv/caixa/estoque for existing tenants and nfce for NFCE_65 profiles', async () => {
    const withNfce = await mkTenant(`ent-n-${suffix}`);
    const without = await mkTenant(`ent-p-${suffix}`);
    const [est] = await ds.query(
      `INSERT INTO establishments ("tenantId","legalName",cnpj) VALUES ($1,'E','11111111000111') RETURNING id`,
      [withNfce],
    );
    await ds.query(
      `INSERT INTO establishment_fiscal_profiles ("tenantId","establishmentId","documentModel",environment) VALUES ($1,$2,'NFCE_65','HOMOLOGATION')`,
      [withNfce, est.id],
    );
    // Re-run the migration against the populated DB (down then up) in a transaction.
    const qr = ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      const migration = new CreateEntitlementsAndAudit1768200000000();
      await migration.down(qr);
      await migration.up(qr);
      const rows = await qr.query(
        `SELECT "tenantId", module FROM tenant_modules WHERE "tenantId" = ANY($1) ORDER BY module`,
        [[withNfce, without]],
      );
      const mods = (t: string) =>
        rows
          .filter((r: { tenantId: string }) => r.tenantId === t)
          .map((r: { module: string }) => r.module);
      expect(mods(withNfce)).toEqual(['caixa', 'estoque', 'nfce', 'pdv']);
      expect(mods(without)).toEqual(['caixa', 'estoque', 'pdv']);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
    await ds.query(
      `DELETE FROM establishment_fiscal_profiles WHERE "tenantId"=$1`,
      [withNfce],
    );
    await ds.query(`DELETE FROM establishments WHERE "tenantId"=$1`, [
      withNfce,
    ]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [
      [withNfce, without],
    ]);
  });
});
