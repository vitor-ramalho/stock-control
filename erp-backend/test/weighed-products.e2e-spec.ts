import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
describe('Weighed products E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: { a?: string; b?: string; cust?: string } = {};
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
  const mkProduct = (body: object, token = tok.admin) =>
    http().post('/products').set(bearer(token)).send(body);
  const dbQty = async (productId: string) =>
    (
      await ds.query(`SELECT quantity::text AS q FROM products WHERE id=$1`, [
        productId,
      ])
    )[0].q as string;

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

    ids.a = await mkTenant(`wp-a-${suffix}`, [
      'servicos',
      'caixa',
      'estoque',
      'pdv',
    ]);
    ids.b = await mkTenant(`wp-b-${suffix}`, ['estoque']);
    await mkUser(ids.a, `admin-${suffix}@a.test`, 'admin');
    await mkUser(ids.a, `cash-${suffix}@a.test`, 'cashier');
    await mkUser(ids.b, `admin-${suffix}@b.test`, 'admin');
    tok.admin = await login(`admin-${suffix}@a.test`, `wp-a-${suffix}`);
    tok.cashier = await login(`cash-${suffix}@a.test`, `wp-a-${suffix}`);
    tok.adminB = await login(`admin-${suffix}@b.test`, `wp-b-${suffix}`);
    ids.cust = (
      await ds.query(
        `INSERT INTO customers ("tenantId", name, phone, document) VALUES ($1,'Maria Teste','(31) 99999-0000','123.456.789-09') RETURNING id`,
        [ids.a],
      )
    )[0].id;
  });

  afterAll(async () => {
    const t = [ids.a, ids.b];
    await ds.query(`DELETE FROM service_orders WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM stock_movements WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM products WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM customers WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM tenant_modules WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [t]);
    await app.close();
  });

  describe('product rules (AC2-7)', () => {
    it('AC2: stores a KG product with fractional stock as JSON numbers', async () => {
      const res = await mkProduct({
        name: 'Queijo',
        sku: `Q-${suffix}`,
        price: 39.9,
        quantity: 12.5,
        unit: 'KG',
        scaleCode: 12,
      }).expect(201);
      expect(res.body).toMatchObject({
        quantity: 12.5,
        unit: 'KG',
        scaleCode: 12,
      });
      expect(await dbQty(res.body.id)).toBe('12.500');
      const got = await http()
        .get(`/products/${res.body.id}`)
        .set(bearer(tok.admin))
        .expect(200);
      expect(got.body.quantity).toBe(12.5);
    });

    it('defaults to UN and AC3: rejects fractional UN', async () => {
      const ok = await mkProduct({
        name: 'Cola',
        sku: `C-${suffix}`,
        price: 5,
      }).expect(201);
      expect(ok.body.unit).toBe('UN');
      const bad = await mkProduct({
        name: 'Cola2',
        sku: `C2-${suffix}`,
        price: 5,
        quantity: 2.5,
      }).expect(400);
      expect(bad.body.message).toBe(
        'Quantidade deve ser inteira para produtos em UN',
      );
    });

    it('AC4: more than 3 decimals is 400', async () => {
      await mkProduct({
        name: 'X',
        sku: `X-${suffix}`,
        price: 1,
        unit: 'KG',
        quantity: 1.2345,
      }).expect(400);
    });

    it('AC5: switching to UN with fractional stock is rejected; UN -> KG allowed', async () => {
      const kg = await mkProduct({
        name: 'Frac',
        sku: `F-${suffix}`,
        price: 1,
        unit: 'KG',
        quantity: 1.5,
      }).expect(201);
      const r = await http()
        .patch(`/products/${kg.body.id}`)
        .set(bearer(tok.admin))
        .send({ unit: 'UN' })
        .expect(400);
      expect(r.body.message).toBe(
        'Zere ou ajuste o estoque para um valor inteiro antes de mudar para UN',
      );
      const un = await mkProduct({
        name: 'Inteiro',
        sku: `I-${suffix}`,
        price: 1,
        quantity: 3,
      }).expect(201);
      const up = await http()
        .patch(`/products/${un.body.id}`)
        .set(bearer(tok.admin))
        .send({ unit: 'KG' })
        .expect(200);
      expect(up.body).toMatchObject({ unit: 'KG', quantity: 3 });
    });

    it('AC6: duplicate scaleCode is 409 within a tenant, free in another', async () => {
      const r = await mkProduct({
        name: 'Presunto',
        sku: `P-${suffix}`,
        price: 1,
        unit: 'KG',
        scaleCode: 12,
      }).expect(409);
      expect(r.body.message).toBe('Código de balança já usado por Queijo');
      await mkProduct(
        {
          name: 'Presunto',
          sku: `P-${suffix}`,
          price: 1,
          unit: 'KG',
          scaleCode: 12,
        },
        tok.adminB,
      ).expect(201);
    });

    it('AC7: scaleCode on UN is 400', async () => {
      const r = await mkProduct({
        name: 'Un',
        sku: `U-${suffix}`,
        price: 1,
        scaleCode: 99,
      }).expect(400);
      expect(r.body.message).toBe('Código de balança exige unidade KG, L ou M');
    });
  });

  describe('stock (AC8-10)', () => {
    let pid: string;
    beforeAll(async () => {
      pid = (
        await mkProduct({
          name: 'Stk',
          sku: `S-${suffix}`,
          price: 10,
          unit: 'KG',
          quantity: 12.5,
        })
      ).body.id;
    });
    const out = (productId: string, quantity: number) =>
      http()
        .post('/stock/out')
        .set(bearer(tok.admin))
        .send({ productId, quantity });

    it('AC8: out 0.350 leaves exactly 12.150 and the movement stores 0.350', async () => {
      await out(pid, 0.35).expect(201);
      expect(await dbQty(pid)).toBe('12.150');
      const [mv] = await ds.query(
        `SELECT quantity::text AS q FROM stock_movements WHERE "productId"=$1`,
        [pid],
      );
      expect(mv.q).toBe('0.350');
    });

    it('stock in adds numerically (no string concatenation)', async () => {
      const r = await http()
        .post('/stock/in')
        .set(bearer(tok.admin))
        .send({ productId: pid, quantity: 0.35 })
        .expect(201);
      expect(r.body.quantity).toBe(0.35);
      expect(await dbQty(pid)).toBe('12.500');
    });

    it('AC9: insufficient stock is 400 with pt-BR message and nothing changes', async () => {
      const low = (
        await mkProduct({
          name: 'Low',
          sku: `L-${suffix}`,
          price: 10,
          unit: 'KG',
          quantity: 0.2,
        })
      ).body.id;
      const r = await out(low, 0.35).expect(400);
      expect(r.body.message).toBe(
        'Estoque insuficiente. Disponível: 0,200 kg, solicitado: 0,350 kg',
      );
      expect(await dbQty(low)).toBe('0.200');
    });

    it('AC10: zero, negative, empty and fractional-UN are 400', async () => {
      for (const q of [0, -1, undefined])
        await out(pid, q as number).expect(400);
      const un = (
        await mkProduct({
          name: 'UnS',
          sku: `UN-${suffix}`,
          price: 1,
          quantity: 5,
        })
      ).body.id;
      await out(un, 1.5).expect(400);
      await http()
        .post('/stock/in')
        .set(bearer(tok.admin))
        .send({ productId: un, quantity: 1.5 })
        .expect(400);
      await out(un, 2).expect(201);
      expect(await dbQty(un)).toBe('3.000');
    });
  });

  describe('service orders with decimal parts (AC11)', () => {
    it('2.5 m part: conclude subtracts and cancel restores exactly 2.500', async () => {
      const pid = (
        await mkProduct({
          name: 'Cabo',
          sku: `CB-${suffix}`,
          price: 4,
          unit: 'M',
          quantity: 10,
        })
      ).body.id;
      const order = await http()
        .post('/service-orders')
        .set(bearer(tok.admin))
        .send({
          customerId: ids.cust,
          items: [
            {
              type: 'part',
              productId: pid,
              description: 'Cabo',
              quantity: 2.5,
              unitPrice: 4,
            },
          ],
        })
        .expect(201);
      const id = order.body.id;
      await http()
        .post(`/service-orders/${id}/start`)
        .set(bearer(tok.admin))
        .expect(201);
      await http()
        .post(`/service-orders/${id}/conclude`)
        .set(bearer(tok.admin))
        .expect(201);
      expect(await dbQty(pid)).toBe('7.500');
      await http()
        .post(`/service-orders/${id}/cancel`)
        .set(bearer(tok.admin))
        .expect(201);
      expect(await dbQty(pid)).toBe('10.000');
    });

    it('fractional part of a UN product is 400', async () => {
      const pid = (
        await mkProduct({
          name: 'Parafuso',
          sku: `PF-${suffix}`,
          price: 1,
          quantity: 10,
        })
      ).body.id;
      await http()
        .post('/service-orders')
        .set(bearer(tok.admin))
        .send({
          customerId: ids.cust,
          items: [
            {
              type: 'part',
              productId: pid,
              description: 'Parafuso',
              quantity: 2.5,
              unitPrice: 1,
            },
          ],
        })
        .expect(400);
    });
  });
});
