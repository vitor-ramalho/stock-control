import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { FinanceService } from '../src/modules/finance/finance.service';
import { PaymentMethod } from '../src/modules/pos/entities/sale.entity';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
// A: all modules (financeiro via backoffice PUT) · B: financeiro · C: servicos only.
describe('Finance E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: { a?: string; b?: string; c?: string; d?: string } = {};
  const tok: {
    root?: string;
    admin?: string;
    manager?: string;
    cashier?: string;
    adminB?: string;
    adminC?: string;
    adminD?: string;
  } = {};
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
  const setModule = (tenantId: string, module: string, enabled: boolean) =>
    http()
      .put(`/backoffice/tenants/${tenantId}/modules/${module}`)
      .set(bearer(tok.root))
      .send({ enabled });
  const categoryCount = async (tenantId: string) =>
    Number(
      (
        await ds.query(
          `SELECT count(*) FROM financial_categories WHERE "tenantId" = $1`,
          [tenantId],
        )
      )[0].count,
    );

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
    ids.a = await mkTenant(`fin-a-${suffix}`, [
      'caixa',
      'pdv',
      'estoque',
      'servicos',
    ]);
    ids.b = await mkTenant(`fin-b-${suffix}`, ['caixa']);
    ids.c = await mkTenant(`fin-c-${suffix}`, ['servicos']);
    ids.d = await mkTenant(`fin-d-${suffix}`, ['caixa']);
    await mkUser(ids.a, `root-${suffix}@fa.test`, 'superadmin');
    await mkUser(ids.a, `admin-${suffix}@fa.test`, 'admin');
    await mkUser(ids.a, `mgr-${suffix}@fa.test`, 'manager');
    await mkUser(ids.a, `cash-${suffix}@fa.test`, 'cashier');
    await mkUser(ids.b, `admin-${suffix}@fb.test`, 'admin');
    await mkUser(ids.c, `admin-${suffix}@fc.test`, 'admin');
    await mkUser(ids.d, `admin-${suffix}@fd.test`, 'admin');
    tok.root = await login(`root-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.admin = await login(`admin-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.manager = await login(`mgr-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.cashier = await login(`cash-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.adminB = await login(`admin-${suffix}@fb.test`, `fin-b-${suffix}`);
    tok.adminC = await login(`admin-${suffix}@fc.test`, `fin-c-${suffix}`);
    tok.adminD = await login(`admin-${suffix}@fd.test`, `fin-d-${suffix}`);
  });

  afterAll(async () => {
    const t = [ids.a, ids.b, ids.c, ids.d];
    // entries reference titles (SET NULL) and registers; payments cascade with titles
    await ds.query(`DELETE FROM financial_entries WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(
      `DELETE FROM recurring_runs WHERE "contractId" IN (SELECT id FROM recurring_contracts WHERE "tenantId" = ANY($1))`,
      [t],
    );
    for (const table of [
      'recurring_contracts',
      'financial_title_payments',
      'financial_titles',
      'financial_categories',
      'sales',
      'service_orders',
      'tenant_sequences',
      'cash_registers',
      'customers',
      'backoffice_audit_log',
      'users',
    ]) {
      await ds.query(`DELETE FROM ${table} WHERE "tenantId" = ANY($1)`, [t]);
    }
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [t]);
    await app.close();
  });

  describe('B1 module key + category seed (AC2)', () => {
    it('enabling financeiro seeds the defaults exactly once, even after disable -> enable; toggle is audit-logged', async () => {
      expect(await categoryCount(ids.a!)).toBe(0);
      await setModule(ids.a!, 'financeiro', true).expect(200);
      expect(await categoryCount(ids.a!)).toBe(11);
      const system = await ds.query(
        `SELECT name FROM financial_categories WHERE "tenantId" = $1 AND "isSystem" ORDER BY name`,
        [ids.a],
      );
      expect(system.map((r: { name: string }) => r.name)).toEqual([
        'Juros e multas recebidos',
        'Serviços',
        'Vendas',
      ]);
      await setModule(ids.a!, 'financeiro', false).expect(200);
      await setModule(ids.a!, 'financeiro', true).expect(200);
      expect(await categoryCount(ids.a!)).toBe(11);
      const audit = await ds.query(
        `SELECT count(*) FROM backoffice_audit_log WHERE "tenantId" = $1 AND action = 'module.set' AND payload->>'module' = 'financeiro'`,
        [ids.a],
      );
      expect(Number(audit[0].count)).toBe(3);
    });

    it('a tenant that deleted a default never gets it back on re-enable', async () => {
      await setModule(ids.b!, 'financeiro', true).expect(200);
      await ds.query(
        `DELETE FROM financial_categories WHERE "tenantId" = $1 AND name = 'Impostos'`,
        [ids.b],
      );
      await setModule(ids.b!, 'financeiro', false).expect(200);
      await setModule(ids.b!, 'financeiro', true).expect(200);
      expect(await categoryCount(ids.b!)).toBe(10);
    });
  });

  // ---- shared helpers for B2+ ----
  const cat = async (tenantId: string, name: string) =>
    (
      await ds.query(
        `SELECT id FROM financial_categories WHERE "tenantId" = $1 AND name = $2`,
        [tenantId, name],
      )
    )[0].id as string;
  const mkCustomer = async (tenantId: string, name: string) =>
    (
      await ds.query(
        `INSERT INTO customers ("tenantId", name, "isActive") VALUES ($1,$2,true) RETURNING id`,
        [tenantId, name],
      )
    )[0].id as string;
  const post = (path: string, token: string | undefined, body: object = {}) =>
    http().post(path).set(bearer(token)).send(body);
  const titleBody = async (over: object = {}) => ({
    type: 'pagar',
    description: 'Aluguel',
    categoryId: await cat(ids.a!, 'Aluguel'),
    counterpartyName: 'Imobiliária X',
    dueDate: '2099-01-10',
    amount: 1500,
    ...over,
  });

  describe('B2 module gate and roles (AC1, AC3)', () => {
    it('403 MODULE_DISABLED without financeiro; CASHIER 403; ADMIN and MANAGER 200', async () => {
      const denied = await http()
        .get('/finance/categories')
        .set(bearer(tok.adminC))
        .expect(403);
      expect(denied.body).toMatchObject({
        code: 'MODULE_DISABLED',
        module: 'financeiro',
      });
      await http()
        .get('/finance/categories')
        .set(bearer(tok.cashier))
        .expect(403);
      await http()
        .get('/finance/categories')
        .set(bearer(tok.admin))
        .expect(200);
      await http()
        .get('/finance/categories')
        .set(bearer(tok.manager))
        .expect(200);
    });
  });

  describe('B2 categories (AC4, AC5)', () => {
    it('duplicate name per tenant+kind is 409 (case-insensitive); same name elsewhere is fine', async () => {
      const r = await post('/finance/categories', tok.admin, {
        name: 'Marketing',
        kind: 'despesa',
      }).expect(201);
      expect(r.body).toMatchObject({
        name: 'Marketing',
        isSystem: false,
        inUse: false,
      });
      const dup = await post('/finance/categories', tok.admin, {
        name: 'marketing',
        kind: 'despesa',
      }).expect(409);
      expect(dup.body.code).toBe('CATEGORY_DUPLICATE');
      // same name, other kind is allowed
      await post('/finance/categories', tok.admin, {
        name: 'Marketing',
        kind: 'receita',
      }).expect(201);
      // same name in another tenant
      await post('/finance/categories', tok.adminB, {
        name: 'Marketing',
        kind: 'despesa',
      }).expect(201);
    });

    it('delete: unused is removed, used is deactivated, system is 409; system cannot be renamed', async () => {
      const mk = async (name: string) =>
        (
          await post('/finance/categories', tok.admin, {
            name,
            kind: 'despesa',
          }).expect(201)
        ).body.id as string;
      const unused = await mk('Temporária');
      const del = await http()
        .delete(`/finance/categories/${unused}`)
        .set(bearer(tok.admin))
        .expect(200);
      expect(del.body).toEqual({ deleted: true });

      const used = await mk('Em uso');
      await post(
        '/finance/titles',
        tok.admin,
        await titleBody({ categoryId: used }),
      ).expect(201);
      const deact = await http()
        .delete(`/finance/categories/${used}`)
        .set(bearer(tok.admin))
        .expect(200);
      expect(deact.body).toEqual({ deactivated: true });
      const hidden = await http()
        .get('/finance/categories')
        .set(bearer(tok.admin));
      expect(
        hidden.body.find((c: { id: string }) => c.id === used),
      ).toBeUndefined();
      const all = await http()
        .get('/finance/categories?includeInactive=true')
        .set(bearer(tok.admin));
      expect(all.body.find((c: { id: string }) => c.id === used)).toMatchObject(
        {
          active: false,
          inUse: true,
        },
      );
      // inactive category cannot receive new titles
      const inactive = await post(
        '/finance/titles',
        tok.admin,
        await titleBody({ categoryId: used }),
      ).expect(400);
      expect(inactive.body.code).toBe('CATEGORY_INACTIVE');

      const sys = await cat(ids.a!, 'Serviços');
      const rm = await http()
        .delete(`/finance/categories/${sys}`)
        .set(bearer(tok.admin))
        .expect(409);
      expect(rm.body.code).toBe('CATEGORY_SYSTEM');
      const rn = await http()
        .patch(`/finance/categories/${sys}`)
        .set(bearer(tok.admin))
        .send({ name: 'Outro' })
        .expect(409);
      expect(rn.body.code).toBe('CATEGORY_SYSTEM');
    });
  });

  describe('B2 titles (AC6-8, AC10, AC13 cancel)', () => {
    it('AC6: creates an aberto pagar title with 2dp numbers, overdue false', async () => {
      const r = await post(
        '/finance/titles',
        tok.admin,
        await titleBody(),
      ).expect(201);
      expect(r.body).toHaveLength(1);
      expect(r.body[0]).toMatchObject({
        type: 'pagar',
        status: 'aberto',
        overdue: false,
        amount: 1500,
        paidAmount: 0,
        balance: 1500,
        categoryName: 'Aluguel',
        counterpartyName: 'Imobiliária X',
        dueDate: '2099-01-10',
        installmentNumber: null,
        origin: 'manual',
      });
    });

    it('AC7: 100,00 in 3x from 01-31 = 33,34/33,33/33,33; preview equals the created titles', async () => {
      const body = await titleBody({
        amount: 100,
        dueDate: '2099-01-31',
        schedule: { mode: 'parcelas', count: 3 },
      });
      const prev = await post(
        '/finance/titles/preview',
        tok.admin,
        body,
      ).expect(201);
      const created = await post('/finance/titles', tok.admin, body).expect(
        201,
      );
      expect(created.body.map((t: { amount: number }) => t.amount)).toEqual([
        33.34, 33.33, 33.33,
      ]);
      expect(created.body.map((t: { dueDate: string }) => t.dueDate)).toEqual([
        '2099-01-31',
        '2099-02-28',
        '2099-03-31',
      ]);
      expect(
        new Set(created.body.map((t: { groupId: string }) => t.groupId)).size,
      ).toBe(1);
      expect(
        created.body.map(
          (t: { installmentNumber: number; installmentCount: number }) =>
            `${t.installmentNumber}/${t.installmentCount}`,
        ),
      ).toEqual(['1/3', '2/3', '3/3']);
      expect(prev.body).toEqual(
        created.body.map((t: Record<string, unknown>) => ({
          dueDate: t.dueDate,
          amount: t.amount,
          installmentNumber: t.installmentNumber,
          installmentCount: t.installmentCount,
        })),
      );
    });

    it('AC8: repetir 12 creates 12 full titles', async () => {
      const r = await post(
        '/finance/titles',
        tok.admin,
        await titleBody({ schedule: { mode: 'repetir', count: 12 } }),
      ).expect(201);
      expect(r.body).toHaveLength(12);
      expect(r.body.every((t: { amount: number }) => t.amount === 1500)).toBe(
        true,
      );
    });

    it('AC10: invalid amount/count is 400; foreign customer is 404; kind mismatch is 400', async () => {
      for (const amount of [0, -5, 10.123]) {
        await post(
          '/finance/titles',
          tok.admin,
          await titleBody({ amount }),
        ).expect(400);
      }
      for (const count of [1, 61]) {
        await post(
          '/finance/titles',
          tok.admin,
          await titleBody({ schedule: { mode: 'repetir', count } }),
        ).expect(400);
      }
      const foreign = await mkCustomer(ids.b!, 'Cliente B');
      await post(
        '/finance/titles',
        tok.admin,
        await titleBody({
          type: 'receber',
          categoryId: await cat(ids.a!, 'Serviços'),
          customerId: foreign,
        }),
      ).expect(404);
      const mismatch = await post(
        '/finance/titles',
        tok.admin,
        await titleBody({ type: 'receber' }), // despesa category on a receber
      ).expect(400);
      expect(mismatch.body.code).toBe('CATEGORY_KIND_MISMATCH');
    });

    it('lists with filters, vencido and pagination; edit and cancel rules', async () => {
      const cust = await mkCustomer(ids.a!, 'Maria Cliente');
      const past = await post(
        '/finance/titles',
        tok.admin,
        await titleBody({
          type: 'receber',
          categoryId: await cat(ids.a!, 'Serviços'),
          customerId: cust,
          description: 'Fiado antigo',
          dueDate: '2020-01-15',
          amount: 80,
        }),
      ).expect(201);
      expect(past.body[0]).toMatchObject({
        overdue: true,
        customerName: 'Maria Cliente',
      });
      const id = past.body[0].id as string;

      const venc = await http()
        .get('/finance/titles?type=receber&status=vencido')
        .set(bearer(tok.admin))
        .expect(200);
      expect(venc.body.items.map((t: { id: string }) => t.id)).toContain(id);
      const byName = await http()
        .get('/finance/titles?type=receber&search=maria')
        .set(bearer(tok.admin))
        .expect(200);
      expect(byName.body.total).toBeGreaterThanOrEqual(1);
      const pagar = await http()
        .get('/finance/titles?type=pagar&pageSize=5&page=1')
        .set(bearer(tok.admin))
        .expect(200);
      expect(pagar.body.items.length).toBeLessThanOrEqual(5);
      expect(
        pagar.body.items.every((t: { type: string }) => t.type === 'pagar'),
      ).toBe(true);
      await http().get('/finance/titles').set(bearer(tok.admin)).expect(400); // type required

      const edited = await http()
        .patch(`/finance/titles/${id}`)
        .set(bearer(tok.admin))
        .send({ amount: 90, dueDate: '2099-02-01', description: 'Fiado' })
        .expect(200);
      expect(edited.body).toMatchObject({
        amount: 90,
        dueDate: '2099-02-01',
        overdue: false,
      });

      const detail = await http()
        .get(`/finance/titles/${id}`)
        .set(bearer(tok.admin))
        .expect(200);
      expect(detail.body.payments).toEqual([]);

      const cancelled = await post(
        `/finance/titles/${id}/cancel`,
        tok.admin,
      ).expect(201);
      expect(cancelled.body.status).toBe('cancelado');
      const again = await post(
        `/finance/titles/${id}/cancel`,
        tok.admin,
      ).expect(409);
      expect(again.body.code).toBe('TITLE_NOT_OPEN');
      await http()
        .patch(`/finance/titles/${id}`)
        .set(bearer(tok.admin))
        .send({ description: 'x' })
        .expect(409);
    });
  });

  describe('B2 tenant isolation (AC22)', () => {
    it('tenant B gets 404 on every write/read of tenant A resources', async () => {
      const [t] = (
        await post('/finance/titles', tok.admin, await titleBody()).expect(201)
      ).body;
      const catA = await cat(ids.a!, 'Aluguel');
      await http()
        .get(`/finance/titles/${t.id}`)
        .set(bearer(tok.adminB))
        .expect(404);
      await http()
        .patch(`/finance/titles/${t.id}`)
        .set(bearer(tok.adminB))
        .send({ description: 'hack' })
        .expect(404);
      await post(`/finance/titles/${t.id}/cancel`, tok.adminB).expect(404);
      await http()
        .delete(`/finance/categories/${catA}`)
        .set(bearer(tok.adminB))
        .expect(404);
      await http()
        .patch(`/finance/categories/${catA}`)
        .set(bearer(tok.adminB))
        .send({ active: false })
        .expect(404);
      // B creating a title on A's category
      await post('/finance/titles', tok.adminB, await titleBody()).expect(404);
      const listB = await http()
        .get('/finance/titles?type=pagar')
        .set(bearer(tok.adminB))
        .expect(200);
      expect(listB.body.total).toBe(0);
    });
  });

  describe('B3 settle / estorno (AC11-15, AC22)', () => {
    const mkTitle = async (over: object = {}) =>
      (
        await post(
          '/finance/titles',
          tok.admin,
          await titleBody({
            type: 'receber',
            categoryId: await cat(ids.a!, 'Serviços'),
            description: 'Recebível',
            ...over,
          }),
        ).expect(201)
      ).body[0] as { id: string };
    const pay = (id: string, body: object, token = tok.admin) =>
      post(`/finance/titles/${id}/payments`, token, {
        paymentMethod: 'pix',
        ...body,
      });
    const entriesOf = (titleId: string) =>
      ds.query(
        `SELECT type, value::float AS value, category, "paymentMethod" FROM financial_entries WHERE "titleId" = $1`,
        [titleId],
      );

    it('AC11: partial then full settle; above-balance is 422; paid title is 409', async () => {
      const t = await mkTitle({ amount: 1500 });
      const r1 = await pay(t.id, { amount: 500, paidAt: '2025-01-05' }).expect(
        201,
      );
      expect(r1.body).toMatchObject({
        alreadyApplied: false,
        title: { status: 'parcial', paidAmount: 500, balance: 1000 },
        payment: { amount: 500, source: 'manual', paidAt: '2025-01-05' },
      });
      await pay(t.id, { amount: 1, paidAt: '2999-01-01' }).expect(400);
      const over = await pay(t.id, { amount: 1000.01 }).expect(422);
      expect(over.body).toMatchObject({
        code: 'AMOUNT_EXCEEDS_BALANCE',
        balance: 1000,
      });
      const r2 = await pay(t.id, { amount: 1000, paidAt: '2025-01-03' }).expect(
        201,
      );
      expect(r2.body.title).toMatchObject({
        status: 'pago',
        paidAmount: 1500,
        paidAt: '2025-01-05',
        overdue: false,
      });
      const closed = await pay(t.id, { amount: 1 }).expect(409);
      expect(closed.body.code).toBe('TITLE_NOT_OPEN');
      await pay(t.id, { amount: 0 }).expect(400);
      const detail = await http()
        .get(`/finance/titles/${t.id}`)
        .set(bearer(tok.admin));
      expect(detail.body.payments).toHaveLength(2);
    });

    it('AC12: cash entry only with cash + open register + registerCash; in for receber, out for pagar', async () => {
      const noRegister = await mkTitle({ amount: 100 });
      await pay(noRegister.id, { amount: 100, paymentMethod: 'cash' }).expect(
        201,
      );
      expect(await entriesOf(noRegister.id)).toHaveLength(0);

      await post('/cash/open', tok.admin, { initialBalance: 0 }).expect(201);
      const pixT = await mkTitle({ amount: 100 });
      await pay(pixT.id, { amount: 100, paymentMethod: 'pix' }).expect(201);
      await pay((await mkTitle({ amount: 50 })).id, {
        amount: 50,
        paymentMethod: 'credit_card',
      }).expect(201);
      const skip = await mkTitle({ amount: 30 });
      await pay(skip.id, {
        amount: 30,
        paymentMethod: 'cash',
        registerCash: false,
      }).expect(201);
      expect(await entriesOf(pixT.id)).toHaveLength(0);
      expect(await entriesOf(skip.id)).toHaveLength(0);

      const rec = await mkTitle({ amount: 200 });
      const r = await pay(rec.id, {
        amount: 200,
        paymentMethod: 'cash',
      }).expect(201);
      expect(await entriesOf(rec.id)).toEqual([
        { type: 'in', value: 200, category: 'Serviços', paymentMethod: 'cash' },
      ]);
      expect(r.body.payment.cashEntryId).toBeTruthy();

      const out = (
        await post(
          '/finance/titles',
          tok.admin,
          await titleBody({ amount: 75 }),
        )
      ).body[0];
      await pay(out.id, { amount: 75, paymentMethod: 'cash' }).expect(201);
      expect(await entriesOf(out.id)).toEqual([
        { type: 'out', value: 75, category: 'Aluguel', paymentMethod: 'cash' },
      ]);
    });

    it('registerCash:true records the entry with its real method for any method; idempotencyKey replays once', async () => {
      const t = await mkTitle({ amount: 90 });
      const r = await pay(t.id, {
        amount: 40,
        paymentMethod: 'pix',
        registerCash: true,
        idempotencyKey: 'ui-key-0001',
      }).expect(201);
      expect(r.body.alreadyApplied).toBe(false);
      expect(await entriesOf(t.id)).toEqual([
        { type: 'in', value: 40, category: 'Serviços', paymentMethod: 'pix' },
      ]);
      const again = await pay(t.id, {
        amount: 40,
        paymentMethod: 'pix',
        registerCash: true,
        idempotencyKey: 'ui-key-0001',
      }).expect(201);
      expect(again.body.alreadyApplied).toBe(true);
      expect(await entriesOf(t.id)).toHaveLength(1);
      const other = await mkTitle({ amount: 10 });
      await pay(other.id, {
        amount: 10,
        idempotencyKey: 'ui-key-0001',
      }).expect(409);
      await pay(t.id, { amount: 1, idempotencyKey: 'short' }).expect(400);
    });

    it('AC13/14: cancel needs zero payments; estorno deletes the entry while the register is open, 409 once closed; non-cash always reversible', async () => {
      // register of admin is still open from the previous test
      const t = await mkTitle({ amount: 300 });
      const p = (
        await pay(t.id, { amount: 100, paymentMethod: 'cash' }).expect(201)
      ).body.payment.id as string;
      const hasPay = await post(
        `/finance/titles/${t.id}/cancel`,
        tok.admin,
      ).expect(409);
      expect(hasPay.body.code).toBe('TITLE_HAS_PAYMENTS');
      const rev = await http()
        .delete(`/finance/titles/${t.id}/payments/${p}`)
        .set(bearer(tok.admin))
        .expect(200);
      expect(rev.body).toMatchObject({
        status: 'aberto',
        paidAmount: 0,
        paidAt: null,
      });
      expect(await entriesOf(t.id)).toHaveLength(0);
      const twice = await http()
        .delete(`/finance/titles/${t.id}/payments/${p}`)
        .set(bearer(tok.admin))
        .expect(409);
      expect(twice.body.code).toBe('PAYMENT_ALREADY_REVERSED');
      await post(`/finance/titles/${t.id}/cancel`, tok.admin).expect(201);

      const paid = await mkTitle({ amount: 40 });
      await pay(paid.id, { amount: 40 }).expect(201);
      expect(
        (await post(`/finance/titles/${paid.id}/cancel`, tok.admin).expect(409))
          .body.code,
      ).toBe('TITLE_HAS_PAYMENTS');

      const c = await mkTitle({ amount: 60 });
      const cashPay = (
        await pay(c.id, { amount: 60, paymentMethod: 'cash' }).expect(201)
      ).body.payment.id as string;
      const pixT = await mkTitle({ amount: 60 });
      const pixPay = (await pay(pixT.id, { amount: 60 }).expect(201)).body
        .payment.id as string;
      await post('/cash/close', tok.admin, { finalBalance: 60 }).expect(201);
      const blocked = await http()
        .delete(`/finance/titles/${c.id}/payments/${cashPay}`)
        .set(bearer(tok.admin))
        .expect(409);
      expect(blocked.body.code).toBe('CASH_REGISTER_CLOSED');
      await http()
        .delete(`/finance/titles/${pixT.id}/payments/${pixPay}`)
        .set(bearer(tok.admin))
        .expect(200);
      // the failed estorno left the payment intact
      const still = await http()
        .get(`/finance/titles/${c.id}`)
        .set(bearer(tok.admin));
      expect(still.body).toMatchObject({ status: 'pago', paidAmount: 60 });
    });

    it('AC15: externalRef is idempotent (sequential, concurrent, and after estorno)', async () => {
      const svc = app.get(FinanceService);
      const t = await mkTitle({ amount: 100 });
      const input = {
        amount: 40,
        paymentMethod: PaymentMethod.PIX,
        source: 'cobranca' as const,
        externalRef: `pix-${suffix}-1`,
        registerCash: false,
      };
      const first = await svc.settle(ids.a!, t.id, input, null);
      expect(first.alreadyApplied).toBe(false);
      const second = await svc.settle(ids.a!, t.id, input, null);
      expect(second.alreadyApplied).toBe(true);
      expect(second.payment.id).toBe(first.payment.id);
      expect(second.title).toMatchObject({ status: 'parcial', paidAmount: 40 });

      const t2 = await mkTitle({ amount: 100 });
      const raced = await Promise.all(
        [1, 2, 3].map(() =>
          svc.settle(
            ids.a!,
            t2.id,
            { ...input, externalRef: `pix-${suffix}-2` },
            null,
          ),
        ),
      );
      expect(raced.filter((r) => !r.alreadyApplied)).toHaveLength(1);
      const [{ count }] = await ds.query(
        `SELECT count(*)::int AS count FROM financial_title_payments WHERE "titleId" = $1`,
        [t2.id],
      );
      expect(count).toBe(1);

      // webhook replay after an estorno must not re-settle the money
      await http()
        .delete(`/finance/titles/${t.id}/payments/${first.payment.id}`)
        .set(bearer(tok.admin))
        .expect(200);
      const replay = await svc.settle(ids.a!, t.id, input, null);
      expect(replay.alreadyApplied).toBe(true);
      expect(replay.title).toMatchObject({ status: 'aberto', paidAmount: 0 });

      // same ref on another title is rejected, never silently applied
      const other = await mkTitle({ amount: 100 });
      await expect(
        svc.settle(ids.a!, other.id, input, null),
      ).rejects.toMatchObject({
        status: 409,
      });
      // cross-tenant: tenant B cannot settle A's title via the service either
      await expect(
        svc.settle(ids.b!, other.id, { ...input, externalRef: 'x' }, null),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('settle joins a caller transaction: rollback leaves no payment', async () => {
      const svc = app.get(FinanceService);
      const t = await mkTitle({ amount: 100 });
      await expect(
        ds.transaction(async (m) => {
          await svc.settle(
            ids.a!,
            t.id,
            { amount: 100, paymentMethod: PaymentMethod.PIX },
            null,
            m,
          );
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      const after = await http()
        .get(`/finance/titles/${t.id}`)
        .set(bearer(tok.admin));
      expect(after.body).toMatchObject({
        status: 'aberto',
        paidAmount: 0,
        payments: [],
      });
    });

    it('AC22: tenant B cannot settle or reverse tenant A payments (404)', async () => {
      const t = await mkTitle({ amount: 100 });
      const p = (await pay(t.id, { amount: 10 }).expect(201)).body.payment
        .id as string;
      await pay(t.id, { amount: 10 }, tok.adminB).expect(404);
      await http()
        .delete(`/finance/titles/${t.id}/payments/${p}`)
        .set(bearer(tok.adminB))
        .expect(404);
    });

    it('listReceivables: receber only, due ASC, overdue/status filters', async () => {
      const svc = app.get(FinanceService);
      const late = await mkTitle({
        amount: 10,
        dueDate: '2020-02-01',
        description: 'late',
      });
      const all = await svc.listReceivables(ids.a!, { overdue: true });
      expect(all.every((t) => t.type === 'receber' && t.overdue)).toBe(true);
      expect(all.map((t) => t.id)).toContain(late.id);
      const sorted = [...all].sort((a, b) =>
        a.dueDate.localeCompare(b.dueDate),
      );
      expect(all.map((t) => t.id)).toEqual(sorted.map((t) => t.id));
      expect(await svc.listReceivables(ids.b!, { overdue: true })).toEqual([]);
    });
  });

  describe('B4 OS billing and recurrence (AC16-18)', () => {
    const mkOs = async (
      token: string | undefined,
      customerId: string,
      unitPrice = 300,
    ) => {
      const o = (
        await post('/service-orders', token, {
          customerId,
          items: [
            { type: 'service', description: 'Serviço', quantity: 1, unitPrice },
          ],
        }).expect(201)
      ).body as { id: string };
      await post(`/service-orders/${o.id}/start`, token).expect(201);
      await post(`/service-orders/${o.id}/conclude`, token).expect(201);
      return o.id;
    };
    const titlesOfOs = (osId: string) =>
      ds.query(
        `SELECT t.*, t."dueDate"::text AS "due", c.name AS "categoryName" FROM financial_titles t JOIN financial_categories c ON c.id = t."categoryId" WHERE t."originId" = $1`,
        [osId],
      );
    const entriesCount = async (tenantId: string) =>
      Number(
        (
          await ds.query(
            `SELECT count(*) FROM financial_entries WHERE "tenantId" = $1`,
            [tenantId],
          )
        )[0].count,
      );
    const today = () =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
      }).format(new Date());
    const plusDays = (n: number) => {
      const d = new Date(`${today()}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };

    it('AC16: a prazo creates one aberto receber title and no entry; à vista cash creates a pago title + exactly one entry', async () => {
      const cust = await mkCustomer(ids.a!, 'Cliente OS');
      // register of admin was closed in B3 -> open again
      await post('/cash/open', tok.admin, { initialBalance: 0 }).expect(201);
      const before = await entriesCount(ids.a!);

      const prazo = await mkOs(tok.admin, cust);
      await post(`/service-orders/${prazo}/bill`, tok.admin, {
        dueDate: plusDays(30),
      }).expect(201);
      const [t1, ...rest1] = await titlesOfOs(prazo);
      expect(rest1).toHaveLength(0);
      expect(t1).toMatchObject({
        type: 'receber',
        origin: 'os',
        status: 'aberto',
        customerId: cust,
        categoryName: 'Serviços',
        due: plusDays(30),
      });
      expect(Number(t1.amount)).toBe(300);
      expect(await entriesCount(ids.a!)).toBe(before);

      const vista = await mkOs(tok.admin, cust, 120);
      const billed = await post(`/service-orders/${vista}/bill`, tok.admin, {
        paymentMethod: 'cash',
      }).expect(201);
      expect(billed.body).toMatchObject({
        status: 'faturada',
        paymentMethod: 'cash',
      });
      const [t2, ...rest2] = await titlesOfOs(vista);
      expect(rest2).toHaveLength(0);
      expect(t2).toMatchObject({ status: 'pago', due: today() });
      expect(await entriesCount(ids.a!)).toBe(before + 1);
      const entry = await ds.query(
        `SELECT type, value::float AS value, "titleId" FROM financial_entries WHERE "titleId" = $1`,
        [t2.id],
      );
      expect(entry).toEqual([{ type: 'in', value: 120, titleId: t2.id }]);
      await post('/cash/close', tok.admin, { finalBalance: 120 }).expect(201);
    });

    it('OS billed in PIX with financeiro on is recorded in the open register under pix', async () => {
      const cust = await mkCustomer(ids.a!, 'Cliente Pix');
      await post('/cash/open', tok.admin, { initialBalance: 0 }).expect(201);
      const os = await mkOs(tok.admin, cust, 77);
      await post(`/service-orders/${os}/bill`, tok.admin, {
        paymentMethod: 'pix',
      }).expect(201);
      const [t] = await titlesOfOs(os);
      expect(t.status).toBe('pago');
      const ov = (
        await http().get('/cash/overview').set(bearer(tok.admin)).expect(200)
      ).body as {
        registers: { paymentMethods: { pix: number } }[];
      };
      expect(ov.registers.reduce((a, r) => a + r.paymentMethods.pix, 0)).toBe(
        77,
      );
      await post('/cash/close', tok.admin, { finalBalance: 0 }).expect(201);
    });

    it('bill validation: dueDate in the past is 400; neither method nor dueDate is 400; invalid date is 400', async () => {
      const cust = await mkCustomer(ids.a!, 'Cliente Val');
      const os = await mkOs(tok.admin, cust);
      await post(`/service-orders/${os}/bill`, tok.admin, {
        dueDate: '2020-01-01',
      }).expect(400);
      await post(`/service-orders/${os}/bill`, tok.admin, {}).expect(400);
      await post(`/service-orders/${os}/bill`, tok.admin, {
        dueDate: '2027-13-40',
      }).expect(400);
      expect(await titlesOfOs(os)).toHaveLength(0);
      const stillOpen = await http()
        .get(`/service-orders/${os}`)
        .set(bearer(tok.admin));
      expect(stillOpen.body.status).toBe('concluida');
    });

    it('AC17: without financeiro billing is unchanged (no title, one entry); dueDate is 400', async () => {
      const cust = await mkCustomer(ids.c!, 'Cliente C');
      const [u] = await ds.query(`SELECT id FROM users WHERE "tenantId" = $1`, [
        ids.c,
      ]);
      await ds.query(
        `INSERT INTO cash_registers ("tenantId", "userId", status) VALUES ($1,$2,'open')`,
        [ids.c, u.id],
      );
      const os = await mkOs(tok.adminC, cust);
      await post(`/service-orders/${os}/bill`, tok.adminC, {
        dueDate: plusDays(5),
      }).expect(400);
      await post(`/service-orders/${os}/bill`, tok.adminC, {
        paymentMethod: 'pix',
      }).expect(201);
      expect(await titlesOfOs(os)).toHaveLength(0);
      expect(await entriesCount(ids.c!)).toBe(1);
      const [{ count }] = await ds.query(
        `SELECT count(*)::int AS count FROM financial_titles WHERE "tenantId" = $1`,
        [ids.c],
      );
      expect(count).toBe(0);
    });

    it('AC18: autoBill contract without paymentMethod bills a prazo: one OS and one title due today + dueDays, idempotent', async () => {
      await setModule(ids.a!, 'recorrencia', true).expect(200);
      const cust = await mkCustomer(ids.a!, 'Cliente Recorrente');
      const c = (
        await post('/recurring-contracts', tok.admin, {
          customerId: cust,
          description: 'Mensalidade',
          items: [{ description: 'Manutenção', quantity: 1, unitPrice: 99.9 }],
          billingDay: 1,
          startDate: '2026-01-01',
          autoBill: true,
          dueDays: 7,
        }).expect(201)
      ).body as { id: string; dueDays: number };
      expect(c.dueDays).toBe(7);
      await post('/recurring-contracts/run-due', tok.admin).expect(201);
      await post('/recurring-contracts/run-due', tok.admin).expect(201);
      const orders = await ds.query(
        `SELECT id, status FROM service_orders WHERE "tenantId" = $1 AND "externalRef" LIKE $2`,
        [ids.a, `recorrencia:${c.id}:%`],
      );
      expect(orders).toHaveLength(1);
      expect(orders[0].status).toBe('faturada');
      const titles = await titlesOfOs(orders[0].id);
      expect(titles).toHaveLength(1);
      expect(titles[0]).toMatchObject({
        status: 'aberto',
        due: plusDays(7),
      });
      expect(Number(titles[0].amount)).toBe(99.9);
      const bad = await post('/recurring-contracts', tok.admin, {
        customerId: cust,
        description: 'x',
        items: [{ description: 'y', quantity: 1, unitPrice: 1 }],
        billingDay: 1,
        startDate: '2026-01-01',
        dueDays: 91,
      }).expect(400);
      expect(bad.body.message).toBeDefined();
    });
  });

  describe('B5 reports (AC19-21)', () => {
    const today = () =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
      }).format(new Date());
    const plus = (n: number) => {
      const d = new Date(`${today()}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };
    const get = (path: string, token: string | undefined) =>
      http().get(path).set(bearer(token));
    const register = async (tenantId: string) => {
      const [u] = await ds.query(
        `SELECT id FROM users WHERE "tenantId" = $1 LIMIT 1`,
        [tenantId],
      );
      const [r] = await ds.query(
        `INSERT INTO cash_registers ("tenantId", "userId", status) VALUES ($1,$2,'open') RETURNING id`,
        [tenantId, u.id],
      );
      return r.id as string;
    };
    const sql = {
      sale: (tenantId: string, regId: string, total: number, at: string) =>
        ds.query(
          `INSERT INTO sales ("tenantId", "cashRegisterId", total, status, "paymentMethod", "createdAt")
           VALUES ($1,$2,$3,'closed','pix',$4) RETURNING id`,
          [tenantId, regId, total, at],
        ),
      title: async (
        tenantId: string,
        type: string,
        category: string,
        amount: number,
        due: string,
        paid = 0,
        paidAt: string | null = null,
      ) => {
        const [t] = await ds.query(
          `INSERT INTO financial_titles ("tenantId", type, description, "categoryId", "dueDate", amount, "paidAmount", status, "paidAt")
           VALUES ($1,$2,'seed',$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            tenantId,
            type,
            await cat(tenantId, category),
            due,
            amount,
            paid,
            paid === 0 ? 'aberto' : paid >= amount ? 'pago' : 'parcial',
            paidAt,
          ],
        );
        if (paid > 0) {
          await ds.query(
            `INSERT INTO financial_title_payments ("tenantId", "titleId", amount, "paidAt", "paymentMethod")
             VALUES ($1,$2,$3,$4,'pix')`,
            [tenantId, t.id, paid, paidAt],
          );
        }
      },
    };

    it('AC19: DRE Jan/2027 = receitas 2.800, despesas 1.800, result 1.000; open titles and other tenants do not count; local-day bucketing', async () => {
      await setModule(ids.b!, 'financeiro', true).expect(200);
      const reg = await register(ids.b!);
      await sql.sale(ids.b!, reg, 1200, '2027-01-05T15:00:00Z');
      // 2027-02-01T02:30Z is 01-31 23:30 local -> January; 03:30Z is 02-01 00:30 local -> February
      await sql.sale(ids.b!, reg, 800, '2027-02-01T02:30:00Z');
      await sql.sale(ids.b!, reg, 999, '2027-02-01T03:30:00Z');
      await ds.query(
        `INSERT INTO sales ("tenantId", "cashRegisterId", total, status, "createdAt") VALUES ($1,$2,500,'pending','2027-01-10T15:00:00Z')`,
        [ids.b, reg],
      );
      await sql.title(
        ids.b!,
        'receber',
        'Serviços',
        800,
        '2027-01-15',
        800,
        '2027-01-15',
      );
      await sql.title(
        ids.b!,
        'pagar',
        'Aluguel',
        1500,
        '2027-01-10',
        1500,
        '2027-01-10',
      );
      await sql.title(
        ids.b!,
        'pagar',
        'Energia/Água/Internet',
        300,
        '2027-01-12',
        300,
        '2027-01-12',
      );
      await sql.title(ids.b!, 'pagar', 'Fornecedores', 777, '2027-01-20'); // open: ignored
      const r = await get('/finance/dre?month=2027-01', tok.adminB).expect(200);
      expect(r.body).toMatchObject({
        month: '2027-01',
        totalReceitas: 2800,
        totalDespesas: 1800,
        result: 1000,
        receitas: [
          { category: 'Vendas', amount: 2000 },
          { category: 'Serviços', amount: 800 },
        ],
        despesas: [
          { category: 'Aluguel', amount: 1500 },
          { category: 'Energia/Água/Internet', amount: 300 },
        ],
        previous: {
          month: '2026-12',
          totalReceitas: 0,
          totalDespesas: 0,
          result: 0,
        },
      });
      const feb = await get('/finance/dre?month=2027-02', tok.adminB).expect(
        200,
      );
      expect(feb.body).toMatchObject({
        totalReceitas: 999,
        previous: { result: 1000 },
      });
      await get('/finance/dre?month=2027-13', tok.adminB).expect(400);
      // tenant A aggregates only its own data
      const a = await get('/finance/dre?month=2027-01', tok.admin).expect(200);
      expect(a.body.totalReceitas).toBe(0);
    });

    it('AC20/21: cash-flow realized vs forecast, cash settle counted once, Vencidos, and the summary', async () => {
      await setModule(ids.d!, 'financeiro', true).expect(200);
      const reg = await register(ids.d!);
      const mk = async (
        type: string,
        category: string,
        amount: number,
        due: string,
      ) =>
        (
          await post('/finance/titles', tok.adminD, {
            type,
            description: `${type} ${amount}`,
            categoryId: await cat(ids.d!, category),
            dueDate: due,
            amount,
          }).expect(201)
        ).body[0].id as string;
      const r1 = await mk('receber', 'Serviços', 100, plus(2));
      await mk('pagar', 'Aluguel', 60, plus(2));
      await mk('receber', 'Serviços', 40, plus(-3));
      const r3 = await mk('receber', 'Serviços', 70, plus(5));
      await mk('receber', 'Serviços', 55, plus(0));
      await mk('pagar', 'Aluguel', 30, plus(0));
      const pay = (id: string, amount: number, paymentMethod: string) =>
        post(`/finance/titles/${id}/payments`, tok.adminD, {
          amount,
          paymentMethod,
        }).expect(201);
      await pay(r1, 30, 'pix');
      await pay(r3, 70, 'cash'); // writes a register entry linked to the title
      await ds.query(
        `INSERT INTO financial_entries ("tenantId", "cashRegisterId", type, value, description) VALUES ($1,$2,'in',25,'avulso')`,
        [ids.d, reg],
      );
      const [sale] = await sql.sale(ids.d!, reg, 200, new Date().toISOString());
      await ds.query(
        `INSERT INTO financial_entries ("tenantId", "cashRegisterId", "saleId", type, value) VALUES ($1,$2,$3,'in',200)`,
        [ids.d, reg, sale.id],
      );

      const r = await get(
        `/finance/cash-flow?from=${today()}&to=${plus(6)}`,
        tok.adminD,
      ).expect(200);
      expect(r.body.buckets).toHaveLength(7);
      expect(r.body.buckets[0]).toEqual({
        key: today(),
        realizedIn: 325, // 30 pix + 70 cash (once) + 25 avulso + 200 sale (entry of the sale ignored)
        realizedOut: 0,
        forecastIn: 55,
        forecastOut: 30,
        balance: 325,
      });
      expect(r.body.buckets[2]).toMatchObject({
        key: plus(2),
        realizedIn: 0,
        forecastIn: 70,
        forecastOut: 60,
        balance: 325,
      });
      expect(r.body.buckets[5]).toMatchObject({ forecastIn: 0 }); // fully paid title forecasts nothing
      expect(r.body.overdue).toEqual({ in: 40, out: 0 });
      expect(r.body.totals).toEqual({
        realizedIn: 325,
        realizedOut: 0,
        forecastIn: 125,
        forecastOut: 90,
      });
      const month = await get(
        `/finance/cash-flow?from=${today()}&to=${plus(6)}&groupBy=month`,
        tok.adminD,
      ).expect(200);
      expect(month.body.totals).toEqual(r.body.totals);
      await get(
        `/finance/cash-flow?from=${plus(1)}&to=${today()}`,
        tok.adminD,
      ).expect(400);
      await get(
        `/finance/cash-flow?from=2025-01-01&to=2026-12-31`,
        tok.adminD,
      ).expect(400);

      const sum = await get('/finance/summary', tok.adminD).expect(200);
      expect(sum.body).toMatchObject({
        today: today(),
        payToday: { count: 1, sum: 30 },
        receiveToday: { count: 1, sum: 55 },
        overduePay: { count: 0, sum: 0 },
        overdueReceive: { count: 1, sum: 40 },
      });
      const first = `${today().slice(0, 7)}-01`;
      const last = new Date(
        Date.UTC(Number(today().slice(0, 4)), Number(today().slice(5, 7)), 0),
      )
        .toISOString()
        .slice(0, 10);
      const mf = (
        await get(
          `/finance/cash-flow?from=${first}&to=${last}&groupBy=month`,
          tok.adminD,
        ).expect(200)
      ).body.totals;
      expect(sum.body.monthProjected).toBeCloseTo(
        mf.realizedIn - mf.realizedOut + mf.forecastIn - mf.forecastOut,
        2,
      );
      // tenant isolation + role
      const other = await get('/finance/summary', tok.adminB).expect(200);
      expect(other.body.payToday.count).toBe(0);
      await get('/finance/summary', tok.cashier).expect(403);
    });
  });
});
