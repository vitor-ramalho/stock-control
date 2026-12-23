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
});
