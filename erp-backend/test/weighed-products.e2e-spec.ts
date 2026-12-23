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

  describe('scale labels and checkout (AC16-18, 20, 22-24, 28)', () => {
    /** Valid EAN-13 from the first 12 digits. */
    const label = (first12: string) => {
      const sum = [...first12].reduce(
        (t, c, i) => t + Number(c) * (i % 2 ? 3 : 1),
        0,
      );
      return first12 + ((10 - (sum % 10)) % 10);
    };
    const priceLabel = '2001200013966'; // code 12, R$ 13,96
    let queijo: string;
    const cfg = (body: object, token = tok.admin) =>
      http().put('/pos/scale-label-config').set(bearer(token)).send(body);
    const lookup = (code: string, token = tok.cashier) =>
      http().get(`/products/scale-label/${code}`).set(bearer(token));
    const checkout = (items: object[], total: number) =>
      http()
        .post('/pos/checkout')
        .set(bearer(tok.cashier))
        .send({ items, paymentMethod: 'pix', total });
    const saleRows = (saleId: string) =>
      ds.query(
        `SELECT quantity::text AS q, unit, subtotal::text AS s FROM sale_items WHERE "saleId"=$1`,
        [saleId],
      );

    beforeAll(async () => {
      queijo = (
        await ds.query(
          `SELECT id FROM products WHERE "tenantId"=$1 AND "scaleCode"=12`,
          [ids.a],
        )
      )[0].id;
      await http()
        .post('/cash/open')
        .set(bearer(tok.cashier))
        .send({ initialBalance: 0 })
        .expect(201);
    });

    it('config: cashier can read, only admin/manager can write', async () => {
      expect(
        (
          await http()
            .get('/pos/scale-label-config')
            .set(bearer(tok.cashier))
            .expect(200)
        ).body,
      ).toEqual({});
      await cfg({ codeLength: 4, valueType: 'price' }, tok.cashier).expect(403);
      await cfg({ codeLength: 7, valueType: 'price' }).expect(400);
      const on = await cfg({ codeLength: 4, valueType: 'price' }).expect(200);
      expect(on.body).toEqual({ codeLength: 4, valueType: 'price' });
      const got = await http()
        .get('/pos/scale-label-config')
        .set(bearer(tok.cashier))
        .expect(200);
      expect(got.body).toEqual({ codeLength: 4, valueType: 'price' });
    });

    it('PLU must fit the configured codeLength', async () => {
      const r = await mkProduct({
        name: 'Longo',
        sku: `LG-${suffix}`,
        price: 1,
        unit: 'KG',
        scaleCode: 10000,
      }).expect(400);
      expect(r.body.message).toBe(
        'Código de balança maior que o configurado na etiqueta (4 dígitos)',
      );
      await mkProduct({
        name: 'Longo',
        sku: `LG-${suffix}`,
        price: 1,
        unit: 'KG',
        scaleCode: 9999,
      }).expect(201);
    });

    it('lookup (AC17, 19, 20, 24)', async () => {
      const ok = await lookup(priceLabel).expect(200);
      expect(ok.body).toMatchObject({
        quantity: 0.35,
        subtotal: 13.96,
        valueType: 'price',
      });
      expect(ok.body.product.id).toBe(queijo);
      expect((await lookup('2001200013967').expect(400)).body.message).toBe(
        'Etiqueta inválida (dígito verificador)',
      );
      expect(
        (await lookup(label('200130001396')).expect(404)).body.message,
      ).toBe('Produto de balança 0013 não encontrado');
      expect(
        (await lookup(label('200120000000')).expect(400)).body.message,
      ).toBe('Etiqueta com peso/valor zero');
    });

    it('AC16: manual KG line is priced half-up and stock decrements exactly', async () => {
      const before = Number(await dbQty(queijo));
      const r = await checkout(
        [{ productId: queijo, quantity: 0.35, unitPrice: 39.9 }],
        13.97,
      ).expect(201);
      const [row] = await saleRows(r.body.saleId ?? r.body.id);
      expect(row).toEqual({ q: '0.350', unit: 'KG', s: '13.97' });
      expect(Number(await dbQty(queijo))).toBeCloseTo(before - 0.35, 6);
    });

    it('AC17/23: price label charges the printed price', async () => {
      const r = await checkout(
        [
          {
            productId: queijo,
            quantity: 0.35,
            unitPrice: 39.9,
            scaleLabel: priceLabel,
          },
        ],
        13.96,
      ).expect(201);
      expect((await saleRows(r.body.saleId ?? r.body.id))[0]).toEqual({
        q: '0.350',
        unit: 'KG',
        s: '13.96',
      });
    });

    it('AC22: price label after a price change derives 0.310 kg at R$ 45', async () => {
      await ds.query(`UPDATE products SET price=45 WHERE id=$1`, [queijo]);
      const before = Number(await dbQty(queijo));
      const r = await checkout(
        [
          {
            productId: queijo,
            quantity: 0.31,
            unitPrice: 45,
            scaleLabel: priceLabel,
          },
        ],
        13.96,
      ).expect(201);
      expect((await saleRows(r.body.saleId ?? r.body.id))[0]).toEqual({
        q: '0.310',
        unit: 'KG',
        s: '13.96',
      });
      expect(Number(await dbQty(queijo))).toBeCloseTo(before - 0.31, 6);
      await ds.query(`UPDATE products SET price=39.9 WHERE id=$1`, [queijo]);
    });

    it('AC18: weight label uses the system price', async () => {
      await cfg({ codeLength: 4, valueType: 'weight' }).expect(200);
      const w = label('200120000350');
      expect((await lookup(w).expect(200)).body).toMatchObject({
        quantity: 0.35,
        subtotal: 13.97,
      });
      const r = await checkout(
        [{ productId: queijo, quantity: 0.35, unitPrice: 39.9, scaleLabel: w }],
        13.97,
      ).expect(201);
      expect((await saleRows(r.body.saleId ?? r.body.id))[0].s).toBe('13.97');
      await cfg({ codeLength: 4, valueType: 'price' }).expect(200);
    });

    it('AC23: tampered labels are 400 and change nothing', async () => {
      const before = await dbQty(queijo);
      const other = (
        await mkProduct({
          name: 'Linguica',
          sku: `LG-${suffix}`,
          price: 10,
          unit: 'KG',
          quantity: 5,
          scaleCode: 13,
        })
      ).body.id;
      // label for another product
      await checkout(
        [
          {
            productId: other,
            quantity: 0.35,
            unitPrice: 10,
            scaleLabel: priceLabel,
          },
        ],
        3.5,
      ).expect(400);
      // client quantity does not match the label
      await checkout(
        [
          {
            productId: queijo,
            quantity: 1,
            unitPrice: 39.9,
            scaleLabel: priceLabel,
          },
        ],
        13.96,
      ).expect(400);
      // bad check digit
      await checkout(
        [
          {
            productId: queijo,
            quantity: 0.35,
            unitPrice: 39.9,
            scaleLabel: '2001200013967',
          },
        ],
        13.96,
      ).expect(400);
      expect(await dbQty(queijo)).toBe(before);
    });

    it('label with the config disabled is 400 (AC21 server side)', async () => {
      expect((await cfg({ disabled: true }).expect(200)).body).toEqual({});
      expect((await lookup(priceLabel).expect(400)).body.message).toBe(
        'Leitura de etiqueta de balança desativada',
      );
      await checkout(
        [
          {
            productId: queijo,
            quantity: 0.35,
            unitPrice: 39.9,
            scaleLabel: priceLabel,
          },
        ],
        13.96,
      ).expect(400);
    });

    it('checkout rejects fractional UN and over-stock KG', async () => {
      const un = (
        await mkProduct({
          name: 'Agua',
          sku: `AG-${suffix}`,
          price: 2,
          quantity: 10,
        })
      ).body.id;
      await checkout(
        [{ productId: un, quantity: 1.5, unitPrice: 2 }],
        3,
      ).expect(400);
      // Amendment: weighed products never block on stock (may go negative); UN does.
      const kg = (
        await mkProduct({
          name: 'Negativo',
          sku: `NG-${suffix}`,
          price: 10,
          unit: 'KG',
          quantity: 0.2,
        })
      ).body.id;
      await checkout(
        [{ productId: kg, quantity: 0.35, unitPrice: 10 }],
        3.5,
      ).expect(201);
      expect(await dbQty(kg)).toBe('-0.150');
      const r = await checkout(
        [{ productId: un, quantity: 11, unitPrice: 2 }],
        22,
      ).expect(400);
      expect(r.body.message).toMatch(/Estoque insuficiente para "Agua"/);
    });

    it('AC28: stats count UN quantity plus 1 per non-UN line', async () => {
      const un = (
        await ds.query(
          `SELECT id FROM products WHERE "tenantId"=$1 AND sku=$2`,
          [ids.a, `AG-${suffix}`],
        )
      )[0].id;
      await checkout([{ productId: un, quantity: 2, unitPrice: 2 }], 4).expect(
        201,
      );
      const kgLines = Number(
        (
          await ds.query(
            `SELECT count(*)::int AS n FROM sale_items WHERE "tenantId"=$1 AND unit='KG'`,
            [ids.a],
          )
        )[0].n,
      );
      const stats = await http()
        .get('/pos/stats')
        .set(bearer(tok.admin))
        .expect(200);
      expect(stats.body.totalItems).toBe(2 + kgLines);
    });
  });
});
