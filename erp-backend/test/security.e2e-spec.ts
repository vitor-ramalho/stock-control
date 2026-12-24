import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { enableInternalAdmin, IA, iaAuth } from './internal-admin-auth';
import { User, UserRole } from '../src/modules/users/entities/user.entity';
import { Tenant } from '../src/modules/tenant/entities/tenant.entity';

/** Security hotfix batch e2e: AC 1/3, 7, 9, 10, 11, 13, 20. Creates and removes its own rows only. */
describe('Security hotfix e2e', () => {
  let app: INestApplication;
  let ds: DataSource;
  const run = randomBytes(4).toString('hex');
  const PASSWORD = 'Passw0rd!x';
  const tenantIds: string[] = [];
  const registerSlugs: string[] = [];
  let seq = 0;

  let tenantA: Tenant;
  let tenantB: Tenant;
  let adminA: User;
  let adminB: User;
  let superadmin: User;
  let adminAToken: string;
  let adminBToken: string;
  let superToken: string;

  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function makeTenant(label: string, isActive = true): Promise<Tenant> {
    const slug = `e2e-sec-${run}-${label}`;
    const t = await ds
      .getRepository(Tenant)
      .save({ name: `E2E ${slug}`, slug, isActive });
    tenantIds.push(t.id);
    return t;
  }

  async function makeUser(tenant: Tenant, role: UserRole): Promise<User> {
    return ds.getRepository(User).save({
      tenantId: tenant.id,
      email: `e2e-sec-${run}-${seq++}@example.test`,
      password: await bcrypt.hash(PASSWORD, 4),
      name: 'E2E User',
      role,
      isActive: true,
    });
  }

  async function login(
    user: User,
    tenant: Tenant,
  ): Promise<{ access: string; refresh: string }> {
    const res = await http()
      .post('/auth/login')
      .send({ email: user.email, password: PASSWORD, tenantSlug: tenant.slug });
    expect(res.status).toBe(201);
    return { access: res.body.access_token, refresh: res.body.refresh_token };
  }

  /** Fresh active user in tenant A with a live token pair. */
  async function sessionInA(role = UserRole.CASHIER) {
    const user = await makeUser(tenantA, role);
    return { user, ...(await login(user, tenantA)) };
  }

  const me = (token: string) => http().get('/customers').set(bearer(token));

  beforeAll(async () => {
    enableInternalAdmin();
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

    tenantA = await makeTenant('a');
    tenantB = await makeTenant('b');
    const tenantS = await makeTenant('s');
    adminA = await makeUser(tenantA, UserRole.ADMIN);
    adminB = await makeUser(tenantB, UserRole.ADMIN);
    superadmin = await makeUser(tenantS, UserRole.SUPERADMIN);
    adminAToken = (await login(adminA, tenantA)).access;
    adminBToken = (await login(adminB, tenantB)).access;
    superToken = (await login(superadmin, tenantS)).access;
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      // Only rows created by this run: register-created tenants (by slug) + seeded tenants (by id).
      const regs = registerSlugs.length
        ? await ds.query('SELECT id FROM tenants WHERE slug = ANY($1)', [
            registerSlugs,
          ])
        : [];
      const ids = [...tenantIds, ...regs.map((r: { id: string }) => r.id)];
      if (ids.length) {
        await ds.query('DELETE FROM customers WHERE "tenantId" = ANY($1)', [
          ids,
        ]);
        await ds.query('DELETE FROM users WHERE "tenantId" = ANY($1)', [ids]);
        await ds.query('DELETE FROM tenants WHERE id = ANY($1)', [ids]);
      }
    }
    await app?.close();
  });

  describe('AC9 deactivation revokes tokens', () => {
    it('deactivated user: old access token -> 401', async () => {
      const s = await sessionInA();
      await me(s.access).expect(200);
      await http()
        .patch(`/users/${s.user.id}`)
        .set(bearer(adminAToken))
        .send({ isActive: false })
        .expect(200);
      await me(s.access).expect(401);
    });

    it('deactivated tenant: non-superadmin token -> 401; superadmin unaffected', async () => {
      const t = await makeTenant('deact');
      const u = await makeUser(t, UserRole.ADMIN);
      const { access } = await login(u, t);
      await me(access).expect(200);
      await http()
        .post(`${IA}/tenants/${t.id}/suspend`)
        .set(iaAuth)
        .send({ reason: 'AC9' })
        .expect(200);
      await me(access).expect(401);
      await http().get('/me/modules').set(bearer(superToken)).expect(200);
    });
  });

  describe('AC10/11 token typing', () => {
    it('access token on /auth/refresh -> 401', async () => {
      const s = await sessionInA();
      await http()
        .post('/auth/refresh')
        .send({ refresh_token: s.access })
        .expect(401);
    });

    it('refresh token as Bearer -> 401', async () => {
      const s = await sessionInA();
      await me(s.refresh).expect(401);
    });

    it('valid refresh -> 200/201 new pair, new access works', async () => {
      const s = await sessionInA();
      const res = await http()
        .post('/auth/refresh')
        .send({ refresh_token: s.refresh });
      expect([200, 201]).toContain(res.status);
      expect(res.body.access_token).toEqual(expect.any(String));
      expect(res.body.refresh_token).toEqual(expect.any(String));
      await me(res.body.access_token).expect(200);
    });
  });

  describe('AC13 password/role change revokes tokens', () => {
    it.each([
      ['password', { password: 'NewPassw0rd!y' }],
      ['role', { role: UserRole.MANAGER }],
    ])('%s change -> old access and refresh -> 401', async (_n, patch) => {
      const s = await sessionInA();
      await me(s.access).expect(200);
      await http()
        .patch(`/users/${s.user.id}`)
        .set(bearer(adminAToken))
        .send(patch)
        .expect(200);
      await me(s.access).expect(401);
      await http()
        .post('/auth/refresh')
        .send({ refresh_token: s.refresh })
        .expect(401);
    });
  });

  describe('AC20 tenant isolation ignores x-tenant-id', () => {
    it('A cannot see B data via header', async () => {
      const created = await http()
        .post('/customers')
        .set(bearer(adminBToken))
        .send({
          name: `B-only ${run}`,
          // DB columns email/phone are NOT NULL although the DTO marks them optional (pre-existing mismatch)
          email: `e2e-sec-${run}-cust@example.test`,
          phone: '11999999999',
        });
      expect(created.status).toBe(201);
      const bId: string = created.body.id;

      const list = await http()
        .get('/customers')
        .set(bearer(adminAToken))
        .set('x-tenant-id', tenantB.id)
        .expect(200);
      expect(JSON.stringify(list.body)).not.toContain(bId);

      await http()
        .get(`/customers/${bId}`)
        .set(bearer(adminAToken))
        .set('x-tenant-id', tenantB.id)
        .expect(404);

      // sanity: owner still sees it
      await http()
        .get(`/customers/${bId}`)
        .set(bearer(adminBToken))
        .expect(200);
    });
  });

  describe('AC1/3 role escalation', () => {
    it('admin cannot change own role', async () => {
      await http()
        .patch(`/users/${adminA.id}`)
        .set(bearer(adminAToken))
        .send({ role: UserRole.MANAGER })
        .expect(403);
    });

    it('admin cannot grant superadmin (update and create)', async () => {
      const s = await sessionInA();
      await http()
        .patch(`/users/${s.user.id}`)
        .set(bearer(adminAToken))
        .send({ role: UserRole.SUPERADMIN })
        .expect(403);
      await http()
        .post('/users')
        .set(bearer(adminAToken))
        .send({
          email: `e2e-sec-${run}-esc@example.test`,
          password: PASSWORD,
          name: 'x',
          role: UserRole.SUPERADMIN,
        })
        .expect(403);
    });
  });

  describe('AC7 register', () => {
    it('returns no tokens, pending_activation; login before activation -> 401', async () => {
      const name = `E2E Reg ${run}`;
      registerSlugs.push(name.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
      const email = `e2e-sec-${run}-reg@example.test`;
      const res = await http()
        .post('/auth/register')
        .send({
          company: { name, email, phone: '11999999999' },
          user: { fullName: 'Reg User', email, password: PASSWORD },
        });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('pending_activation');
      expect(res.body.access_token).toBeUndefined();
      expect(res.body.refresh_token).toBeUndefined();
      await http()
        .post('/auth/login')
        .send({ email, password: PASSWORD })
        .expect(401);
    });
  });
});
