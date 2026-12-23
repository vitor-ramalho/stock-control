import { randomUUID } from 'crypto';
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
const prevEnv = {
  mode: process.env.PAYMENT_PROVIDER_MODE,
  secret: process.env.PAYMENT_STUB_SECRET,
};
const SECRET = 'stub-test-secret';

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
    process.env.PAYMENT_PROVIDER_MODE = 'STUB';
    process.env.PAYMENT_STUB_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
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
    const restore = (k: string, v?: string) =>
      v === undefined ? delete process.env[k] : (process.env[k] = v);
    restore('PAYMENT_PROVIDER_MODE', prevEnv.mode);
    restore('PAYMENT_STUB_SECRET', prevEnv.secret);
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
        provider: 'STUB',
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
  });

  describe('B4 payments, fees, STUB webhook', () => {
    const payBody = (amount: number, key = randomUUID(), over = {}) => ({
      amount,
      paymentMethod: 'pix',
      idempotencyKey: key,
      ...over,
    });
    const payments = (titleId: string) =>
      ds.query(
        `SELECT amount::float AS amount, source, "externalRef" FROM financial_title_payments WHERE "titleId" = $1 AND "reversedAt" IS NULL ORDER BY "createdAt"`,
        [titleId],
      );
    const setFees = (feesEnabled: boolean) =>
      http()
        .put('/charges/settings')
        .set(bearer(tok.admin))
        .send(settingsBody({ feesEnabled }))
        .expect(200);

    it('AC15/16/18: partial pay changes the QR; full pay marks paga; replay is idempotent; overpay 422; paid 409', async () => {
      const t = await mkTitle(ids.a, 2, 300);
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      expect(brAmount(c.brCode)).toBe(300);
      await post(`/charges/${c.id}/payments`, tok.admin, payBody(400)).expect(
        422,
      );
      const key = randomUUID();
      const part = await post(
        `/charges/${c.id}/payments`,
        tok.admin,
        payBody(100, key),
      ).expect(201);
      expect(part.body).toMatchObject({
        principalPaid: 100,
        feesPaid: 0,
        alreadyApplied: false,
      });
      expect(part.body.charge.state).toBe('ativa');
      expect(part.body.charge.title.status).toBe('parcial');
      expect(brAmount(part.body.charge.brCode)).toBe(200);
      const replay = await post(
        `/charges/${c.id}/payments`,
        tok.admin,
        payBody(100, key),
      ).expect(201);
      expect(replay.body.alreadyApplied).toBe(true);
      expect(await payments(t.id)).toHaveLength(1);
      const full = await post(
        `/charges/${c.id}/payments`,
        tok.manager,
        payBody(200),
      ).expect(201);
      expect(full.body.charge.state).toBe('paga');
      expect(full.body.charge.brCode).toBeNull();
      const row = await ds.query(`SELECT status FROM charges WHERE id = $1`, [
        c.id,
      ]);
      expect(row[0].status).toBe('paga');
      const again = await post(
        `/charges/${c.id}/payments`,
        tok.admin,
        payBody(1),
      ).expect(409);
      expect(again.body.code).toBe('TITLE_NOT_OPEN');
      await post(`/charges/${c.id}/payments`, tok.cashier, payBody(1)).expect(
        403,
      );
      const pub = await http()
        .get(`/public/charges/${tokenOf(c.link)}`)
        .expect(200);
      expect(pub.body).toMatchObject({ state: 'paga', brCode: null });
    });

    it('AC22: late fees on the QR; paying balance+fees creates and settles a "Multa e juros" title', async () => {
      await setFees(true);
      const cust = await mkCustomer(ids.a, 'Bruno Alves', null);
      const t = await mkTitle(ids.a, -10, 100, cust, 'Conserto');
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      expect(c.fees).toEqual({
        fine: 2,
        interest: 0.33,
        total: 2.33,
        daysLate: 10,
      });
      expect(c.amountDue).toBe(102.33);
      expect(brAmount(c.brCode)).toBe(102.33);
      await post(
        `/charges/${c.id}/payments`,
        tok.admin,
        payBody(102.34),
      ).expect(422);
      const res = await post(
        `/charges/${c.id}/payments`,
        tok.admin,
        payBody(102.33),
      ).expect(201);
      expect(res.body).toMatchObject({ principalPaid: 100, feesPaid: 2.33 });
      expect(res.body.charge.state).toBe('paga');
      const fee = await ds.query(
        `SELECT t.id, t.status, t.amount::float AS amount, t.description, t."customerId", c.name AS cat
           FROM financial_titles t JOIN financial_categories c ON c.id = t."categoryId"
          WHERE t."tenantId" = $1 AND t.description LIKE 'Multa e juros%Conserto'`,
        [ids.a],
      );
      expect(fee).toHaveLength(1);
      expect(fee[0]).toMatchObject({
        status: 'pago',
        amount: 2.33,
        cat: 'Juros e multas recebidos',
        customerId: cust,
      });
      expect((await payments(t.id))[0].source).toBe('cobranca');
      await setFees(false);
    });

    it('fee replay with the same key creates no second fee title', async () => {
      await setFees(true);
      const t = await mkTitle(ids.a, -5, 50, null, 'Replay multa');
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      const key = randomUUID();
      const first = await post(
        `/charges/${c.id}/payments`,
        tok.admin,
        payBody(c.amountDue, key),
      ).expect(201);
      expect(first.body.feesPaid).toBeGreaterThan(0);
      const second = await post(
        `/charges/${c.id}/payments`,
        tok.admin,
        payBody(c.amountDue, key),
      ).expect(201);
      expect(second.body).toMatchObject({
        alreadyApplied: true,
        feesPaid: first.body.feesPaid,
      });
      const n = await ds.query(
        `SELECT count(*)::int AS n FROM financial_titles WHERE "tenantId" = $1 AND description LIKE 'Multa e juros%Replay multa'`,
        [ids.a],
      );
      expect(n[0].n).toBe(1);
      await setFees(false);
    });

    it('AC17: STUB webhook settles once on replay, 401 on bad secret, 404 on unknown txid/provider', async () => {
      const t = await mkTitle(ids.a, 1, 120);
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      const body = {
        eventId: `evt-${suffix}`,
        txid: c.txid,
        amount: 120,
        paidAt: new Date().toISOString(),
      };
      const hook = (provider: string, secret: string | null, b: object) => {
        const r = http().post(`/public/payments/webhook/${provider}`);
        return (secret ? r.set('x-stub-secret', secret) : r).send(b);
      };
      await hook('stub', 'wrong', body).expect(401);
      await hook('stub', null, body).expect(401);
      await hook('asaas', SECRET, body).expect(404);
      await hook('stub', SECRET, { ...body, txid: 'nope' }).expect(404);
      await hook('stub', SECRET, { ...body, amount: 'x' }).expect(400);
      expect((await hook('stub', SECRET, body).expect(200)).body).toEqual({
        ok: true,
      });
      await hook('stub', SECRET, body).expect(200);
      const p = await payments(t.id);
      expect(p).toHaveLength(1);
      expect(p[0]).toMatchObject({ amount: 120, source: 'cobranca' });
      const v = await get(`/charges/by-title/${t.id}`, tok.admin);
      expect(v.body.state).toBe('paga');
    });
  });

  describe('B5 reminders and overdue', () => {
    type Item = {
      chargeId: string;
      titleId: string;
      phone: string | null;
      waUrl: string | null;
    };
    type Group = { offset: number; kind: string; items: Item[] };
    const todayQueue = async (token = tok.cashier) =>
      (await get('/charges/reminders/today', token).expect(200)).body as {
        date: string;
        groups: Group[];
      };
    const find = (q: { groups: Group[] }, titleId: string) =>
      q.groups
        .flatMap((g) => g.items.map((i) => ({ ...i, g })))
        .find((i) => i.titleId === titleId);

    it('AC19/20: queue groups by offset, creates charges lazily once, wa.me link, POST removes the item', async () => {
      const ana = await mkCustomer(ids.a, 'Carla Dias', '31 98888-7777');
      const before = await mkTitle(ids.a, 3, 250, ana, 'Fila antes');
      const same = await mkTitle(ids.a, 0, 300, ana, 'Fila hoje');
      const late = await mkTitle(ids.a, -3, 180, ana, 'Fila atraso');
      const noPhone = await mkTitle(ids.a, 3, 120, null, 'Fila sem fone');
      const off = await mkTitle(ids.a, 1, 99, ana, 'Fora do offset');
      const q = await todayQueue();
      const cases: [string, number, string][] = [
        [before.id, -3, 'antes'],
        [same.id, 0, 'hoje'],
        [late.id, 3, 'atraso'],
      ];
      for (const [id, offset, kind] of cases) {
        const it = find(q, id)!;
        expect(it.g).toMatchObject({ offset, kind });
        expect(it.phone).toBe('5531988887777');
        expect(it.waUrl).toContain('https://wa.me/5531988887777?text=');
      }
      expect(decodeURIComponent(find(q, late.id)!.waUrl!)).toContain(
        'venceu em',
      );
      const np = find(q, noPhone.id)!;
      expect(np.phone).toBeNull();
      expect(np.waUrl).toBeNull();
      expect(find(q, off.id)).toBeUndefined();

      await todayQueue(tok.manager);
      const n = await ds.query(
        `SELECT count(*)::int AS n FROM charges WHERE "titleId" = $1`,
        [before.id],
      );
      expect(n[0].n).toBe(1);

      const item = find(q, before.id)!;
      const rec = await post(
        `/charges/${item.chargeId}/reminders`,
        tok.cashier,
        { offset: -3 },
      ).expect(201);
      expect(rec.body.id).toBeDefined();
      await post(`/charges/${item.chargeId}/reminders`, tok.manager, {
        offset: -3,
      }).expect(409);
      expect(find(await todayQueue(), before.id)).toBeUndefined();
      expect(find(await todayQueue(), same.id)).toBeDefined();
      await post(`/charges/${item.chargeId}/cancel`, tok.cashier).expect(403);
      await post(`/charges/${item.chargeId}/reminders`, tok.adminB, {
        offset: 0,
      }).expect(404);
    });

    it('AC21: overdue view groups per customer, fees to date, sorted by total desc', async () => {
      await http()
        .put('/charges/settings')
        .set(bearer(tok.admin))
        .send(settingsBody({ feesEnabled: true }))
        .expect(200);
      const x = await mkCustomer(ids.a, 'Eva Inadimplente', null);
      const y = await mkCustomer(ids.a, 'Diego Atrasado', null);
      const t10 = await mkTitle(ids.a, -10, 450, x, 'Atraso 10');
      await mkTitle(ids.a, -3, 180, x, 'Atraso 3');
      await mkTitle(ids.a, -1, 300, y, 'Atraso 1');
      const c = (await post('/charges', tok.admin, { titleId: t10.id })).body;
      const res = (await get('/charges/overdue', tok.manager).expect(200)).body;
      const names = res.customers.map((g: { name: string }) => g.name);
      const gx = res.customers.find(
        (g: { name: string }) => g.name === 'Eva Inadimplente',
      );
      const gy = res.customers.find(
        (g: { name: string }) => g.name === 'Diego Atrasado',
      );
      expect(gx.rows).toHaveLength(2);
      expect(names.indexOf('Eva Inadimplente')).toBeLessThan(
        names.indexOf('Diego Atrasado'),
      );
      const r10 = gx.rows.find(
        (r: { titleId: string }) => r.titleId === t10.id,
      );
      // 450: fine 9.00 + interest 450*1%*10/30 = 1.50
      expect(r10).toMatchObject({
        daysLate: 10,
        balance: 450,
        fine: 9,
        interest: 1.5,
        total: 460.5,
        chargeId: c.id,
      });
      expect(
        gx.rows.find((r: { titleId: string }) => r.titleId !== t10.id).chargeId,
      ).toBeNull();
      expect(gy.total).toBeGreaterThan(300);
      expect(res.kpis.oldestDaysLate).toBeGreaterThanOrEqual(10);
      expect(res.kpis.customers).toBeGreaterThanOrEqual(2);
      await get('/charges/overdue', tok.cashier).expect(403);
      await get('/charges/overdue', tok.adminB).expect(200);
    });
  });

  describe('correction pass', () => {
    const putSettings = (over: object) =>
      http()
        .put('/charges/settings')
        .set(bearer(tok.admin))
        .send(settingsBody(over))
        .expect(200);
    const pay = (id: string, amount: number, over: object = {}) =>
      post(`/charges/${id}/payments`, tok.admin, {
        amount,
        paymentMethod: 'pix',
        idempotencyKey: randomUUID(),
        ...over,
      });

    it('expired charge is persisted as expirada and replaced at D+45 (reminders and overdue keep working)', async () => {
      await putSettings({ reminderOffsets: [45] });
      const cust = await mkCustomer(ids.a, 'Fabio Antigo', '31 97777-1111');
      const t = await mkTitle(ids.a, -45, 80, cust, 'Fila D45');
      const old = (await post('/charges', tok.admin, { titleId: t.id })).body;
      await ds.query(
        `UPDATE charges SET "expiresAt" = now() - interval '1 day' WHERE id = $1`,
        [old.id],
      );
      const q = (await get('/charges/reminders/today', tok.cashier).expect(200))
        .body as {
        groups: { items: { titleId: string; chargeId: string }[] }[];
      };
      const item = q.groups
        .flatMap((g) => g.items)
        .find((i) => i.titleId === t.id);
      expect(item).toBeDefined();
      expect(item!.chargeId).not.toBe(old.id);
      const [o] = await ds.query(`SELECT status FROM charges WHERE id = $1`, [
        old.id,
      ]);
      expect(o.status).toBe('expirada');
      await http()
        .get(`/public/charges/${tokenOf(old.link)}`)
        .expect(410);
      const fresh = (await get(`/charges/by-title/${t.id}`, tok.admin)).body;
      expect(fresh.id).toBe(item!.chargeId);
      expect(fresh.state).toBe('ativa');
      await http()
        .get(`/public/charges/${tokenOf(fresh.link)}`)
        .expect(200);

      // overdue: expire again, the listed chargeId is a fresh working one
      await ds.query(
        `UPDATE charges SET "expiresAt" = now() - interval '1 day' WHERE id = $1`,
        [fresh.id],
      );
      const od = (await get('/charges/overdue', tok.admin).expect(200)).body;
      const row = od.customers
        .flatMap(
          (g: { rows: { titleId: string; chargeId: string }[] }) => g.rows,
        )
        .find((r: { titleId: string }) => r.titleId === t.id);
      expect(row.chargeId).not.toBe(fresh.id);
      expect(
        (await get(`/charges/by-title/${t.id}`, tok.admin)).body.state,
      ).toBe('ativa');
      await putSettings({});
    });

    it('fees are computed as of paidAt, not now', async () => {
      await putSettings({ feesEnabled: true });
      const t = await mkTitle(ids.a, -10, 100, null, 'Pago antes');
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      const paidAt = addDays(today, -5); // 5 days late: fine 2.00 + interest 0.17
      await pay(c.id, 102.33, { paidAt }).expect(422);
      const ok = await pay(c.id, 102.17, { paidAt }).expect(201);
      expect(ok.body).toMatchObject({ principalPaid: 100, feesPaid: 2.17 });
      await putSettings({});
    });

    it('cobranca payments never write a cash entry, even in cash with an open register', async () => {
      await setModule(ids.a, 'caixa', true).expect(200);
      await post('/cash/open', tok.admin, { initialBalance: 0 }).expect(201);
      const t = await mkTitle(ids.a, 2, 55, null, 'Sem caixa');
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      await pay(c.id, 55, { paymentMethod: 'cash' }).expect(201);
      const [n] = await ds.query(
        `SELECT count(*)::int AS n FROM financial_entries WHERE "titleId" = $1`,
        [t.id],
      );
      expect(n.n).toBe(0);
      await post('/cash/close', tok.admin, { finalBalance: 0 }).expect(201);
    });

    it('concurrent same-key payments: all 201, exactly one applies (with fees too)', async () => {
      await putSettings({ feesEnabled: true });
      const t = await mkTitle(ids.a, -10, 100, null, 'Paralelo');
      const c = (await post('/charges', tok.admin, { titleId: t.id })).body;
      const key = randomUUID();
      const rs = await Promise.all(
        Array.from({ length: 5 }, () =>
          pay(c.id, 102.33, { idempotencyKey: key }),
        ),
      );
      expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(rs.filter((r) => !r.body.alreadyApplied)).toHaveLength(1);
      const [n] = await ds.query(
        `SELECT count(*)::int AS n FROM financial_titles WHERE "tenantId" = $1 AND description LIKE 'Multa e juros%Paralelo'`,
        [ids.a],
      );
      expect(n.n).toBe(1);
      await putSettings({});
    });

    it('"Juros e multas recebidos" is a seeded system category; interestPctMonth caps at 1', async () => {
      const [cat] = await ds.query(
        `SELECT "isSystem" FROM financial_categories WHERE "tenantId" = $1 AND name = 'Juros e multas recebidos'`,
        [ids.a],
      );
      expect(cat.isSystem).toBe(true);
      await http()
        .put('/charges/settings')
        .set(bearer(tok.admin))
        .send(settingsBody({ interestPctMonth: 1.01 }))
        .expect(400);
    });

    it('overdue KPIs come from SQL over all titles and match the per-title list', async () => {
      await putSettings({
        feesEnabled: true,
        finePct: 1.5,
        interestPctMonth: 0.75,
      });
      for (const [d, a] of [
        [-7, 33.33],
        [-19, 1234.56],
        [-2, 0.99],
      ] as const)
        await mkTitle(ids.a, d, a, null, `Odd ${d}`);
      const res = (await get('/charges/overdue', tok.admin).expect(200)).body;
      const sum = res.customers.reduce(
        (s: number, g: { total: number }) => s + Math.round(g.total * 100),
        0,
      );
      expect(res.truncated).toBe(false);
      expect(Math.round(res.kpis.totalOverdue * 100)).toBe(sum);
      await putSettings({});
    });
  });

  describe('public rate limit', () => {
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
