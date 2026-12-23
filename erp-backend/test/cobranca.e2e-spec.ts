import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { addDays } from '../src/modules/finance/finance-schedule';
import { FinanceService } from '../src/modules/finance/finance.service';
import { crc16ccitt } from '../src/modules/cobranca/pix-brcode';
import { localDay } from '../src/modules/recurrence/recurrence-schedule';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
// A: financeiro+cobranca (via backoffice) · B: same, other tenant · C: financeiro only · D: nothing.
describe('Cobranca E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  let finance: FinanceService;
  const suffix = Date.now().toString(36);
  const ids: Record<'a' | 'b' | 'c' | 'd', string> = {
    a: '',
    b: '',
    c: '',
    d: '',
  };
  const tok: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const today = localDay(new Date()).date;
  const KEY = '11222333000181';

  async function mkTenant(slug: string) {
    const [row] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$2,true) RETURNING id`,
      [`Oficina ${slug}`, slug],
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
  const mkCustomer = async (
    tenantId: string,
    name: string,
    phone: string | null,
  ) =>
    (
      await ds.query(
        `INSERT INTO customers ("tenantId", name, phone, "isActive") VALUES ($1,$2,$3,true) RETURNING id`,
        [tenantId, name, phone],
      )
    )[0].id as string;
  const category = async (tenantId: string) =>
    (
      await ds.query(
        `SELECT id FROM financial_categories WHERE "tenantId" = $1 AND name = 'Serviços'`,
        [tenantId],
      )
    )[0].id as string;
  const mkTitle = async (
    tenantId: string,
    dueOffset: number,
    amount: number,
    customerId: string | null = null,
    description = 'Serviço de teste',
  ) =>
    (
      await finance.createTitles(
        tenantId,
        {
          type: 'receber',
          description,
          categoryId: await category(tenantId),
          customerId,
          dueDate: addDays(today, dueOffset),
          amount,
        },
        null,
      )
    )[0];
  const settingsBody = (over: object = {}) => ({
    pixKeyType: 'cnpj',
    pixKey: '11.222.333/0001-81',
    merchantName: 'Oficina São João Ltda ME Muito Longa',
    merchantCity: 'Pedro Leopoldo Minas',
    templates: {
      antes: 'Olá {nome}, {valor} vence em {vencimento}: {link}',
      hoje: 'Olá {nome}, {valor} vence hoje: {link}',
      atraso: 'Olá {nome}, {valor} venceu em {vencimento}: {link}',
    },
    reminderOffsets: [-3, 0, 3, 7],
    feesEnabled: false,
    finePct: 2,
    interestPctMonth: 1,
    ...over,
  });
  const post = (path: string, token: string, body: object = {}) =>
    http().post(path).set(bearer(token)).send(body);
  const get = (path: string, token: string) =>
    http().get(path).set(bearer(token));
  const tokenOf = (link: string) => new URL(link).searchParams.get('t')!;
  /** Reads field 54 (amount) out of a BR Code. */
  const brAmount = (code: string) => {
    let i = 0;
    while (i < code.length) {
      const id = code.slice(i, i + 2);
      const len = Number(code.slice(i + 2, i + 4));
      if (id === '54') return Number(code.slice(i + 4, i + 4 + len));
      i += 4 + len;
    }
    return null;
  };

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
    finance = app.get(FinanceService);
    for (const k of ['a', 'b', 'c', 'd'] as const)
      ids[k] = await mkTenant(`cob-${k}-${suffix}`);
    await mkUser(ids.a, `root-${suffix}@ca.test`, 'superadmin');
    await mkUser(ids.a, `admin-${suffix}@ca.test`, 'admin');
    await mkUser(ids.a, `mgr-${suffix}@ca.test`, 'manager');
    await mkUser(ids.a, `cash-${suffix}@ca.test`, 'cashier');
    await mkUser(ids.b, `admin-${suffix}@cb.test`, 'admin');
    await mkUser(ids.c, `admin-${suffix}@cc.test`, 'admin');
    await mkUser(ids.d, `admin-${suffix}@cd.test`, 'admin');
    tok.root = await login(`root-${suffix}@ca.test`, `cob-a-${suffix}`);
    tok.admin = await login(`admin-${suffix}@ca.test`, `cob-a-${suffix}`);
    tok.manager = await login(`mgr-${suffix}@ca.test`, `cob-a-${suffix}`);
    tok.cashier = await login(`cash-${suffix}@ca.test`, `cob-a-${suffix}`);
    tok.adminB = await login(`admin-${suffix}@cb.test`, `cob-b-${suffix}`);
    tok.adminC = await login(`admin-${suffix}@cc.test`, `cob-c-${suffix}`);
    tok.adminD = await login(`admin-${suffix}@cd.test`, `cob-d-${suffix}`);
    for (const t of [ids.a, ids.b, ids.c])
      await setModule(t, 'financeiro', true).expect(200);
    for (const t of [ids.a, ids.b])
      await setModule(t, 'cobranca', true).expect(200);
  });

  afterAll(async () => {
    const t = Object.values(ids);
    await ds.query(`DELETE FROM financial_entries WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    for (const table of [
      'charge_reminders',
      'charges',
      'charge_settings',
      'financial_title_payments',
      'financial_titles',
      'financial_categories',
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

  describe('B3 entitlement, settings, charges, public view', () => {
    it('AC1: 403 MODULE_DISABLED without cobranca; enabling without financeiro is refused', async () => {
      const res = await get('/charges/settings', tok.adminC).expect(403);
      expect(res.body.code).toBe('MODULE_DISABLED');
      const dep = await setModule(ids.d, 'cobranca', true).expect(400);
      expect(dep.body.code).toBe('MODULE_DEPENDENCY_MISSING');
    });

    it('settings: unconfigured, 400 per field, ADMIN-only write, normalized save', async () => {
      const empty = await get('/charges/settings', tok.manager).expect(200);
      expect(empty.body).toEqual({ configured: false });
      const bad = await http()
        .put('/charges/settings')
        .set(bearer(tok.admin))
        .send(settingsBody({ pixKey: '11222333000182' }))
        .expect(400);
      expect(bad.body.errors.pixKey).toBeDefined();
      await http()
        .put('/charges/settings')
        .set(bearer(tok.admin))
        .send(settingsBody({ finePct: 3 }))
        .expect(400);
      await http()
        .put('/charges/settings')
        .set(bearer(tok.manager))
        .send(settingsBody())
        .expect(403);
      const ok = await http()
        .put('/charges/settings')
        .set(bearer(tok.admin))
        .send(settingsBody())
        .expect(200);
      expect(ok.body).toMatchObject({
        pixKey: KEY,
        merchantName: 'OFICINA SAO JOAO LTDA ME',
        merchantCity: 'PEDRO LEOPOLDO',
        finePct: 2,
      });
      await get('/charges/settings', tok.cashier).expect(403);
    });

    it('AC9: 422 PIX_KEY_MISSING without settings', async () => {
      const t = await mkTitle(ids.b, 5, 100);
      const res = await post('/charges', tok.adminB, { titleId: t.id }).expect(
        422,
      );
      expect(res.body.code).toBe('PIX_KEY_MISSING');
    });

    it('AC11/23: repeated POST returns the same charge (also for recorrencia titles); AC12 view fields', async () => {
      const cust = await mkCustomer(ids.a, 'Ana Souza Lima', '(31) 99999-1234');
      const t = await mkTitle(ids.a, 5, 250.5, cust);
      const [r1, r2] = await Promise.all([
        post('/charges', tok.admin, { titleId: t.id }),
        post('/charges', tok.manager, { titleId: t.id }),
      ]);
      expect(r1.body.id).toBe(r2.body.id);
      const again = await post('/charges', tok.admin, { titleId: t.id });
      expect(again.body.id).toBe(r1.body.id);
      const rows = await ds.query(
        `SELECT count(*)::int AS n FROM charges WHERE "titleId" = $1`,
        [t.id],
      );
      expect(rows[0].n).toBe(1);
      const v = r1.body;
      expect(v).toMatchObject({
        state: 'ativa',
        provider: 'STATIC_PIX',
        amountDue: 250.5,
        fees: null,
        title: { customerPhone: '(31) 99999-1234', balance: 250.5 },
      });
      expect(v.txid).toMatch(/^[A-Za-z0-9]{25}$/);
      expect(v.link).toContain('/pagar?t=');
      expect(v.waUrl).toContain('https://wa.me/5531999991234?text=');
      expect(brAmount(v.brCode)).toBe(250.5);
      expect(crc16ccitt(v.brCode.slice(0, -4))).toBe(v.brCode.slice(-4));

      const rec = await finance.createTitles(
        ids.a,
        {
          type: 'receber',
          description: 'Mensalidade',
          categoryId: await category(ids.a),
          dueDate: addDays(today, 2),
          amount: 80,
          origin: 'recorrencia',
        },
        null,
      );
      const a = await post('/charges', tok.admin, { titleId: rec[0].id });
      const b = await post('/charges', tok.admin, { titleId: rec[0].id });
      expect(a.body.id).toBe(b.body.id);

      const pub = await http()
        .get(`/public/charges/${tokenOf(v.link)}`)
        .expect(200);
      expect(Object.keys(pub.body).sort()).toEqual(
        [
          'amountDue',
          'balance',
          'brCode',
          'customerFirstName',
          'description',
          'dueDate',
          'fees',
          'paidAt',
          'state',
          'tenantName',
        ].sort(),
      );
      expect(pub.body.customerFirstName).toBe('Ana');
      expect(JSON.stringify(pub.body)).not.toMatch(/9999|@|Souza/);
      expect(pub.headers['referrer-policy']).toBe('no-referrer');
      expect(pub.headers['x-robots-tag']).toBe('noindex');
      expect(pub.headers['cache-control']).toBe('no-store');
      expect(brAmount(pub.body.brCode)).toBe(250.5);
    });

    it('AC10: paid/cancelled titles are 409; cancelling the title shows the charge as cancelada', async () => {
      const t = await mkTitle(ids.a, 4, 60);
      const c = await post('/charges', tok.admin, { titleId: t.id });
      await post(`/finance/titles/${t.id}/cancel`, tok.admin).expect(201);
      const view = await get(`/charges/by-title/${t.id}`, tok.admin).expect(
        200,
      );
      expect(view.body.state).toBe('cancelada');
      expect(view.body.brCode).toBeNull();
      const row = await ds.query(`SELECT status FROM charges WHERE id = $1`, [
        c.body.id,
      ]);
      expect(row[0].status).toBe('cancelada');
      const res = await post('/charges', tok.admin, { titleId: t.id }).expect(
        409,
      );
      expect(res.body.code).toBe('RECEIVABLE_NOT_OPEN');
      const pubc = await http()
        .get(`/public/charges/${tokenOf(c.body.link)}`)
        .expect(200);
      expect(pubc.body.state).toBe('cancelada');
    });

    it('AC13: regenerate rotates the token (old 404); expired is 410; cancel is charge-only', async () => {
      const t = await mkTitle(ids.a, 6, 90);
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      const re = await post(`/charges/${c.id}/regenerate`, tok.admin).expect(
        201,
      );
      expect(re.body.id).toBe(c.id);
      expect(re.body.txid).toBe(c.txid);
      expect(re.body.link).not.toBe(c.link);
      await http()
        .get(`/public/charges/${tokenOf(c.link)}`)
        .expect(404);
      await http()
        .get(`/public/charges/${tokenOf(re.body.link)}`)
        .expect(200);
      await ds.query(
        `UPDATE charges SET "expiresAt" = now() - interval '1 day' WHERE id = $1`,
        [c.id],
      );
      const gone = await http()
        .get(`/public/charges/${tokenOf(re.body.link)}`)
        .expect(410);
      expect(gone.body.code).toBe('CHARGE_EXPIRED');
      const exp = await get(`/charges/by-title/${t.id}`, tok.admin);
      expect(exp.body.state).toBe('expirada');
      const fresh = await post(`/charges/${c.id}/regenerate`, tok.admin);
      expect(fresh.body.state).toBe('ativa');
      const cancelled = await post(`/charges/${c.id}/cancel`, tok.admin).expect(
        201,
      );
      expect(cancelled.body.state).toBe('cancelada');
      const title = await get(`/finance/titles/${t.id}`, tok.admin);
      expect(title.body.status).toBe('aberto');
      const next = await post('/charges', tok.admin, { titleId: t.id });
      expect(next.body.id).not.toBe(c.id);
      expect(next.body.state).toBe('ativa');
    });

    it('AC24: tenant B cannot see or touch tenant A charges', async () => {
      const t = await mkTitle(ids.a, 3, 40);
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      await post('/charges', tok.adminB, { titleId: t.id }).expect(404);
      await post(`/charges/${c.id}/cancel`, tok.adminB).expect(404);
      await post(`/charges/${c.id}/regenerate`, tok.adminB).expect(404);
      const list = await get('/charges', tok.adminB).expect(200);
      expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(
        c.id,
      );
    });

    it('list filters by state and due window, with total', async () => {
      const all = await get('/charges?pageSize=100', tok.admin).expect(200);
      expect(all.body.total).toBe(all.body.items.length);
      const cancelled = await get('/charges?state=cancelada', tok.admin);
      expect(
        cancelled.body.items.every(
          (i: { state: string }) => i.state === 'cancelada',
        ),
      ).toBe(true);
      const window = await get(
        `/charges?dueFrom=${addDays(today, 5)}&dueTo=${addDays(today, 5)}&state=ativa`,
        tok.admin,
      );
      expect(window.body.total).toBeGreaterThanOrEqual(1);
      expect(
        window.body.items.every(
          (i: { title: { dueDate: string } }) =>
            i.title.dueDate === addDays(today, 5),
        ),
      ).toBe(true);
    });

    it('AC2: disabling cobranca makes issued links 404', async () => {
      const t = await mkTitle(ids.a, 9, 33);
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      await http()
        .get(`/public/charges/${tokenOf(c.link)}`)
        .expect(200);
      await setModule(ids.a, 'cobranca', false).expect(200);
      await http()
        .get(`/public/charges/${tokenOf(c.link)}`)
        .expect(404);
      await get('/charges', tok.admin).expect(403);
      await setModule(ids.a, 'cobranca', true).expect(200);
      await http()
        .get(`/public/charges/${tokenOf(c.link)}`)
        .expect(200);
    });

    it('AC14: public endpoint answers 429 once the per-IP window is exhausted', async () => {
      const statuses: number[] = [];
      for (let i = 0; i < 40; i++)
        statuses.push(
          (await http().get('/public/charges/does-not-exist-xxxxxxxxxxxx'))
            .status,
        );
      expect(statuses).toContain(429);
      expect(statuses[0]).toBe(404);
    });
  });
});
