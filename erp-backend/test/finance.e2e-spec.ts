import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
// A: all modules (financeiro via backoffice PUT) · B: financeiro · C: servicos only.
describe('Finance E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: { a?: string; b?: string; c?: string } = {};
  const tok: {
    root?: string;
    admin?: string;
    manager?: string;
    cashier?: string;
    adminB?: string;
    adminC?: string;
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
    await mkUser(ids.a, `root-${suffix}@fa.test`, 'superadmin');
    await mkUser(ids.a, `admin-${suffix}@fa.test`, 'admin');
    await mkUser(ids.a, `mgr-${suffix}@fa.test`, 'manager');
    await mkUser(ids.a, `cash-${suffix}@fa.test`, 'cashier');
    await mkUser(ids.b, `admin-${suffix}@fb.test`, 'admin');
    await mkUser(ids.c, `admin-${suffix}@fc.test`, 'admin');
    tok.root = await login(`root-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.admin = await login(`admin-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.manager = await login(`mgr-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.cashier = await login(`cash-${suffix}@fa.test`, `fin-a-${suffix}`);
    tok.adminB = await login(`admin-${suffix}@fb.test`, `fin-b-${suffix}`);
    tok.adminC = await login(`admin-${suffix}@fc.test`, `fin-c-${suffix}`);
  });

  afterAll(async () => {
    const t = [ids.a, ids.b, ids.c];
    // entries reference titles (SET NULL) and registers; payments cascade with titles
    await ds.query(`DELETE FROM financial_entries WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    for (const table of [
      'financial_title_payments',
      'financial_titles',
      'financial_categories',
      'cash_registers',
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
      expect(await categoryCount(ids.a!)).toBe(10);
      const system = await ds.query(
        `SELECT name FROM financial_categories WHERE "tenantId" = $1 AND "isSystem" ORDER BY name`,
        [ids.a],
      );
      expect(system.map((r: { name: string }) => r.name)).toEqual([
        'Serviços',
        'Vendas',
      ]);
      await setModule(ids.a!, 'financeiro', false).expect(200);
      await setModule(ids.a!, 'financeiro', true).expect(200);
      expect(await categoryCount(ids.a!)).toBe(10);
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
      expect(await categoryCount(ids.b!)).toBe(9);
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
});
