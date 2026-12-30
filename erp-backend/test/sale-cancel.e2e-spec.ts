import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';

jest.setTimeout(30_000);

/** POST /sales/:id/cancel (Fidelidade Q1): minimal cancellation. Needs a DB migrated to head. */
describe('Sale cancellation E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  let tenantId: string;
  const run = randomBytes(4).toString('hex');
  const slug = `e2e-cancel-${run}`;
  const tok: Record<string, string> = {};
  const users: Record<string, string> = {};
  let productId: string;
  const http = () => request(app.getHttpServer());
  const as = (role: string) => ({ Authorization: `Bearer ${tok[role]}` });

  async function login(role: string) {
    const email = `${role}-${slug}@t.test`;
    const [u] = await ds.query(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,$3,$4,true,$5) RETURNING id`,
      [tenantId, email, role, role, await bcrypt.hash('Passw0rd!', 4)],
    );
    users[role] = u.id;
    tok[role] = (
      await http()
        .post('/auth/login')
        .send({ email, password: 'Passw0rd!', tenantSlug: slug })
        .expect(201)
    ).body.access_token;
  }
  const sell = async (qty = 2) =>
    (
      await http()
        .post('/pos/checkout')
        .set(as('admin'))
        .send({
          items: [{ productId, quantity: qty, unitPrice: 10 }],
          paymentMethod: 'cash',
          total: 10 * qty,
        })
        .expect(201)
    ).body.saleId as string;
  const stock = async () =>
    Number(
      (
        await ds.query(`SELECT quantity FROM products WHERE id = $1`, [
          productId,
        ])
      )[0].quantity,
    );
  const cancel = (saleId: string, role = 'admin') =>
    http()
      .post(`/sales/${saleId}/cancel`)
      .set(as(role))
      .send({ reason: 'cliente desistiu' });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    ds = moduleRef.get(DataSource);
    [{ id: tenantId }] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$1,true) RETURNING id`,
      [slug],
    );
    for (const m of ['pdv', 'caixa', 'estoque'])
      await ds.query(
        `INSERT INTO tenant_modules ("tenantId", module, enabled) VALUES ($1,$2,true)`,
        [tenantId, m],
      );
    await login('admin');
    await login('manager');
    await login('cashier');
    await http()
      .post('/cash/open')
      .set(as('admin'))
      .send({ initialBalance: 100 })
      .expect(201);
    productId = (
      await http()
        .post('/products')
        .set(as('admin'))
        .send({ name: 'Pão', sku: `P-${run}`, price: 10, cost: 5 })
        .expect(201)
    ).body.id;
    await http()
      .post('/stock/in')
      .set(as('admin'))
      .send({ productId, quantity: 10, origin: 'Fornecedor' })
      .expect(201);
  });

  afterAll(async () => {
    for (const t of [
      'fiscal_documents',
      'establishments',
      'financial_entries',
      'sale_items',
      'sales',
      'stock_movements',
      'cash_registers',
      'products',
      'users',
    ]) {
      await ds.query(`DELETE FROM ${t} WHERE "tenantId" = $1`, [tenantId]);
    }
    await ds.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    await app.close();
  });

  it('cashier cannot cancel (403)', async () => {
    const saleId = await sell();
    await cancel(saleId, 'cashier').expect(403);
  });

  it('409 while the sale has an authorized or in-flight NFC-e; allowed once it is CANCELED', async () => {
    const saleId = await sell();
    const [e] = await ds.query(
      `INSERT INTO establishments ("tenantId","legalName",cnpj) VALUES ($1,'Loja',$2) RETURNING id`,
      [tenantId, `13${Date.now().toString().slice(-12)}`],
    );
    const [doc] = await ds.query(
      `INSERT INTO fiscal_documents ("tenantId","establishmentId","saleId","documentModel",environment,series,number,state,"schemaVersion","createdByUserId")
       VALUES ($1,$2,$3,'NFCE_65','HOMOLOGATION',1,9001,'AUTHORIZED','1',$4) RETURNING id`,
      [tenantId, e.id, saleId, users.admin],
    );
    for (const state of ['AUTHORIZED', 'QUEUED', 'CANCEL_REQUESTED']) {
      await ds.query(`UPDATE fiscal_documents SET state = $2 WHERE id = $1`, [
        doc.id,
        state,
      ]);
      const r = await cancel(saleId).expect(409);
      expect(r.body.code).toBe('FISCAL_DOCUMENT_ACTIVE');
    }
    await ds.query(
      `UPDATE fiscal_documents SET state = 'CANCELED' WHERE id = $1`,
      [doc.id],
    );
    await cancel(saleId, 'manager').expect(200);
  });

  it('returns the stock, books the reversal OUT in the same register, records who cancelled', async () => {
    const before = await stock();
    const saleId = await sell(3);
    expect(await stock()).toBe(before - 3);
    const r = await cancel(saleId).expect(200);
    expect(r.body).toMatchObject({
      status: 'cancelled',
      cancelledBy: users.admin,
      cancelReason: 'cliente desistiu',
    });
    expect(r.body.cancelledAt).toBeTruthy();
    expect(await stock()).toBe(before);
    const mv = await ds.query(
      `SELECT type, quantity::float AS quantity, origin FROM stock_movements WHERE "tenantId" = $1 AND origin = 'pos-cancel' ORDER BY "createdAt" DESC LIMIT 1`,
      [tenantId],
    );
    expect(mv).toEqual([{ type: 'in', quantity: 3, origin: 'pos-cancel' }]);
    const entries = await ds.query(
      `SELECT type, value::float AS value, "cashRegisterId" FROM financial_entries WHERE "saleId" = $1 ORDER BY "createdAt"`,
      [saleId],
    );
    expect(entries.map((x: { type: string }) => x.type)).toEqual(['in', 'out']);
    expect(entries[1].value).toBe(30);
    expect(entries[1].cashRegisterId).toBe(entries[0].cashRegisterId);
    const cur = await http().get('/cash/current').set(as('admin')).expect(200);
    // three sales so far (20, 20, 30), two cancelled: only the first counts
    expect(cur.body.summary.salesByMethod.cash).toBe(20);
    await cancel(saleId).expect(409); // already cancelled
  });

  it('409 once the sale register is closed', async () => {
    const saleId = await sell();
    await http()
      .post('/cash/close')
      .set(as('admin'))
      .send({ finalBalance: 0 })
      .expect(201);
    const r = await cancel(saleId).expect(409);
    expect(r.body.code).toBe('CASH_REGISTER_CLOSED');
  });
});
