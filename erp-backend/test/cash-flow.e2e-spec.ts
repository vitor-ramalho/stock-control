import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { User, UserRole } from '../src/modules/users/entities/user.entity';
import { Tenant } from '../src/modules/tenant/entities/tenant.entity';

/**
 * Production QA regressions: open cash -> stock in/out with note -> checkout -> close,
 * and no endpoint may serialize User.password / tokenVersion. Needs a DB migrated to head.
 */
describe('Cash flow e2e (QA regressions)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let tenant: Tenant;
  let token: string;
  const run = randomBytes(4).toString('hex');
  const PASSWORD = 'Passw0rd!x';

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const expectNoSecrets = (body: unknown) => {
    const json = JSON.stringify(body);
    expect(json).not.toContain('password');
    expect(json).not.toContain('tokenVersion');
  };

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

    const slug = `e2e-cash-${run}`;
    tenant = await ds
      .getRepository(Tenant)
      .save({ name: `E2E ${slug}`, slug, isActive: true });
    const user = await ds.getRepository(User).save({
      tenantId: tenant.id,
      email: `e2e-cash-${run}@example.test`,
      password: await bcrypt.hash(PASSWORD, 4),
      name: 'E2E Cash',
      role: UserRole.ADMIN,
      isActive: true,
    });
    const res = await http()
      .post('/auth/login')
      .send({ email: user.email, password: PASSWORD, tenantSlug: slug })
      .expect(201);
    token = res.body.access_token;
  });

  afterAll(async () => {
    if (ds?.isInitialized && tenant) {
      // children first: some tenant FKs are NO ACTION
      for (const table of [
        'financial_entries',
        'sale_items',
        'sales',
        'stock_movements',
        'cash_registers',
        'products',
        'users',
      ]) {
        await ds.query(`DELETE FROM ${table} WHERE "tenantId" = $1`, [
          tenant.id,
        ]);
      }
      await ds.query('DELETE FROM tenants WHERE id = $1', [tenant.id]);
    }
    await app?.close();
  });

  it('runs open -> stock -> checkout -> close without leaking credentials', async () => {
    const open = await http()
      .post('/cash/open')
      .set(auth())
      .send({ initialBalance: 100 })
      .expect(201);
    expectNoSecrets(open.body);

    const current = await http().get('/cash/current').set(auth()).expect(200);
    expect(current.body.user?.name).toBe('E2E Cash');
    expectNoSecrets(current.body);

    const product = await http()
      .post('/products')
      .set(auth())
      .send({ name: 'Arroz 5kg', sku: `ARZ-${run}`, price: 24.9, cost: 18 })
      .expect(201);

    const stockIn = await http()
      .post('/stock/in')
      .set(auth())
      .send({
        productId: product.body.id,
        quantity: 10,
        origin: 'Fornecedor',
        reason: 'Nota 123',
      })
      .expect(201);
    expect(stockIn.body.reason).toBe('Nota 123');

    await http()
      .post('/stock/out')
      .set(auth())
      .send({ productId: product.body.id, quantity: 1, reason: 'Avaria' })
      .expect(201);

    const sale = await http()
      .post('/pos/checkout')
      .set(auth())
      .send({
        items: [{ productId: product.body.id, quantity: 2, unitPrice: 24.9 }],
        paymentMethod: 'cash',
        total: 49.8,
        amountReceived: 50,
      })
      .expect(201);
    expectNoSecrets(sale.body);

    const close = await http()
      .post('/cash/close')
      .set(auth())
      .send({ finalBalance: 149.8 })
      .expect(201);
    expectNoSecrets(close.body);
  });

  it('user create/update responses never include the hash', async () => {
    const created = await http()
      .post('/users')
      .set(auth())
      .send({
        email: `e2e-cash-${run}-2@example.test`,
        password: 'secret123',
        name: 'Caixa 2',
        role: UserRole.CASHIER,
      })
      .expect(201);
    expectNoSecrets(created.body);

    const updated = await http()
      .patch(`/users/${created.body.id}`)
      .set(auth())
      .send({ password: 'secret456' })
      .expect(200);
    expectNoSecrets(updated.body);
  });
});
