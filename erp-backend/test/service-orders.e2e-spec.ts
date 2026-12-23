import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EntitlementsService } from '../src/modules/entitlements/entitlements.service';
import { ModuleKey } from '../src/modules/entitlements/module-keys';
import { ServiceOrdersService } from '../src/modules/service-orders/service-orders.service';
import { ServiceOrderOrigin } from '../src/modules/service-orders/entities/service-order.entity';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
describe('Service orders E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: {
    a?: string;
    b?: string;
    cust?: string;
    custB?: string;
    prod?: string;
    adminUserB?: string;
  } = {};
  const tok: { admin?: string; cashier?: string; adminB?: string } = {};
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
  async function mkUser(tenantId: string, email: string, role: string) {
    const hash = await bcrypt.hash('Passw0rd!', 4);
    await ds.query(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'T',$3,true,$4)`,
      [tenantId, email, role, hash],
    );
  }
  async function login(email: string, slug: string) {
    const res = await http()
      .post('/auth/login')
      .send({ email, password: 'Passw0rd!', tenantSlug: slug })
      .expect(201);
    return res.body.access_token as string;
  }
  const stock = async () =>
    Number(
      (await ds.query(`SELECT quantity FROM products WHERE id=$1`, [ids.prod]))[0]
        .quantity,
    );
  const orderBody = (qty = 2) => ({
    customerId: ids.cust,
    discount: 5,
    items: [
      {
        type: 'service',
        description: 'Mão de obra',
        quantity: 1,
        unitPrice: 100,
      },
      {
        type: 'part',
        productId: ids.prod,
        description: 'Peça',
        quantity: qty,
        unitPrice: 10.5,
      },
    ],
  });
  const create = (body: object = orderBody()) =>
    http().post('/service-orders').set(bearer(tok.admin)).send(body);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    ds = app.get(DataSource);

    ids.a = await mkTenant(`os-a-${suffix}`, ['servicos', 'caixa']);
    ids.b = await mkTenant(`os-b-${suffix}`, ['servicos']);
    await mkUser(ids.a, `admin-${suffix}@a.test`, 'admin');
    await mkUser(ids.a, `cash-${suffix}@a.test`, 'cashier');
    await mkUser(ids.b, `admin-${suffix}@b.test`, 'admin');
    ids.adminUserB = (
      await ds.query(`SELECT id FROM users WHERE email=$1`, [
        `admin-${suffix}@b.test`,
      ])
    )[0].id;
    tok.admin = await login(`admin-${suffix}@a.test`, `os-a-${suffix}`);
    tok.cashier = await login(`cash-${suffix}@a.test`, `os-a-${suffix}`);
    tok.adminB = await login(`admin-${suffix}@b.test`, `os-b-${suffix}`);
    ids.cust = (
      await ds.query(
        `INSERT INTO customers ("tenantId", name, phone, document) VALUES ($1,'Maria Teste','(31) 99999-0000','123.456.789-09') RETURNING id`,
        [ids.a],
      )
    )[0].id;
    ids.custB = (
      await ds.query(
        `INSERT INTO customers ("tenantId", name) VALUES ($1,'Outro') RETURNING id`,
        [ids.b],
      )
    )[0].id;
    ids.prod = (
      await ds.query(
        `INSERT INTO products ("tenantId", name, sku, price, quantity) VALUES ($1,'Filtro',$2,10.5,5) RETURNING id`,
        [ids.a, `SKU-${suffix}`],
      )
    )[0].id;
  });

  afterAll(async () => {
    const t = [ids.a, ids.b];
    await ds.query(
      `DELETE FROM backoffice_audit_log WHERE "tenantId" = ANY($1)`,
      [t],
    );
    await ds.query(`DELETE FROM financial_entries WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM cash_registers WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM service_orders WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM stock_movements WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM products WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM customers WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [t]);
    await app.close();
  });

  it('AC6/8: lifecycle with server-side totals, gapless numbers, stock decrement and restore', async () => {
    const res = await create().expect(201);
    expect(res.body).toMatchObject({
      number: 1,
      status: 'aberta',
      origin: 'manual',
      subtotal: 121,
      discount: 5,
      total: 116,
    });
    expect(res.body.items).toHaveLength(2);
    expect((await create().expect(201)).body.number).toBe(2);
    const id = res.body.id;

    await http()
      .post(`/service-orders/${id}/conclude`)
      .set(bearer(tok.admin))
      .expect(409); // aberta -> concluida invalid
    await http()
      .post(`/service-orders/${id}/start`)
      .set(bearer(tok.cashier))
      .expect(201);
    expect(await stock()).toBe(5);
    await http()
      .post(`/service-orders/${id}/conclude`)
      .set(bearer(tok.cashier))
      .expect(201);
    expect(await stock()).toBe(3);
    const [mv] = await ds.query(
      `SELECT type, origin, quantity FROM stock_movements WHERE "productId"=$1`,
      [ids.prod],
    );
    expect(mv).toMatchObject({ type: 'out', origin: 'os' });
    expect(Number(mv.quantity)).toBe(2);

    await http()
      .put(`/service-orders/${id}`)
      .set(bearer(tok.admin))
      .send({ notes: 'x' })
      .expect(409); // only aberta editable
    await http()
      .post(`/service-orders/${id}/cancel`)
      .set(bearer(tok.cashier))
      .expect(403);
    await http()
      .post(`/service-orders/${id}/cancel`)
      .set(bearer(tok.admin))
      .expect(201);
    expect(await stock()).toBe(5);
    const got = await http()
      .get(`/service-orders/${id}`)
      .set(bearer(tok.admin))
      .expect(200);
    expect(got.body.status).toBe('cancelada');
    expect(got.body.customer.name).toBe('Maria Teste');
  });

  it('update recomputes totals while aberta', async () => {
    const { body } = await create().expect(201);
    const up = await http()
      .put(`/service-orders/${body.id}`)
      .set(bearer(tok.admin))
      .send({
        discount: 0,
        items: [
          { type: 'service', description: 'S', quantity: 3, unitPrice: 20 },
        ],
      })
      .expect(200);
    expect(up.body).toMatchObject({ subtotal: 60, total: 60 });
    expect(up.body.items).toHaveLength(1);
    await create({ ...orderBody(), discount: 9999 }).expect(400);
  });

  it('AC8: insufficient stock on conclude is 409 listing the product, nothing changes', async () => {
    const { body } = await create(orderBody(50)).expect(201);
    await http()
      .post(`/service-orders/${body.id}/start`)
      .set(bearer(tok.admin))
      .expect(201);
    const r = await http()
      .post(`/service-orders/${body.id}/conclude`)
      .set(bearer(tok.admin))
      .expect(409);
    expect(r.body.message).toContain('Filtro');
    expect(await stock()).toBe(5);
    const g = await http()
      .get(`/service-orders/${body.id}`)
      .set(bearer(tok.admin))
      .expect(200);
    expect(g.body.status).toBe('em_andamento');
  });

  it('createdAt and concludedAt share one time frame (within 60s)', async () => {
    const { body } = await create({
      customerId: ids.cust,
      items: [
        { type: 'service', description: 'S', quantity: 1, unitPrice: 20 },
      ],
    }).expect(201);
    for (const a of ['start', 'conclude'])
      await http()
        .post(`/service-orders/${body.id}/${a}`)
        .set(bearer(tok.admin))
        .expect(201);
    const got = (
      await http()
        .get(`/service-orders/${body.id}`)
        .set(bearer(tok.admin))
        .expect(200)
    ).body;
    const skew = Math.abs(
      new Date(got.concludedAt).getTime() - new Date(got.createdAt).getTime(),
    );
    expect(skew).toBeLessThan(60_000);
  });

  it('AC9: billing records payment, creates FinancialEntry only with an open register, then is read-only', async () => {
    const mk = async () => {
      const { body } = await create().expect(201);
      await http()
        .post(`/service-orders/${body.id}/start`)
        .set(bearer(tok.admin))
        .expect(201);
      await http()
        .post(`/service-orders/${body.id}/conclude`)
        .set(bearer(tok.admin))
        .expect(201);
      return body;
    };
    const noReg = await mk();
    await http()
      .post(`/service-orders/${noReg.id}/bill`)
      .set(bearer(tok.admin))
      .send({ paymentMethod: 'pix' })
      .expect(201);
    expect(
      await ds.query(`SELECT 1 FROM financial_entries WHERE "tenantId"=$1`, [
        ids.a,
      ]),
    ).toHaveLength(0);

    await http()
      .post('/cash/open')
      .set(bearer(tok.admin))
      .send({ initialBalance: 0 })
      .expect(201);
    const o = await mk();
    const billed = await http()
      .post(`/service-orders/${o.id}/bill`)
      .set(bearer(tok.admin))
      .send({ paymentMethod: 'pix' })
      .expect(201);
    expect(billed.body).toMatchObject({
      status: 'faturada',
      paymentMethod: 'pix',
    });
    expect(billed.body.billedAt).toBeTruthy();
    const entries = await ds.query(
      `SELECT type, value, description, "paymentMethod" FROM financial_entries WHERE "tenantId"=$1`,
      [ids.a],
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: 'in',
      description: `OS-${String(o.number).padStart(6, '0')}`,
      paymentMethod: 'pix',
    });
    expect(Number(entries[0].value)).toBe(116);

    await http()
      .put(`/service-orders/${o.id}`)
      .set(bearer(tok.admin))
      .send({ notes: 'x' })
      .expect(409);
    await http()
      .post(`/service-orders/${o.id}/cancel`)
      .set(bearer(tok.admin))
      .expect(409);
    await http()
      .post(`/service-orders/${o.id}/bill`)
      .set(bearer(tok.admin))
      .send({ paymentMethod: 'pix' })
      .expect(409);
  });

  it('bill is atomic: a failing FinancialEntry insert leaves the OS concluida', async () => {
    const { body } = await create({
      customerId: ids.cust,
      items: [
        { type: 'service', description: 'S', quantity: 1, unitPrice: 20 },
      ],
    }).expect(201);
    for (const a of ['start', 'conclude'])
      await http()
        .post(`/service-orders/${body.id}/${a}`)
        .set(bearer(tok.admin))
        .expect(201);
    await ds.query(`CREATE OR REPLACE FUNCTION fe_fail_${suffix}() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'boom'; END; $$ LANGUAGE plpgsql`);
    await ds.query(
      `CREATE TRIGGER fe_fail_${suffix} BEFORE INSERT ON financial_entries FOR EACH ROW WHEN (NEW."tenantId" = '${ids.a}') EXECUTE FUNCTION fe_fail_${suffix}()`,
    );
    try {
      await http()
        .post(`/service-orders/${body.id}/bill`)
        .set(bearer(tok.admin))
        .send({ paymentMethod: 'pix' })
        .expect(500);
    } finally {
      await ds.query(`DROP TRIGGER fe_fail_${suffix} ON financial_entries`);
      await ds.query(`DROP FUNCTION fe_fail_${suffix}()`);
    }
    const [row] = await ds.query(
      `SELECT status, "billedAt" FROM service_orders WHERE id=$1`,
      [body.id],
    );
    expect(row.status).toBe('concluida');
    expect(row.billedAt).toBeNull();
  });
  it('list filters and paginates', async () => {
    const r = await http()
      .get(
        '/service-orders?status=faturada&origin=manual&search=maria&page=1&pageSize=1',
      )
      .set(bearer(tok.admin))
      .expect(200);
    expect(r.body).toMatchObject({ page: 1, pageSize: 1 });
    expect(r.body.total).toBeGreaterThanOrEqual(2);
    expect(r.body.items).toHaveLength(1);
    const byNum = await http()
      .get('/service-orders?search=OS-000001')
      .set(bearer(tok.admin))
      .expect(200);
    expect(byNum.body.items.map((i: { number: number }) => i.number)).toContain(
      1,
    );
  });

  it('AC10: cross-tenant access is 404, and foreign customer cannot be used', async () => {
    const { body } = await create().expect(201);
    await http()
      .get(`/service-orders/${body.id}`)
      .set(bearer(tok.adminB))
      .expect(404);
    await http()
      .post(`/service-orders/${body.id}/start`)
      .set(bearer(tok.adminB))
      .expect(404);
    await http()
      .put(`/service-orders/${body.id}`)
      .set(bearer(tok.adminB))
      .send({ notes: 'x' })
      .expect(404);
    await http()
      .post('/service-orders')
      .set(bearer(tok.admin))
      .send({ ...orderBody(), customerId: ids.custB })
      .expect(404);
    const list = await http()
      .get('/service-orders')
      .set(bearer(tok.adminB))
      .expect(200);
    expect(list.body.total).toBe(0);
  });

  it('module disabled returns 403 MODULE_DISABLED', async () => {
    await app
      .get(EntitlementsService)
      .set(ids.adminUserB!, ids.b!, ModuleKey.SERVICOS, false);
    const r = await http()
      .get('/service-orders')
      .set(bearer(tok.adminB))
      .expect(403);
    expect(r.body).toMatchObject({
      code: 'MODULE_DISABLED',
      module: 'servicos',
    });
  });

  it('createFromIntegration is idempotent and matches customers by document then phone', async () => {
    const svc = app.get(ServiceOrdersService);
    const input = {
      client: { name: 'Qualquer', document: '12345678909' },
      items: [{ description: 'Corte', quantity: 1, unitPrice: 50 }],
      professionalName: 'Ana',
    };
    const first = await svc.createFromIntegration(
      ids.a!,
      input,
      ServiceOrderOrigin.AGENDADOR,
      `ref-${suffix}`,
    );
    expect(first.created).toBe(true);
    expect(first.order.customerId).toBe(ids.cust); // matched by document (masked in DB)
    expect(first.order.origin).toBe('agendador');
    const again = await svc.createFromIntegration(
      ids.a!,
      input,
      ServiceOrderOrigin.AGENDADOR,
      `ref-${suffix}`,
    );
    expect(again).toMatchObject({ created: false });
    expect(again.order.id).toBe(first.order.id);

    const byPhone = await svc.createFromIntegration(
      ids.a!,
      { ...input, client: { name: 'X', phone: '31999990000' } },
      ServiceOrderOrigin.AGENDADOR,
      `ref2-${suffix}`,
    );
    expect(byPhone.order.customerId).toBe(ids.cust);
    const fresh = await svc.createFromIntegration(
      ids.a!,
      { ...input, client: { name: 'Novo Cliente', phone: '11 98888-7777' } },
      ServiceOrderOrigin.RECORRENCIA,
      `ref-${suffix}`,
    );
    expect(fresh.created).toBe(true); // same ref, different origin
    expect(fresh.order.customerId).not.toBe(ids.cust);
    const [{ count }] = await ds.query(
      `SELECT count(*)::int FROM service_orders WHERE "tenantId"=$1 AND "externalRef"=$2 AND origin='agendador'`,
      [ids.a, `ref-${suffix}`],
    );
    expect(count).toBe(1);
  });
});
