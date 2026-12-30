import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { LoyaltyService } from '../src/modules/loyalty/loyalty.service';
import { GoogleWalletService } from '../src/modules/loyalty/google-wallet.service';
import { ApplePassService } from '../src/modules/loyalty/apple-pass.service';
import { WalletOutboxWorker } from '../src/modules/loyalty/wallet-outbox.worker';
import { enableInternalAdmin, IA, iaAuth } from './internal-admin-auth';
import { sign } from '../src/modules/integrations/signature';
import { LoyaltyLedgerService } from '../src/modules/loyalty/loyalty-ledger.service';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
jest.setTimeout(30_000);

describe('Fidelidade E2E (etapa 1: dados, regras, acesso)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let loyalty: LoyaltyService;
  const suffix = Date.now().toString(36);
  const slugs = {
    a: `fid-a-${suffix}`,
    b: `fid-b-${suffix}`,
    p: `fid-p-${suffix}`,
    c: `fid-c-${suffix}`,
    i: `fid-i-${suffix}`,
  };
  const ids: Record<string, string> = {};
  const tok: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  let anaBrowser: ReturnType<typeof request.agent>;
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  const PROGRAM = {
    name: 'Clube do Pão',
    color: '#aa3300',
    ruleType: 'per_visit',
    goal: 3,
    rewardDescription: 'Um café grátis',
    redeemMode: 'reset',
  };

  async function mkTenant(slug: string, modules: string[], isActive = true) {
    const [row] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$2,$3) RETURNING id`,
      [slug, slug, isActive],
    );
    for (const m of modules) {
      await ds.query(
        `INSERT INTO tenant_modules ("tenantId", module, enabled) VALUES ($1,$2,true)`,
        [row.id, m],
      );
    }
    return row.id as string;
  }
  async function login(tenantId: string, slug: string, role: string) {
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
  const credit = (t: string, cardId: string, requestId = randomUUID()) =>
    http()
      .post(`/loyalty/cards/${cardId}/credit`)
      .set(as(t))
      .send({ requestId });
  const enroll = (slug: string, phone: string, name = 'Maria') =>
    loyalty.enroll(slug, { name, phone, consent: true });
  const points = async (cardId: string) =>
    (
      await ds.query(`SELECT points FROM loyalty_cards WHERE id = $1`, [cardId])
    )[0].points as number;

  beforeAll(async () => {
    enableInternalAdmin();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    ds = app.get(DataSource);
    loyalty = app.get(LoyaltyService);
    ids.a = await mkTenant(slugs.a, ['fidelidade']);
    ids.b = await mkTenant(slugs.b, ['fidelidade']);
    tok.a = await login(ids.a, slugs.a, 'admin');
    tok.aCashier = await login(ids.a, slugs.a, 'cashier');
    tok.b = await login(ids.b, slugs.b, 'admin');
  });

  afterAll(async () => {
    const t = Object.values(ids);
    await ds.query(
      `DELETE FROM backoffice_audit_log WHERE "tenantId" = ANY($1)`,
      [t],
    );
    for (const table of [
      'financial_entries',
      'sale_items',
      'sales',
      'customers',
      'stock_movements',
      'cash_registers',
      'products',
      'integration_keys',
      'users',
    ]) {
      await ds.query(`DELETE FROM ${table} WHERE "tenantId" = ANY($1)`, [t]);
    }
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [t]);
    await app.close();
  });

  it('Q3: approving with the seeded "fidelidade" plan yields a Fidelidade-only tenant', async () => {
    ids.p = await mkTenant(slugs.p, [], false);
    const [plan] = await ds.query(
      `SELECT id, modules FROM plans WHERE slug = 'fidelidade'`,
    );
    expect(plan.modules).toEqual(['fidelidade']);
    await http()
      .post(`${IA}/tenants/${ids.p}/approve`)
      .set(iaAuth)
      .send({ planId: plan.id })
      .expect(200);
    const mods = await http()
      .get(`${IA}/tenants/${ids.p}/modules`)
      .set(iaAuth)
      .expect(200);
    expect(
      mods.body
        .filter((m: { enabled: boolean }) => m.enabled)
        .map((m: { module: string }) => m.module),
    ).toEqual(['fidelidade']);
  });

  it('program: cashier cannot configure; admin saves; https-only logo; per_amount needs X', async () => {
    await http()
      .put('/loyalty/program')
      .set(as(tok.aCashier))
      .send(PROGRAM)
      .expect(403);
    await http()
      .put('/loyalty/program')
      .set(as(tok.a))
      .send({ ...PROGRAM, logoUrl: 'http://x.test/l.png' })
      .expect(400);
    await http()
      .put('/loyalty/program')
      .set(as(tok.a))
      .send({ ...PROGRAM, ruleType: 'per_amount' })
      .expect(400);
    await http()
      .put('/loyalty/program')
      .set(as(tok.a))
      .send({ ...PROGRAM, logoUrl: 'https://x.test/l.png' })
      .expect(200);
    const got = await http()
      .get('/loyalty/program')
      .set(as(tok.aCashier))
      .expect(200);
    expect(got.body.program).toMatchObject({
      name: 'Clube do Pão',
      goal: 3,
      radiusM: 100,
    });
  });

  it('enroll: invalid phone 400; same phone returns the same card; same phone in another tenant is another card', async () => {
    await expect(enroll(slugs.a, '3133334444')).rejects.toMatchObject({
      status: 400,
    });
    const first = await enroll(slugs.a, '(31) 99999-0001');
    const again = await enroll(slugs.a, '+55 31 99999-0001');
    expect(first.created).toBe(true);
    expect(again).toMatchObject({
      created: false,
      card: { id: first.card.id },
    });
    expect(first.card.authToken).toMatch(/^[A-Za-z0-9_-]{43}$/); // 256 bits
    await expect(enroll(slugs.b, '31999990001')).rejects.toMatchObject({
      status: 404,
    }); // b has no program yet
    await http()
      .put('/loyalty/program')
      .set(as(tok.b))
      .send(PROGRAM)
      .expect(200);
    const inB = await enroll(slugs.b, '31999990001');
    expect(inB.card.id).not.toBe(first.card.id);
    ids.cardA = first.card.id;
    ids.cardB = inB.card.id;
  });

  it('manual credit: rule applies, same requestId credits once (also in parallel)', async () => {
    const requestId = randomUUID();
    const [r1, r2] = await Promise.all([
      credit(tok.aCashier, ids.cardA, requestId),
      credit(tok.aCashier, ids.cardA, requestId),
    ]);
    expect([r1.body.status, r2.body.status].sort()).toEqual([
      'credited',
      'duplicate',
    ]);
    expect(await points(ids.cardA)).toBe(1);
    const hist = await http()
      .get(`/loyalty/cards/${ids.cardA}/movements`)
      .set(as(tok.a))
      .expect(200);
    expect(hist.body).toHaveLength(1);
    expect(hist.body[0]).toMatchObject({
      kind: 'credit',
      origin: 'manual',
      points: 1,
      balanceAfter: 1,
    });
  });

  it('multi-tenancy: tenant B cannot see or credit tenant A cards', async () => {
    await http().get(`/loyalty/cards/${ids.cardA}`).set(as(tok.b)).expect(404);
    await credit(tok.b, ids.cardA).expect(409);
    const found = await http()
      .get('/loyalty/cards?q=99999-0001')
      .set(as(tok.b))
      .expect(200);
    expect(found.body.map((c: { id: string }) => c.id)).toEqual([ids.cardB]);
    expect(await points(ids.cardA)).toBe(1);
  });

  it('undo: reverses the last manual credit once; then 409', async () => {
    await credit(tok.aCashier, ids.cardA).expect(200);
    expect(await points(ids.cardA)).toBe(2);
    const u = await http()
      .post(`/loyalty/cards/${ids.cardA}/undo`)
      .set(as(tok.aCashier))
      .expect(200);
    expect(u.body).toMatchObject({ status: 'reversed', points: 1 });
    await http()
      .post(`/loyalty/cards/${ids.cardA}/undo`)
      .set(as(tok.aCashier))
      .expect(409);
  });

  it('undo outside the 15 min window is 409', async () => {
    await credit(tok.aCashier, ids.cardA).expect(200);
    await ds.query(
      `UPDATE loyalty_movements SET "createdAt" = now() - interval '16 minutes' WHERE "cardId" = $1 AND kind = 'credit'`,
      [ids.cardA],
    );
    await http()
      .post(`/loyalty/cards/${ids.cardA}/undo`)
      .set(as(tok.aCashier))
      .expect(409);
    expect(await points(ids.cardA)).toBe(2);
  });

  it('redeem: 409 GOAL_NOT_REACHED below goal; reset zeroes; retry is duplicate', async () => {
    const no = await http()
      .post(`/loyalty/cards/${ids.cardA}/redeem`)
      .set(as(tok.aCashier))
      .send({ requestId: randomUUID() })
      .expect(409);
    expect(no.body.code ?? no.body.message).toBeDefined();
    await credit(tok.aCashier, ids.cardA).expect(200);
    await credit(tok.aCashier, ids.cardA).expect(200); // 4 ≥ goal 3
    const requestId = randomUUID();
    const r = await http()
      .post(`/loyalty/cards/${ids.cardA}/redeem`)
      .set(as(tok.aCashier))
      .send({ requestId })
      .expect(200);
    expect(r.body).toMatchObject({ status: 'redeemed', points: 0 });
    const again = await http()
      .post(`/loyalty/cards/${ids.cardA}/redeem`)
      .set(as(tok.aCashier))
      .send({ requestId })
      .expect(200);
    expect(again.body.status).toBe('duplicate');
    const m = await http().get('/loyalty/metrics').set(as(tok.a)).expect(200);
    expect(m.body).toMatchObject({
      cardsIssued: 1,
      cardsActive30d: 1,
      rewardsRedeemed: 1,
    });
  });

  it('redeem subtract mode takes only the goal', async () => {
    await http()
      .put('/loyalty/program')
      .set(as(tok.b))
      .send({ ...PROGRAM, redeemMode: 'subtract' })
      .expect(200);
    for (let i = 0; i < 4; i++) await credit(tok.b, ids.cardB).expect(200);
    const r = await http()
      .post(`/loyalty/cards/${ids.cardB}/redeem`)
      .set(as(tok.b))
      .send({ requestId: randomUUID() })
      .expect(200);
    expect(r.body.points).toBe(1);
  });

  it('adjust: needs a reason, is manager-only, never goes negative', async () => {
    const url = `/loyalty/cards/${ids.cardB}/adjust`;
    await http()
      .post(url)
      .set(as(tok.b))
      .send({ requestId: randomUUID(), points: 2 })
      .expect(400);
    await http()
      .post(url)
      .set(as(tok.b))
      .send({
        requestId: randomUUID(),
        points: -5,
        reason: 'erro de digitação',
      })
      .expect(400);
    const ok = await http()
      .post(url)
      .set(as(tok.b))
      .send({
        requestId: randomUUID(),
        points: -1,
        reason: 'erro de digitação',
      })
      .expect(200);
    expect(ok.body).toMatchObject({ status: 'adjusted', points: 0 });
    await http()
      .post(`/loyalty/cards/${ids.cardA}/adjust`)
      .set(as(tok.aCashier))
      .send({ requestId: randomUUID(), points: 1, reason: 'teste' })
      .expect(403);
  });

  it('module off: panel 403 MODULE_DISABLED, enrollment refused; back on: points and history intact', async () => {
    const before = await points(ids.cardA);
    await http()
      .put(`${IA}/tenants/${ids.a}/modules/fidelidade`)
      .set(iaAuth)
      .send({ enabled: false })
      .expect(200);
    const off = await http().get('/loyalty/program').set(as(tok.a)).expect(403);
    expect(off.body.code).toBe('MODULE_DISABLED');
    await credit(tok.a, ids.cardA).expect(403);
    await expect(enroll(slugs.a, '31999990009')).rejects.toMatchObject({
      status: 403,
    });
    await http()
      .put(`${IA}/tenants/${ids.a}/modules/fidelidade`)
      .set(iaAuth)
      .send({ enabled: true })
      .expect(200);
    expect(await points(ids.cardA)).toBe(before);
    const hist = await http()
      .get(`/loyalty/cards/${ids.cardA}/movements`)
      .set(as(tok.a))
      .expect(200);
    expect(hist.body.length).toBeGreaterThan(5);
  });

  it('suspended tenant: the ledger refuses credits (TENANT_INACTIVE)', async () => {
    await ds.query(`UPDATE tenants SET "isActive" = false WHERE id = $1`, [
      ids.b,
    ]);
    await expect(enroll(slugs.b, '31999990002')).rejects.toMatchObject({
      response: { code: 'TENANT_INACTIVE' },
    });
    await ds.query(`UPDATE tenants SET "isActive" = true WHERE id = $1`, [
      ids.b,
    ]);
  });

  it('LGPD delete: anonymizes name and phone; re-enrolling the phone creates a new card; metrics keep counting', async () => {
    await http()
      .delete(`/loyalty/cards/${ids.cardA}`)
      .set(as(tok.aCashier))
      .expect(403);
    await http()
      .delete(`/loyalty/cards/${ids.cardA}`)
      .set(as(tok.a))
      .expect(200);
    const [row] = await ds.query(
      `SELECT "customerName", "phoneE164", status FROM loyalty_cards WHERE id = $1`,
      [ids.cardA],
    );
    expect(row).toEqual({
      customerName: null,
      phoneE164: null,
      status: 'deleted',
    });
    await http().get(`/loyalty/cards/${ids.cardA}`).set(as(tok.a)).expect(404);
    const again = await enroll(slugs.a, '31999990001');
    expect(again.created).toBe(true);
    expect(again.card.id).not.toBe(ids.cardA);
    const m = await http().get('/loyalty/metrics').set(as(tok.a)).expect(200);
    expect(m.body).toMatchObject({ cardsIssued: 2, rewardsRedeemed: 1 });
  });

  describe('public enrollment and web card (etapa 3)', () => {
    const pub = `/public/loyalty`;

    it('stamp image: public PNG, cacheable; bad params 400', async () => {
      const ok = await http().get(`${pub}/stamps/7/3.png?c=aa3300`).expect(200);
      expect(ok.headers['content-type']).toBe('image/png');
      expect(ok.headers['cache-control']).toBe(
        'public, max-age=31536000, immutable',
      );
      expect(ok.body.subarray(1, 4).toString()).toBe('PNG');
      for (const bad of [
        '13/1.png?c=aa3300',
        '0/0.png?c=aa3300',
        '7/8.png?c=aa3300',
        '7/x.png?c=aa3300',
        '7/3.png?c=red',
        '7/3.png',
      ]) {
        await http().get(`${pub}/stamps/${bad}`).expect(400);
      }
    });

    it('program view: unknown slug 404; configured → available; module off → unavailable', async () => {
      await http().get(`${pub}/nao-existe-${suffix}`).expect(404);
      const ok = await http().get(`${pub}/${slugs.a}`).expect(200);
      expect(ok.headers['cache-control']).toBe('no-store');
      expect(ok.body).toMatchObject({
        available: true,
        program: {
          name: 'Clube do Pão',
          ruleText: '1 ponto por compra ou atendimento',
        },
      });
      await http()
        .put(`${IA}/tenants/${ids.a}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: false })
        .expect(200);
      const off = await http().get(`${pub}/${slugs.a}`).expect(200);
      expect(off.body).toEqual({ available: false, tenantName: slugs.a });
      const refused = await http()
        .post(`${pub}/${slugs.a}/enroll`)
        .send({ name: 'Ana', phone: '31988887777', consent: true })
        .expect(403);
      expect(refused.body.code).toBe('MODULE_DISABLED');
      await http()
        .put(`${IA}/tenants/${ids.a}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: true })
        .expect(200);
    });

    it('enroll: consent and a valid mobile are required; same phone from another browser gets the minimal view only', async () => {
      await http()
        .post(`${pub}/${slugs.a}/enroll`)
        .send({ name: 'Ana', phone: '31988887777', consent: false })
        .expect(400);
      await http()
        .post(`${pub}/${slugs.a}/enroll`)
        .send({ name: 'Ana', phone: '3133334444', consent: true })
        .expect(400);
      anaBrowser = request.agent(app.getHttpServer());
      const r1 = await anaBrowser
        .post(`${pub}/${slugs.a}/enroll`)
        .send({ name: 'Ana Lima', phone: '31988887777', consent: true })
        .expect(200);
      expect(r1.body.created).toBe(true);
      const cookie = String(r1.headers['set-cookie']);
      expect(cookie).toContain(`lfc_${slugs.a}=${r1.body.token}`);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      // The enrolling browser (cookie) gets its token back.
      const own = await anaBrowser
        .post(`${pub}/${slugs.a}/enroll`)
        .send({ name: 'Ana', phone: '(31) 98888-7777', consent: true })
        .expect(200);
      expect(own.body).toEqual({ token: r1.body.token, created: false });
      // Ômega: anyone else typing Ana's phone sees initial + points, never the token, and gets no cookie.
      const r2 = await http()
        .post(`${pub}/${slugs.a}/enroll`)
        .send({ name: 'Outra', phone: '(31) 98888-7777', consent: true })
        .expect(200);
      expect(r2.body).toEqual({
        created: false,
        minimal: {
          initial: 'A.',
          points: 0,
          goal: 3,
          progressText: '0/3 — faltam 3 pro prêmio',
        },
        wallet: { google: null },
      });
      expect(r2.headers['set-cookie']).toBeUndefined();
      expect(JSON.stringify(r2.body)).not.toContain(r1.body.token);
      tokens.ana = r1.body.token;
    });

    it('web card: first name, masked phone, progress, no Wallet link without Google env; wrong tenant 404', async () => {
      const r = await http()
        .get(`${pub}/${slugs.a}/cards/${tokens.ana}`)
        .expect(200);
      expect(r.body).toMatchObject({
        available: true,
        card: {
          firstName: 'Ana',
          phoneMasked: '(31) 9••••-7777',
          points: 0,
          goal: 3,
          progressText: '0/3 — faltam 3 pro prêmio',
        },
        wallet: { google: null, apple: null },
        canManage: false, // the link alone, without the card cookie
      });
      expect(JSON.stringify(r.body)).not.toContain('98888');
      const mine = await anaBrowser
        .get(`${pub}/${slugs.a}/cards/${tokens.ana}`)
        .expect(200);
      expect(mine.body.canManage).toBe(true);
      const me = await anaBrowser.get(`${pub}/${slugs.a}/me`).expect(200);
      expect(me.body).toMatchObject({
        canManage: true,
        card: { firstName: 'Ana' },
      });
      await http().get(`${pub}/${slugs.a}/me`).expect(404);
      await http().get(`${pub}/${slugs.b}/cards/${tokens.ana}`).expect(404);
      await http()
        .get(`${pub}/${slugs.a}/cards/${'x'.repeat(43)}`)
        .expect(404);
    });

    it('LGPD delete from the web card: only with the card cookie; link dies; re-enrolling makes a new card', async () => {
      // Ômega: re-enrollment without the cookie must not allow deleting someone else's card.
      const refused = await http()
        .delete(`${pub}/${slugs.a}/cards/${tokens.ana}`)
        .expect(403);
      expect(refused.body.code).toBe('COOKIE_REQUIRED');
      await anaBrowser
        .delete(`${pub}/${slugs.a}/cards/${tokens.ana}`)
        .expect(200);
      await http().get(`${pub}/${slugs.a}/cards/${tokens.ana}`).expect(404);
      const again = await http()
        .post(`${pub}/${slugs.a}/enroll`)
        .send({ name: 'Ana', phone: '31988887777', consent: true })
        .expect(200);
      expect(again.body.created).toBe(true);
      expect(again.body.token).not.toBe(tokens.ana);
    });

    it('enroll is rate limited per IP (10/min)', async () => {
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) {
        codes.push(
          (
            await http()
              .post(`${pub}/${slugs.b}/enroll`)
              .send({ name: 'Xu', phone: `3197777000${i}`, consent: true })
          ).status,
        );
      }
      expect(codes).toContain(429);
    });
  });

  describe('Apple PassKit Web Service (etapa 4)', () => {
    const PT = 'pass.test.softv';
    let serial: string;
    let token: string;
    let auth: { Authorization: string };
    const dev = 'device-lib-1';
    const pk = '/passkit/v1';

    beforeAll(async () => {
      const r = await enroll(slugs.b, '31966660001', 'Joana');
      [{ serial }] = await ds.query(
        `SELECT serial FROM loyalty_cards WHERE id = $1`,
        [r.card.id],
      );
      token = r.card.authToken;
      auth = { Authorization: `ApplePass ${token}` };
    });
    afterEach(() => delete process.env.LOYALTY_APPLE_ENABLED);

    it('is 404 while LOYALTY_APPLE_ENABLED is off; the web card offers no Apple link', async () => {
      await http().get(`${pk}/passes/${PT}/${serial}`).set(auth).expect(404);
      const card = await http()
        .get(`/public/loyalty/${slugs.b}/cards/${token}`)
        .expect(200);
      expect(card.body.wallet.apple).toBeNull();
    });

    describe('enabled (self-signed test certificate)', () => {
      beforeEach(() => {
        const forge = require('node-forge'); // eslint-disable-line
        const keys = forge.pki.rsa.generateKeyPair(1024);
        const cert = forge.pki.createCertificate();
        cert.publicKey = keys.publicKey;
        cert.serialNumber = '01';
        cert.validity.notAfter = new Date(Date.now() + 86_400_000);
        cert.setSubject([{ name: 'commonName', value: 'test' }]);
        cert.setIssuer([{ name: 'commonName', value: 'test' }]);
        cert.sign(keys.privateKey, forge.md.sha256.create());
        const certPem = forge.pki.certificateToPem(cert);
        Object.assign(process.env, {
          LOYALTY_APPLE_ENABLED: 'true',
          LOYALTY_APPLE_PASS_TYPE_ID: PT,
          LOYALTY_APPLE_TEAM_ID: 'TEAM123456',
          LOYALTY_APPLE_CERT_PEM: certPem,
          LOYALTY_APPLE_KEY_PEM: forge.pki.privateKeyToPem(keys.privateKey),
          LOYALTY_APPLE_WWDR_PEM: certPem,
          LOYALTY_PUBLIC_API_URL: 'https://caixa.softv.test/api',
        });
      });

      it('register: 401 bad token, 201 new, 200 again; list updated serials; 204 when none newer', async () => {
        const url = `${pk}/devices/${dev}/registrations/${PT}/${serial}`;
        await http()
          .post(url)
          .set({ Authorization: 'ApplePass wrong' })
          .send({ pushToken: 'ab'.repeat(32) })
          .expect(401);
        await http()
          .post(url)
          .set(auth)
          .send({ pushToken: 'ab'.repeat(32) })
          .expect(201);
        await http()
          .post(url)
          .set(auth)
          .send({ pushToken: 'cd'.repeat(32) })
          .expect(200);
        const list = await http()
          .get(`${pk}/devices/${dev}/registrations/${PT}`)
          .expect(200);
        expect(list.body.serialNumbers).toEqual([serial]);
        await http()
          .get(
            `${pk}/devices/${dev}/registrations/${PT}?passesUpdatedSince=${list.body.lastUpdated}`,
          )
          .expect(204);
      });

      it('pass: signed pkpass with Last-Modified; 304 with If-Modified-Since; a credit makes it newer', async () => {
        const url = `${pk}/passes/${PT}/${serial}`;
        const r = await http()
          .get(url)
          .set(auth)
          .buffer(true)
          .parse((res, cb) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => cb(null, Buffer.concat(chunks)));
          })
          .expect(200);
        expect(r.headers['content-type']).toBe('application/vnd.apple.pkpass');
        expect((r.body as Buffer).readUInt32LE(0)).toBe(0x04034b50);
        await http()
          .get(url)
          .set({ ...auth, 'If-Modified-Since': r.headers['last-modified'] })
          .expect(304);
        const list = await http()
          .get(`${pk}/devices/${dev}/registrations/${PT}`)
          .expect(200);
        await new Promise((res) => setTimeout(res, 5));
        const [card] = await ds.query(
          `SELECT id FROM loyalty_cards WHERE serial = $1`,
          [serial],
        );
        await credit(tok.b, card.id).expect(200);
        const after = await http()
          .get(
            `${pk}/devices/${dev}/registrations/${PT}?passesUpdatedSince=${list.body.lastUpdated}`,
          )
          .expect(200);
        expect(after.body.serialNumbers).toEqual([serial]);
        const web = await http()
          .get(`/public/loyalty/${slugs.b}/cards/${token}`)
          .expect(200);
        expect(web.body.wallet.apple).toBe(
          `https://caixa.softv.test/api/public/loyalty/${slugs.b}/cards/${token}/pass.pkpass`,
        );
      });

      it('unregister and log', async () => {
        await http()
          .delete(`${pk}/devices/${dev}/registrations/${PT}/${serial}`)
          .set(auth)
          .expect(200);
        await http()
          .get(`${pk}/devices/${dev}/registrations/${PT}`)
          .expect(204);
        await http()
          .post(`${pk}/log`)
          .send({ logs: ['x'] })
          .expect(200);
      });
    });
  });

  describe('Wallet outbox worker (etapa 5)', () => {
    let worker: WalletOutboxWorker;
    let google: GoogleWalletService;
    let apple: ApplePassService;
    const row = async () =>
      (
        await ds.query(
          `SELECT attempts, "lastError", "doneAt", "nextAt" > now() + interval '20 seconds' AS later
           FROM loyalty_wallet_outbox WHERE "cardId" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
          [ids.cardB],
        )
      )[0];
    beforeAll(() => {
      worker = app.get(WalletOutboxWorker);
      google = app.get(GoogleWalletService);
      apple = app.get(ApplePassService);
    });
    beforeEach(async () => {
      // Only tenant B's row is due, so other suites' rows don't interfere.
      await ds.query(
        `UPDATE loyalty_wallet_outbox SET "doneAt" = now() WHERE "doneAt" IS NULL`,
      );
      await credit(tok.b, ids.cardB).expect(200);
    });
    afterEach(() => jest.restoreAllMocks());

    it('pushes the current state to Google and APNs, then marks done', async () => {
      const sync = jest.spyOn(google, 'sync').mockResolvedValue('patched');
      jest
        .spyOn(apple, 'config', 'get')
        .mockReturnValue({ passTypeId: 'p' } as never);
      await ds.query(
        `INSERT INTO loyalty_apple_devices ("tenantId","cardId","deviceLibraryId","pushToken") VALUES ($1,$2,'d1','aa'),($1,$2,'d2','bb')`,
        [ids.b, ids.cardB],
      );
      const push = jest
        .spyOn(apple, 'push')
        .mockResolvedValue({ sent: 1, gone: ['bb'] });
      expect(await worker.processDue()).toBe(1);
      expect(sync).toHaveBeenCalledWith(
        expect.objectContaining({
          card: expect.objectContaining({
            id: ids.cardB,
            points: await points(ids.cardB),
          }),
        }),
      );
      expect(push.mock.calls[0][0].sort()).toEqual(['aa', 'bb']);
      expect((await row()).doneAt).not.toBeNull();
      const left = await ds.query(
        `SELECT "pushToken" FROM loyalty_apple_devices WHERE "cardId" = $1`,
        [ids.cardB],
      );
      expect(left).toEqual([{ pushToken: 'aa' }]); // APNs 410 → registration dropped
    });

    it('a Wallet failure never touches the credit: retried with backoff', async () => {
      jest
        .spyOn(google, 'sync')
        .mockRejectedValue(new Error('Google PATCH 503'));
      const before = await points(ids.cardB);
      await worker.processDue();
      expect(await row()).toMatchObject({
        attempts: 1,
        lastError: 'Google PATCH 503',
        doneAt: null,
        later: true,
      });
      expect(await points(ids.cardB)).toBe(before);
      expect(await worker.processDue()).toBe(0); // not due yet
    });

    it('a newer movement during the push is not lost', async () => {
      jest.spyOn(google, 'sync').mockImplementation(async () => {
        await credit(tok.b, ids.cardB).expect(200); // re-arms the same pending row
        return 'patched';
      });
      await worker.processDue();
      expect((await row()).doneAt).toBeNull();
      jest.spyOn(google, 'sync').mockResolvedValue('patched');
      expect(await worker.processDue()).toBe(1);
      expect((await row()).doneAt).not.toBeNull();
    });

    it('module off: nothing is pushed, the row waits (decision 4)', async () => {
      const sync = jest.spyOn(google, 'sync').mockResolvedValue('patched');
      await http()
        .put(`${IA}/tenants/${ids.b}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: false })
        .expect(200);
      await worker.processDue();
      expect(sync).not.toHaveBeenCalled();
      expect(await row()).toMatchObject({
        doneAt: null,
        attempts: 0,
        later: true,
      });
      await http()
        .put(`${IA}/tenants/${ids.b}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: true })
        .expect(200);
    });
  });

  describe('PDV hooks (etapa 7)', () => {
    let productId: string;
    const as2 = () => as(tok.c);
    const checkout = (customerId?: string, total = 25) =>
      http()
        .post('/pos/checkout')
        .set(as2())
        .send({
          items: [{ productId, quantity: total / 12.5, unitPrice: 12.5 }],
          paymentMethod: 'pix',
          total,
          ...(customerId ? { customerId } : {}),
        });
    const customer = async (phone: string | null) =>
      (
        await http()
          .post('/customers')
          .set(as2())
          .send({ name: 'Cli', ...(phone ? { phone } : {}) })
          .expect(201)
      ).body.id as string;

    beforeAll(async () => {
      ids.c = await mkTenant(slugs.c, [
        'pdv',
        'caixa',
        'estoque',
        'fidelidade',
      ]);
      tok.c = await login(ids.c, slugs.c, 'admin');
      await http()
        .put('/loyalty/program')
        .set(as2())
        .send({
          ...PROGRAM,
          ruleType: 'per_amount',
          amountPerPointCents: 1000,
          goal: 10,
        })
        .expect(200);
      await http()
        .post('/cash/open')
        .set(as2())
        .send({ initialBalance: 0 })
        .expect(201);
      productId = (
        await http()
          .post('/products')
          .set(as2())
          .send({ name: 'Bolo', sku: `B-${suffix}`, price: 12.5, cost: 5 })
          .expect(201)
      ).body.id;
      await http()
        .post('/stock/in')
        .set(as2())
        .send({ productId, quantity: 100, origin: 'F' })
        .expect(201);
      const r = await enroll(slugs.c, '31955550001', 'Carla');
      ids.cardC = r.card.id;
    });

    it('sale with a carded customer credits floor(total / X) as origin caixa; cancel reverses', async () => {
      const cust = await customer('(31) 95555-0001');
      const sale = await checkout(cust, 25).expect(201);
      expect(await points(ids.cardC)).toBe(2);
      const [mv] = await ds.query(
        `SELECT origin, "sourceRef", points FROM loyalty_movements WHERE "cardId" = $1 AND kind = 'credit'`,
        [ids.cardC],
      );
      expect(mv).toEqual({
        origin: 'caixa',
        sourceRef: `caixa:sale:${sale.body.saleId}`,
        points: 2,
      });
      await http()
        .post(`/sales/${sale.body.saleId}/cancel`)
        .set(as2())
        .send({})
        .expect(200);
      expect(await points(ids.cardC)).toBe(0);
      const hist = await http()
        .get(`/loyalty/cards/${ids.cardC}/movements`)
        .set(as2())
        .expect(200);
      expect(hist.body[0]).toMatchObject({
        kind: 'reversal',
        origin: 'caixa',
        points: -2,
      });
    });

    it('no customer, no phone or no card: the sale passes and nothing is credited (NO_CARD)', async () => {
      await checkout(undefined).expect(201);
      await checkout(await customer(null)).expect(201);
      await checkout(await customer('31944440000')).expect(201);
      expect(await points(ids.cardC)).toBe(0);
    });

    it('a loyalty failure never fails the sale or the cancellation', async () => {
      const ledger = app.get(LoyaltyLedgerService);
      const c1 = jest
        .spyOn(ledger, 'credit')
        .mockRejectedValue(new Error('db down'));
      const r1 = jest
        .spyOn(ledger, 'reverse')
        .mockRejectedValue(new Error('db down'));
      const sale = await checkout(await customer('31955550001')).expect(201);
      await http()
        .post(`/sales/${sale.body.saleId}/cancel`)
        .set(as2())
        .send({})
        .expect(200);
      expect(c1).toHaveBeenCalled();
      expect(r1).toHaveBeenCalled();
      c1.mockRestore();
      r1.mockRestore();
    });

    it('module off: the sale passes and nothing is credited', async () => {
      await http()
        .put(`${IA}/tenants/${ids.c}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: false })
        .expect(200);
      await checkout(await customer('31955550001')).expect(201);
      await http()
        .put(`${IA}/tenants/${ids.c}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: true })
        .expect(200);
      expect(await points(ids.cardC)).toBe(0);
    });
  });

  describe('Agendador inbound loyalty-events (etapa 7, CONTRACT §2)', () => {
    let key: string;
    const event = (
      body: object,
      opts: { k?: string; ts?: number; badSig?: boolean } = {},
    ) => {
      const raw = JSON.stringify(body);
      const k = opts.k ?? key;
      const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
      return http()
        .post('/integrations/inbound/loyalty-events')
        .set({
          Authorization: `Bearer ${k}`,
          'X-Softv-Timestamp': ts,
          'X-Softv-Signature': opts.badSig ? 'f'.repeat(64) : sign(k, ts, raw),
          'Content-Type': 'application/json',
        })
        .send(raw);
    };
    const ev = (
      ref: string,
      type: 'credit' | 'reversal',
      phone = '+5531933330001',
      amountCents?: number,
    ) => ({
      externalRef: `agendador:appointment:${ref}-${suffix}`,
      type,
      occurredAt: '2027-01-10T14:00:00-03:00',
      customer: { name: 'Maria', phone },
      ...(amountCents !== undefined ? { amountCents } : {}),
    });

    beforeAll(async () => {
      // Fidelidade only (no servicos / integracao_agendador): the key screen and the route still work.
      ids.i = await mkTenant(slugs.i, ['fidelidade']);
      tok.i = await login(ids.i, slugs.i, 'admin');
      key = (
        await http()
          .post('/integrations/keys')
          .set(as(tok.i))
          .send({ name: 'Agendador' })
          .expect(201)
      ).body.key;
    });

    it('PROGRAM_NOT_CONFIGURED before setup, then NO_CARD for a phone without a card', async () => {
      expect((await event(ev('0', 'credit')).expect(200)).body).toEqual({
        status: 'ignored',
        reason: 'PROGRAM_NOT_CONFIGURED',
      });
      await http()
        .put('/loyalty/program')
        .set(as(tok.i))
        .send(PROGRAM)
        .expect(200);
      expect((await event(ev('1', 'credit')).expect(200)).body).toEqual({
        status: 'ignored',
        reason: 'NO_CARD',
      });
    });

    it('credit / duplicate / reversal / duplicate / reversal without credit', async () => {
      const { card } = await enroll(slugs.i, '31933330001', 'Maria');
      const c = await event(ev('2', 'credit')).expect(200);
      expect(c.body).toEqual({
        status: 'credited',
        cardId: card.id,
        points: 1,
      });
      expect((await event(ev('2', 'credit')).expect(200)).body).toMatchObject({
        status: 'duplicate',
        points: 1,
      });
      expect((await event(ev('2', 'reversal')).expect(200)).body).toEqual({
        status: 'reversed',
        cardId: card.id,
        points: 0,
      });
      expect((await event(ev('2', 'reversal')).expect(200)).body.status).toBe(
        'duplicate',
      );
      expect((await event(ev('3', 'reversal')).expect(200)).body).toEqual({
        status: 'ignored',
        reason: 'NOT_CREDITED',
      });
      const hist = await http()
        .get(`/loyalty/cards/${card.id}/movements`)
        .set(as(tok.i))
        .expect(200);
      expect(hist.body.map((m: { origin: string }) => m.origin)).toEqual([
        'agendador',
        'agendador',
      ]);
    });

    it('400 invalid body, 401 bad signature / stale timestamp / unknown key', async () => {
      await event({
        ...ev('4', 'credit'),
        customer: { name: 'M', phone: '31933330001' },
      }).expect(400);
      await event({ ...ev('4', 'credit'), type: 'refund' }).expect(400);
      await event(ev('4', 'credit'), { badSig: true }).expect(401);
      await event(ev('4', 'credit'), {
        ts: Math.floor(Date.now() / 1000) - 301,
      }).expect(401);
      await event(ev('4', 'credit'), { k: `sk_live_${'x'.repeat(43)}` }).expect(
        401,
      );
    });

    it('403 MODULE_DISABLED with the module off; 403 TENANT_INACTIVE when suspended', async () => {
      await http()
        .put(`${IA}/tenants/${ids.i}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: false })
        .expect(200);
      expect((await event(ev('5', 'credit')).expect(403)).body.code).toBe(
        'MODULE_DISABLED',
      );
      await http()
        .put(`${IA}/tenants/${ids.i}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: true })
        .expect(200);
      await ds.query(`UPDATE tenants SET "isActive" = false WHERE id = $1`, [
        ids.i,
      ]);
      expect((await event(ev('5', 'credit')).expect(403)).body.code).toBe(
        'TENANT_INACTIVE',
      );
      await ds.query(`UPDATE tenants SET "isActive" = true WHERE id = $1`, [
        ids.i,
      ]);
    });
  });

  describe('internal admin API (etapa 8, CONTRACT §3)', () => {
    it('overview: module on or cards issued; internal tenants hidden; no personal data', async () => {
      ids.internal = await mkTenant(`fid-int-${suffix}`, ['fidelidade']);
      await ds.query(
        `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'S','superadmin',true,'x')`,
        [ids.internal, `sa-${suffix}@t.test`],
      );
      const r = await http()
        .get(`${IA}/loyalty/overview`)
        .set(iaAuth)
        .expect(200);
      const mine = r.body.items.filter((i: { tenantId: string }) =>
        Object.values(ids).includes(i.tenantId),
      );
      const byId = new Map(
        mine.map((i: { tenantId: string }) => [i.tenantId, i]),
      );
      expect(byId.has(ids.internal)).toBe(false);
      expect(byId.get(ids.p)).toMatchObject({
        enabled: true,
        programName: null,
        cardsIssued: 0,
      }); // plan fidelidade
      expect(byId.get(ids.a)).toMatchObject({
        tenantName: slugs.a,
        enabled: true,
        programName: 'Clube do Pão',
        rewardsRedeemed: 1,
      });
      expect(Object.keys(byId.get(ids.a) as object).sort()).toEqual([
        'cardsActive30d',
        'cardsIssued',
        'enabled',
        'lastActivityAt',
        'programName',
        'rewardsRedeemed',
        'tenantId',
        'tenantName',
      ]);
      expect(JSON.stringify(r.body)).not.toMatch(/\+55|Maria|Carla|Joana/);
    });

    it('module off but cards issued: still listed with enabled=false', async () => {
      await http()
        .put(`${IA}/tenants/${ids.a}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: false })
        .expect(200);
      const r = await http()
        .get(`${IA}/loyalty/overview`)
        .set(iaAuth)
        .expect(200);
      expect(
        r.body.items.find((i: { tenantId: string }) => i.tenantId === ids.a),
      ).toMatchObject({ enabled: false });
      await http()
        .put(`${IA}/tenants/${ids.a}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: true })
        .expect(200);
    });

    it('summary: item fields + last 10 events (kind, origin, points, at) only; 404 internal/unknown', async () => {
      const r = await http()
        .get(`${IA}/tenants/${ids.c}/loyalty/summary`)
        .set(iaAuth)
        .expect(200);
      expect(r.body).toMatchObject({
        tenantId: ids.c,
        enabled: true,
        cardsIssued: 1,
      });
      expect(r.body.lastEvents.length).toBeGreaterThan(0);
      expect(r.body.lastEvents.length).toBeLessThanOrEqual(10);
      for (const e of r.body.lastEvents)
        expect(Object.keys(e).sort()).toEqual([
          'at',
          'kind',
          'origin',
          'points',
        ]);
      expect(
        r.body.lastEvents.map((e: { origin: string }) => e.origin),
      ).toContain('caixa');
      await http()
        .get(`${IA}/tenants/${ids.internal}/loyalty/summary`)
        .set(iaAuth)
        .expect(404);
      await http()
        .get(`${IA}/tenants/${randomUUID()}/loyalty/summary`)
        .set(iaAuth)
        .expect(404);
      await http().get(`${IA}/loyalty/overview`).expect(401);
    });
  });

  it('every movement queues one pending Wallet update per card', async () => {
    await credit(tok.b, ids.cardB).expect(200);
    await credit(tok.b, ids.cardB).expect(200);
    const [{ n }] = await ds.query(
      `SELECT count(*)::int AS n FROM loyalty_wallet_outbox WHERE "cardId" = $1 AND "doneAt" IS NULL`,
      [ids.cardB],
    );
    expect(n).toBe(1);
  });
});
