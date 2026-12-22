import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { sign } from '../src/modules/integrations/signature';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
describe('Integrations inbound E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: { a?: string; b?: string; c?: string } = {};
  const tok: { a?: string; b?: string; c?: string; sa?: string } = {};
  const http = () => request(app.getHttpServer());
  const bearer = (t?: string) => ({ Authorization: `Bearer ${t}` });

  async function mkTenant(slug: string, modules: string[]) {
    const [row] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$2,true) RETURNING id`,
      [slug, slug],
    );
    for (const m of modules) {
      await ds.query(
        `INSERT INTO tenant_modules ("tenantId", module, enabled) VALUES ($1,$2,true)`,
        [row.id, m],
      );
    }
    return row.id as string;
  }
  async function mkAdmin(tenantId: string, slug: string, role = 'admin') {
    const email = `${role}-${slug}@t.test`;
    await ds.query(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'T',$3,true,$4)`,
      [tenantId, email, role, await bcrypt.hash('Passw0rd!', 4)],
    );
    const res = await http()
      .post('/auth/login')
      .send({ email, password: 'Passw0rd!', tenantSlug: slug })
      .expect(201);
    return res.body.access_token as string;
  }
  const newKey = async (token?: string) =>
    (
      await http()
        .post('/integrations/keys')
        .set(bearer(token))
        .send({ name: 'Agendador' })
        .expect(201)
    ).body as { id: string; key: string; prefix: string };

  function inbound(
    key: string,
    ref: string,
    opts: { ts?: number; badSig?: boolean } = {},
  ) {
    const body = JSON.stringify({
      externalRef: ref,
      client: { name: 'Maria', phone: '(31) 98888-7777' },
      items: [{ description: 'Corte', quantity: 1, unitPrice: 50 }],
      scheduledAt: '2030-01-01T10:00:00.000Z',
      professionalName: 'Ana',
    });
    const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
    return http()
      .post('/integrations/inbound/service-orders')
      .set({
        Authorization: `Bearer ${key}`,
        'X-Softv-Timestamp': ts,
        'X-Softv-Signature': opts.badSig ? 'f'.repeat(64) : sign(key, ts, body),
        'Content-Type': 'application/json',
      })
      .send(body);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    ds = app.get(DataSource);
    ids.a = await mkTenant(`int-a-${suffix}`, [
      'servicos',
      'integracao_agendador',
    ]);
    ids.b = await mkTenant(`int-b-${suffix}`, [
      'servicos',
      'integracao_agendador',
    ]);
    ids.c = await mkTenant(`int-c-${suffix}`, ['servicos']);
    tok.a = await mkAdmin(ids.a, `int-a-${suffix}`);
    tok.b = await mkAdmin(ids.b, `int-b-${suffix}`);
    tok.c = await mkAdmin(ids.c, `int-c-${suffix}`);
    // Superadmin lives in tenant A here only to call /backoffice.
    tok.sa = await mkAdmin(ids.a, `int-a-${suffix}`, 'superadmin');
  });

  afterAll(async () => {
    const t = [ids.a, ids.b, ids.c];
    await ds.query(
      `DELETE FROM backoffice_audit_log WHERE "tenantId" = ANY($1)`,
      [t],
    );
    await ds.query(`DELETE FROM service_orders WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM customers WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM tenant_sequences WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [t]);
    await app.close();
  });

  it('manages keys: plaintext only on create, list has no secrets, tenant without module gets 403', async () => {
    const created = await newKey(tok.a);
    expect(created.key).toMatch(/^sk_live_/);
    expect(created.prefix).toBe(created.key.slice(0, 12));
    const list = await http()
      .get('/integrations/keys')
      .set(bearer(tok.a))
      .expect(200);
    expect(JSON.stringify(list.body)).not.toContain(created.key);
    expect(list.body[0]).not.toHaveProperty('keyHash');
    expect(list.body[0]).not.toHaveProperty('keyEncrypted');
    const bo = await http()
      .get(`/backoffice/tenants/${ids.a}/integration-keys`)
      .set(bearer(tok.sa))
      .expect(200);
    expect(bo.body.length).toBeGreaterThan(0);
    const res = await http()
      .post('/integrations/keys')
      .set(bearer(tok.c))
      .send({ name: 'x' })
      .expect(403);
    expect(res.body.code).toBe('MODULE_DISABLED');
    const audit = await ds.query(
      `SELECT 1 FROM backoffice_audit_log WHERE "tenantId"=$1 AND action='integration_key.create'`,
      [ids.a],
    );
    expect(audit.length).toBeGreaterThan(0);
  });

  it('creates OS (201) then is idempotent (200 same id) with origin agendador', async () => {
    const { key } = await newKey(tok.a);
    const first = await inbound(key, `agendador:${suffix}-1`).expect(201);
    expect(first.body.number).toMatch(/^OS-\d{6}$/);
    const again = await inbound(key, `agendador:${suffix}-1`).expect(200);
    expect(again.body.id).toBe(first.body.id);
    const [row] = await ds.query(
      `SELECT origin, "tenantId" FROM service_orders WHERE id=$1`,
      [first.body.id],
    );
    expect(row).toEqual({ origin: 'agendador', tenantId: ids.a });
    const keys = await http()
      .get('/integrations/keys')
      .set(bearer(tok.a))
      .expect(200);
    expect(
      keys.body.some((k: { lastUsedAt: string | null }) => k.lastUsedAt),
    ).toBe(true);
  });

  it('rejects bad signature, old timestamp, unknown key, validation errors', async () => {
    const { key } = await newKey(tok.a);
    await inbound(key, `agendador:${suffix}-2`, { badSig: true }).expect(401);
    await inbound(key, `agendador:${suffix}-2`, {
      ts: Math.floor(Date.now() / 1000) - 400,
    }).expect(401);
    await inbound('sk_live_nope', `agendador:${suffix}-2`).expect(401);
    const body = JSON.stringify({ externalRef: 'bad', client: {}, items: [] });
    const ts = String(Math.floor(Date.now() / 1000));
    await http()
      .post('/integrations/inbound/service-orders')
      .set({
        Authorization: `Bearer ${key}`,
        'X-Softv-Timestamp': ts,
        'X-Softv-Signature': sign(key, ts, body),
        'Content-Type': 'application/json',
      })
      .send(body)
      .expect(400);
  });

  it('revoked key -> 401', async () => {
    const { key, id } = await newKey(tok.a);
    await inbound(key, `agendador:${suffix}-3`).expect(201);
    await http()
      .delete(`/integrations/keys/${id}`)
      .set(bearer(tok.a))
      .expect(204);
    await inbound(key, `agendador:${suffix}-4`).expect(401);
  });

  it('module disabled after key creation -> 403 MODULE_DISABLED', async () => {
    const { key } = await newKey(tok.b);
    await http()
      .put(`/backoffice/tenants/${ids.b}/modules/integracao_agendador`)
      .set(bearer(tok.sa))
      .send({ enabled: false })
      .expect(200);
    const res = await inbound(key, `agendador:${suffix}-5`).expect(403);
    expect(res.body.code).toBe('MODULE_DISABLED');
    await http()
      .put(`/backoffice/tenants/${ids.b}/modules/integracao_agendador`)
      .set(bearer(tok.sa))
      .send({ enabled: true })
      .expect(200);
  });

  it('key of tenant A never creates in tenant B', async () => {
    const { key } = await newKey(tok.a);
    const res = await inbound(key, `agendador:${suffix}-6`).expect(201);
    const [row] = await ds.query(
      `SELECT "tenantId" FROM service_orders WHERE id=$1`,
      [res.body.id],
    );
    expect(row.tenantId).toBe(ids.a);
    const inB = await ds.query(
      `SELECT 1 FROM service_orders WHERE "tenantId"=$1`,
      [ids.b],
    );
    expect(inB).toHaveLength(0);
  });

  it('inactive tenant -> 403 TENANT_INACTIVE', async () => {
    const { key } = await newKey(tok.a);
    await ds.query(`UPDATE tenants SET "isActive"=false WHERE id=$1`, [ids.a]);
    try {
      const res = await inbound(key, `agendador:${suffix}-7`).expect(403);
      expect(res.body.code).toBe('TENANT_INACTIVE');
    } finally {
      await ds.query(`UPDATE tenants SET "isActive"=true WHERE id=$1`, [ids.a]);
    }
  });
});
