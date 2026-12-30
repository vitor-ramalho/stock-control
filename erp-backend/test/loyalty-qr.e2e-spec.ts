import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as request from 'supertest';
import { CookieAccessInfo, CookieJar } from 'cookiejar';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/http-app';
import { enableInternalAdmin, IA, iaAuth } from './internal-admin-auth';

// CONTRACT v1.3: printed fixed QR + customer card; the shop runs no UI. Needs a migrated Postgres.
jest.setTimeout(30_000);

describe('Fidelidade v1.3 E2E (QR impresso, antifoto, resgate pelo cliente)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const slug = `fid-qr-${suffix}`;
  const pub = `/api/public/loyalty/${slug}`;
  let tenantId: string;
  let qrKey: string;
  const SHOP = { lat: -19.9245, lng: -43.9352 };
  const NEAR = { lat: -19.9255, lng: -43.9352 }; // ~111 m
  const FAR = { lat: -19.95, lng: -43.9352 }; // ~2.8 km

  // A fresh client IP per request (trust proxy), so only the rate-limit test hits the limiter.
  let ipN = 0;
  const ip = () => `10.9.${Math.floor(++ipN / 250)}.${ipN % 250}`;
  const browser = () => request.agent(app.getHttpServer());
  const http = () => request(app.getHttpServer());

  const PROGRAM = {
    name: 'Clube do Café',
    logoUrl: null,
    color: '#7c2d12',
    ruleType: 'per_visit',
    amountPerPointCents: null,
    goal: 2,
    rewardDescription: 'Um expresso',
    redeemMode: 'reset',
    lat: null,
    lng: null,
    radiusM: 100,
    cooldownHours: 12,
    locationCheck: true,
  };

  const currentKey = async () =>
    (
      await ds.query(
        `SELECT "qrKey" FROM loyalty_programs WHERE "tenantId" = $1`,
        [tenantId],
      )
    )[0].qrKey as string;

  beforeAll(async () => {
    enableInternalAdmin();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    // The real HTTP setup (prefix /api, CORS with credentials, trust proxy): cookies are path-scoped.
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    ds = app.get(DataSource);
    const [t] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ('Café QR', $1, true) RETURNING id`,
      [slug],
    );
    tenantId = t.id;
    await ds.query(
      `INSERT INTO tenant_modules ("tenantId", module, enabled) VALUES ($1,'fidelidade',true)`,
      [tenantId],
    );
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM backoffice_audit_log WHERE "tenantId" = $1`, [
      tenantId,
    ]);
    await ds.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    await app.close();
  });

  describe('internal admin program API (formato do Davi)', () => {
    it('before the first PUT: program null + slug; rotate and QR files 404 PROGRAM_NOT_CONFIGURED', async () => {
      const r = await http()
        .get(`${IA}/tenants/${tenantId}/loyalty/program`)
        .set(iaAuth)
        .expect(200);
      expect(r.body).toEqual({ program: null, slug });
      for (const req of [
        () =>
          http().post(`${IA}/tenants/${tenantId}/loyalty/program/rotate-qr`),
        () => http().get(`${IA}/tenants/${tenantId}/loyalty/program/qr.png`),
        () => http().get(`${IA}/tenants/${tenantId}/loyalty/program/qr.pdf`),
      ]) {
        const res = await req().set(iaAuth).expect(404);
        expect(res.body.error.code).toBe('PROGRAM_NOT_CONFIGURED');
      }
    });

    it('unknown tenant: 404 TENANT_NOT_FOUND', async () => {
      const r = await http()
        .get(`${IA}/tenants/${randomUUID()}/loyalty/program`)
        .set(iaAuth)
        .expect(404);
      expect(r.body.error.code).toBe('TENANT_NOT_FOUND');
    });

    it('PUT validates the contract rules (400 VALIDATION_ERROR)', async () => {
      for (const bad of [
        { ...PROGRAM, name: 'x'.repeat(61) },
        { ...PROGRAM, logoUrl: 'http://inseguro.test/logo.png' },
        { ...PROGRAM, goal: 0 },
        { ...PROGRAM, radiusM: 5 },
        { ...PROGRAM, cooldownHours: 721 },
        { ...PROGRAM, lat: -19.9 },
        { ...PROGRAM, ruleType: 'per_amount' },
        { ...PROGRAM, relevantText: 'não faz parte do body' },
      ]) {
        const r = await http()
          .put(`${IA}/tenants/${tenantId}/loyalty/program`)
          .set(iaAuth)
          .send(bad)
          .expect(400);
        expect(r.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('PUT creates the program + qrKey and answers like GET; the qrKey never leaves', async () => {
      const r = await http()
        .put(`${IA}/tenants/${tenantId}/loyalty/program`)
        .set(iaAuth)
        .send(PROGRAM)
        .expect(200);
      expect(r.body.slug).toBe(slug);
      expect(Object.keys(r.body.program).sort()).toEqual(
        [...Object.keys(PROGRAM), 'updatedAt'].sort(),
      );
      expect(r.body.program).toMatchObject(PROGRAM);
      qrKey = await currentKey();
      expect(qrKey).toMatch(/^[A-Za-z0-9_-]{43}$/); // 256 bits
      expect(JSON.stringify(r.body)).not.toContain(qrKey);
      const g = await http()
        .get(`${IA}/tenants/${tenantId}/loyalty/program`)
        .set(iaAuth)
        .expect(200);
      expect(g.body).toEqual(r.body);
    });

    it('qr.png and qr.pdf: attachment files ready to print', async () => {
      const png = await http()
        .get(`${IA}/tenants/${tenantId}/loyalty/program/qr.png`)
        .set(iaAuth)
        .buffer(true)
        .expect(200);
      expect(png.headers['content-type']).toBe('image/png');
      expect(png.headers['content-disposition']).toBe(
        `attachment; filename="qr-${slug}.png"`,
      );
      expect((png.body as Buffer).subarray(1, 4).toString()).toBe('PNG');
      const pdf = await http()
        .get(`${IA}/tenants/${tenantId}/loyalty/program/qr.pdf`)
        .set(iaAuth)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
      expect(pdf.headers['content-disposition']).toBe(
        `attachment; filename="qr-${slug}.pdf"`,
      );
      const text = (pdf.body as Buffer).toString('latin1');
      expect(text.startsWith('%PDF-1.4')).toBe(true);
      expect(text).toContain('Aponte a c\\342mera e ganhe pontos');
      expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    });
  });

  describe('scan the printed QR', () => {
    const maria = { phone: '31999991111', name: 'Maria Souza', consent: true };
    let mariaBrowser: ReturnType<typeof browser>;
    let mariaDevice: string;

    it('wrong key: 404 QR_INVALID; module off: 403 MODULE_DISABLED', async () => {
      const r = await http()
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey: 'x'.repeat(43) })
        .expect(404);
      expect(r.body.code).toBe('QR_INVALID');
      await http()
        .put(`${IA}/tenants/${tenantId}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: false })
        .expect(200);
      const off = await http()
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey })
        .expect(403);
      expect(off.body.code).toBe('MODULE_DISABLED');
      await http()
        .put(`${IA}/tenants/${tenantId}/modules/fidelidade`)
        .set(iaAuth)
        .send({ enabled: true })
        .expect(200);
    });

    it('no cookie: need_phone → unknown phone: need_enroll → name + consent: enrolls, credits 1, sets the cookie', async () => {
      mariaBrowser = browser();
      const a = await mariaBrowser
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey })
        .expect(200);
      expect(a.body).toEqual({ status: 'need_phone' });
      const dev = /lf_dev=([^;]+);.*HttpOnly/i.exec(
        String(a.headers['set-cookie']),
      );
      expect(dev).not.toBeNull();
      mariaDevice = dev![1];
      const b = await mariaBrowser
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey, phone: maria.phone })
        .expect(200);
      expect(b.body).toEqual({ status: 'need_enroll' });
      const c = await mariaBrowser
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey, ...maria })
        .expect(200);
      expect(c.body).toMatchObject({
        status: 'credited',
        added: 1,
        card: { firstName: 'Maria', points: 1, goal: 2 },
      });
      expect(String(c.headers['set-cookie'])).toContain(
        `lfc_${slug}=${c.body.token}`,
      );
      // Ômega: httpOnly, 1 year, scoped to /api/public/loyalty.
      for (const cookie of [
        ...(a.headers['set-cookie'] as unknown as string[]),
        ...(c.headers['set-cookie'] as unknown as string[]),
      ]) {
        expect(cookie).toMatch(/; Max-Age=31536000;/);
        expect(cookie).toMatch(/; Path=\/api\/public\/loyalty;/);
        expect(cookie).toMatch(/; HttpOnly/);
        expect(cookie).toMatch(/; SameSite=Lax/);
      }
      const [mv] = await ds.query(
        `SELECT origin, kind, points, "sourceRef", "deviceHash" FROM loyalty_movements WHERE "tenantId" = $1`,
        [tenantId],
      );
      expect(mv).toMatchObject({ origin: 'qr', kind: 'credit', points: 1 });
      expect(mv.sourceRef).toMatch(/^qr:[0-9a-f-]{36}$/);
      expect(mv.deviceHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('cooldown: the 2nd scan of the same card within 12 h is 409 COOLDOWN with nextAt', async () => {
      const r = await mariaBrowser
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey })
        .expect(409);
      expect(r.body.code).toBe('COOLDOWN');
      const wait = new Date(r.body.nextAt).getTime() - Date.now();
      expect(wait).toBeGreaterThan(11.9 * 3600_000);
      expect(wait).toBeLessThanOrEqual(12 * 3600_000);
    });

    it('device limit: the same browser (device cookie) cannot credit a 2nd card within the cooldown', async () => {
      const r = await http()
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .set('Cookie', `lf_dev=${mariaDevice}`) // Maria's phone, card cookie gone
        .send({ qrKey, phone: '31999993333', name: 'Joana', consent: true })
        .expect(409);
      expect(r.body.code).toBe('DEVICE_LIMIT');
    });

    it('phone of an existing card from another browser: credits, minimal view, no token, no card cookie', async () => {
      await ds.query(
        `UPDATE loyalty_movements SET "createdAt" = now() - interval '13 hours' WHERE "tenantId" = $1`,
        [tenantId],
      );
      const r = await http()
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey, phone: maria.phone })
        .expect(200);
      expect(r.body).toEqual({
        status: 'credited',
        added: 1,
        minimal: {
          initial: 'M.',
          points: 2,
          goal: 2,
          progressText: '2/2 — prêmio liberado!',
        },
        wallet: { google: null },
      });
      expect(String(r.headers['set-cookie'])).not.toContain(`lfc_${slug}`);
    });

    it('concurrency: 6 scans of one card at once from 6 devices → exactly 1 credit', async () => {
      await ds.query(
        `UPDATE loyalty_movements SET "createdAt" = now() - interval '13 hours' WHERE "tenantId" = $1`,
        [tenantId],
      );
      const before = await ds.query(
        `SELECT points FROM loyalty_cards WHERE "tenantId" = $1 AND "phoneE164" = '+5531999991111'`,
        [tenantId],
      );
      const rs = await Promise.all(
        Array.from({ length: 6 }, () =>
          http()
            .post(`${pub}/scan`)
            .set('X-Forwarded-For', ip())
            .send({ qrKey, phone: maria.phone }),
        ),
      );
      expect(rs.map((r) => r.status).sort()).toEqual([
        200, 409, 409, 409, 409, 409,
      ]);
      expect(
        rs
          .filter((r) => r.status === 409)
          .every((r) => r.body.code === 'COOLDOWN'),
      ).toBe(true);
      const after = await ds.query(
        `SELECT points FROM loyalty_cards WHERE "tenantId" = $1 AND "phoneE164" = '+5531999991111'`,
        [tenantId],
      );
      expect(after[0].points).toBe(before[0].points + 1);
    });

    it('concurrency: one device, two cards at once → 1 credit + DEVICE_LIMIT', async () => {
      await ds.query(
        `UPDATE loyalty_movements SET "createdAt" = now() - interval '13 hours' WHERE "tenantId" = $1`,
        [tenantId],
      );
      const dev = `lf_dev=${'d'.repeat(22)}`;
      const rs = await Promise.all(
        [
          { phone: '31999994444', name: 'Pedro' },
          { phone: '31999995555', name: 'Paula' },
        ].map((p) =>
          http()
            .post(`${pub}/scan`)
            .set('X-Forwarded-For', ip())
            .set('Cookie', dev)
            .send({ qrKey, ...p, consent: true }),
        ),
      );
      expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(rs.find((r) => r.status === 409)?.body.code).toBe('DEVICE_LIMIT');
    });
  });

  describe('cookie delivery across origins (front ≠ API origin)', () => {
    const FRONT = process.env.FRONTEND_URL || 'http://localhost:3001';

    it('CORS: preflight and response allow credentials for the front origin only', async () => {
      const pre = await http()
        .options(`${pub}/scan`)
        .set('Origin', FRONT)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type')
        .expect(204);
      expect(pre.headers['access-control-allow-origin']).toBe(FRONT);
      expect(pre.headers['access-control-allow-credentials']).toBe('true');
      const get = await http()
        .get(pub)
        .set('Origin', FRONT)
        .set('X-Forwarded-For', ip())
        .expect(200);
      expect(get.headers['access-control-allow-origin']).toBe(FRONT);
      expect(get.headers['access-control-allow-credentials']).toBe('true');
      const evil = await http()
        .get(pub)
        .set('Origin', 'https://evil.example')
        .set('X-Forwarded-For', ip());
      expect(evil.headers['access-control-allow-origin']).not.toBe(
        'https://evil.example',
      );
    });

    it('the card cookie comes back on later calls (hasCard, /me) and is not sent outside its path', async () => {
      const b = browser();
      await b
        .post(`${pub}/enroll`)
        .set('Origin', FRONT)
        .set('X-Forwarded-For', ip())
        .send({ name: 'Iris', phone: '31999990101', consent: true })
        .expect(200);
      const prog = await b.get(pub).set('X-Forwarded-For', ip()).expect(200);
      expect(prog.body.hasCard).toBe(true);
      await b.get(`${pub}/me`).set('X-Forwarded-For', ip()).expect(200);
      // The jar (browser) offers it under /api/public/loyalty only, never to the rest of the API.
      const jar = (b as unknown as { jar: CookieJar }).jar;
      const names = (p: string) =>
        jar
          .getCookies(new CookieAccessInfo('127.0.0.1', p, false, false)) // script=false: httpOnly included
          .map((c) => c.name);
      expect(names(`${pub}/me`)).toContain(`lfc_${slug}`);
      expect(names('/api/auth/login')).not.toContain(`lfc_${slug}`);
      expect(names('/api/auth/login')).not.toContain('lf_dev');
    });
  });

  describe('location check (raio + 200 m)', () => {
    it('with lat/lng and locationCheck: no position 403 LOCATION_REQUIRED; far 403 TOO_FAR; near credits', async () => {
      await http()
        .put(`${IA}/tenants/${tenantId}/loyalty/program`)
        .set(iaAuth)
        .send({ ...PROGRAM, ...SHOP })
        .expect(200);
      const b = browser();
      const base = { qrKey, phone: '31999996666', name: 'Lia', consent: true };
      const none = await b
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send(base)
        .expect(403);
      expect(none.body.code).toBe('LOCATION_REQUIRED');
      const far = await b
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ ...base, ...FAR })
        .expect(403);
      expect(far.body.code).toBe('TOO_FAR');
      // Nothing was written by the refused scans.
      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM loyalty_cards WHERE "tenantId" = $1 AND "phoneE164" = '+5531999996666'`,
        [tenantId],
      );
      expect(n).toBe(0);
      await b
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ ...base, ...NEAR })
        .expect(200);
    });

    it('locationCheck off: no position needed', async () => {
      await http()
        .put(`${IA}/tenants/${tenantId}/loyalty/program`)
        .set(iaAuth)
        .send({ ...PROGRAM, ...SHOP, locationCheck: false })
        .expect(200);
      await browser()
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey, phone: '31999997777', name: 'Rui', consent: true })
        .expect(200);
    });
  });

  describe('self-redeem and rotation', () => {
    it('redeem only with the card cookie; GOAL_NOT_REACHED below the goal; idempotent; origin web', async () => {
      await http()
        .put(`${IA}/tenants/${tenantId}/loyalty/program`)
        .set(iaAuth)
        .send({ ...PROGRAM, goal: 1 })
        .expect(200);
      const b = browser();
      const enrolled = await b
        .post(`${pub}/enroll`)
        .set('X-Forwarded-For', ip())
        .send({ name: 'Bia', phone: '31999998888', consent: true })
        .expect(200);
      const requestId = randomUUID();
      const none = await http()
        .post(`${pub}/me/redeem`)
        .set('X-Forwarded-For', ip())
        .send({ requestId })
        .expect(403);
      expect(none.body.code).toBe('COOKIE_REQUIRED');
      const early = await b
        .post(`${pub}/me/redeem`)
        .set('X-Forwarded-For', ip())
        .send({ requestId })
        .expect(409);
      expect(early.body.code).toBe('GOAL_NOT_REACHED');
      await b
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey })
        .expect(200);
      const r = await b
        .post(`${pub}/me/redeem`)
        .set('X-Forwarded-For', ip())
        .send({ requestId })
        .expect(200);
      expect(r.body).toMatchObject({
        status: 'redeemed',
        reward: 'Um expresso',
        points: 0,
      });
      expect(new Date(r.body.redeemedAt).getTime()).toBeGreaterThan(
        Date.now() - 10_000,
      );
      const again = await b
        .post(`${pub}/me/redeem`)
        .set('X-Forwarded-For', ip())
        .send({ requestId })
        .expect(200);
      expect(again.body.status).toBe('duplicate');
      const card = await b
        .get(`${pub}/cards/${enrolled.body.token}`)
        .expect(200);
      expect(card.body.card.points).toBe(0);
      const [mv] = await ds.query(
        `SELECT origin FROM loyalty_movements WHERE "tenantId" = $1 AND kind = 'redeem'`,
        [tenantId],
      );
      expect(mv.origin).toBe('web');
    });

    it('LGPD by cookie: DELETE me without the cookie 403; with it the card is gone and the cookie cleared', async () => {
      const b = browser();
      await b
        .post(`${pub}/enroll`)
        .set('X-Forwarded-For', ip())
        .send({ name: 'Leo', phone: '31999990009', consent: true })
        .expect(200);
      const none = await http()
        .delete(`${pub}/me`)
        .set('X-Forwarded-For', ip())
        .expect(403);
      expect(none.body.code).toBe('COOKIE_REQUIRED');
      const ok = await b
        .delete(`${pub}/me`)
        .set('X-Forwarded-For', ip())
        .expect(200);
      expect(String(ok.headers['set-cookie'])).toMatch(
        new RegExp(`lfc_${slug}=;`),
      );
      await b.get(`${pub}/me`).set('X-Forwarded-For', ip()).expect(404);
    });

    it('summary lastEvents carries the qr and web origins', async () => {
      const r = await http()
        .get(`${IA}/tenants/${tenantId}/loyalty/summary`)
        .set(iaAuth)
        .expect(200);
      const origins = new Set(
        r.body.lastEvents.map((e: { origin: string }) => e.origin),
      );
      expect(origins).toEqual(new Set(['qr', 'web']));
    });

    it('rotate-qr: { rotatedAt }; the old printed QR stops working', async () => {
      const r = await http()
        .post(`${IA}/tenants/${tenantId}/loyalty/program/rotate-qr`)
        .set(iaAuth)
        .expect(200);
      expect(Object.keys(r.body)).toEqual(['rotatedAt']);
      const fresh = await currentKey();
      expect(fresh).not.toBe(qrKey);
      const old = await http()
        .post(`${pub}/scan`)
        .set('X-Forwarded-For', ip())
        .send({ qrKey })
        .expect(404);
      expect(old.body.code).toBe('QR_INVALID');
      qrKey = fresh;
    });

    it('scan is rate limited per IP (10 writes/min)', async () => {
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) {
        codes.push(
          (
            await http()
              .post(`${pub}/scan`)
              .set('X-Forwarded-For', '10.250.0.1')
              .send({ qrKey })
          ).status,
        );
      }
      expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
      expect(codes.slice(10)).toEqual([429, 429]);
    });
  });
});
