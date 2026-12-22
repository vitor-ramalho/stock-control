import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import * as forge from 'node-forge';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LocalSecretCipherService } from '../src/common/services/local-secret-cipher.service';
import { AppModule } from '../src/app.module';

// Needs a migrated Postgres (see .env). Creates its own tenants/users, cleans up after.
describe('Recurrence E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: {
    a?: string;
    b?: string;
    c?: string;
    cust?: string;
    custC?: string;
  } = {};
  const tok: {
    admin?: string;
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
  const body = (over: object = {}) => ({
    customerId: ids.cust,
    description: 'Mensalidade',
    items: [{ description: 'Manutenção', quantity: 2, unitPrice: 50 }],
    billingDay: 1,
    startDate: '2026-01-01',
    autoBill: true,
    paymentMethod: 'pix',
    ...over,
  });
  const mk = async (over: object = {}) =>
    (
      await http()
        .post('/recurring-contracts')
        .set(bearer(tok.admin))
        .send(body(over))
        .expect(201)
    ).body as { id: string };
  const runDue = () =>
    http().post('/recurring-contracts/run-due').set(bearer(tok.admin));

  function selfSignedPfx(pass: string): Buffer {
    const keys = forge.pki.rsa.generateKeyPair(1024);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date();
    cert.validity.notAfter = new Date(Date.now() + 86400000 * 30);
    const attrs = [{ name: 'commonName', value: 'softv-test' }];
    cert.setSubject(attrs);
    cert.setIssuer(attrs);
    cert.sign(keys.privateKey);
    const der = forge.asn1
      .toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], pass))
      .getBytes();
    return Buffer.from(der, 'binary');
  }

  beforeAll(async () => {
    process.env.SECURE_FILES_ROOT = mkdtempSync(join(tmpdir(), 'rec-e2e-'));
    delete process.env.NFSE_TRANSMISSION_MODE;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    ds = app.get(DataSource);
    ids.a = await mkTenant(`rec-a-${suffix}`, ['servicos', 'recorrencia']);
    ids.b = await mkTenant(`rec-b-${suffix}`, ['servicos']);
    await mkUser(ids.a, `admin-${suffix}@ra.test`, 'admin');
    await mkUser(ids.a, `cash-${suffix}@ra.test`, 'cashier');
    await mkUser(ids.b, `admin-${suffix}@rb.test`, 'admin');
    tok.admin = await login(`admin-${suffix}@ra.test`, `rec-a-${suffix}`);
    tok.cashier = await login(`cash-${suffix}@ra.test`, `rec-a-${suffix}`);
    tok.adminB = await login(`admin-${suffix}@rb.test`, `rec-b-${suffix}`);
    ids.c = await mkTenant(`rec-c-${suffix}`, [
      'servicos',
      'recorrencia',
      'nfse',
    ]);
    await mkUser(ids.c, `admin-${suffix}@rc.test`, 'admin');
    tok.adminC = await login(`admin-${suffix}@rc.test`, `rec-c-${suffix}`);
    ids.custC = (
      await ds.query(
        `INSERT INTO customers ("tenantId", name, phone, document, email) VALUES ($1,'Cliente NFSe','(31) 99999-0000','123.456.789-09','m@t.test') RETURNING id`,
        [ids.c],
      )
    )[0].id;
    const [est] = await ds.query(
      `INSERT INTO establishments ("tenantId", "legalName", cnpj, street, number, neighborhood, "cityName", "stateCode", "cityIbgeCode")
       VALUES ($1,'Empresa Teste LTDA','57411441000101','Rua A','10','Centro','Pedro Leopoldo','MG','3149309') RETURNING id`,
      [ids.c],
    );
    writeFileSync(
      join(process.env.SECURE_FILES_ROOT as string, 'cert.p12'),
      selfSignedPfx('pw'),
    );
    const [u] = await ds.query(`SELECT id FROM users WHERE email=$1`, [
      `admin-${suffix}@rc.test`,
    ]);
    await ds.query(
      `INSERT INTO digital_certificates ("tenantId","establishmentId","certificateType","holderName","secureFileRef","encryptedPassphrase","configuredByUserId")
       VALUES ($1,$2,'A1','Empresa Teste','cert.p12',$3,$4)`,
      [ids.c, est.id, new LocalSecretCipherService().encrypt('pw'), u.id],
    );
    await http()
      .put('/nfse/config')
      .set(bearer(tok.adminC))
      .send({
        defaultCTribNac: '010701',
        opSimpNac: 3,
        regApTribSN: 1,
        municipalRegistration: '123456',
      })
      .expect(200);
    ids.cust = (
      await ds.query(
        `INSERT INTO customers ("tenantId", name) VALUES ($1,'Cliente Recorrente') RETURNING id`,
        [ids.a],
      )
    )[0].id;
  });

  afterAll(async () => {
    const t = [ids.a, ids.b, ids.c];
    await ds.query(`DELETE FROM fiscal_documents WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(
      `DELETE FROM recurring_runs WHERE "contractId" IN (SELECT id FROM recurring_contracts WHERE "tenantId" = ANY($1))`,
      [t],
    );
    await ds.query(
      `DELETE FROM recurring_contracts WHERE "tenantId" = ANY($1)`,
      [t],
    );
    await ds.query(
      `DELETE FROM backoffice_audit_log WHERE "tenantId" = ANY($1)`,
      [t],
    );
    await ds.query(`DELETE FROM financial_entries WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM service_orders WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM tenant_sequences WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM establishments WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM customers WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [t]);
    await app.close();
  });

  it('AC20: due contract yields exactly one concluded+billed OS across two run-due calls', async () => {
    const c = await mk();
    const r1 = await runDue().expect(201);
    expect(r1.body).toHaveLength(1);
    expect(r1.body[0]).toMatchObject({ contractId: c.id, status: 'billed' });
    const r2 = await runDue().expect(201);
    expect(r2.body).toHaveLength(0);

    const orders = await ds.query(
      `SELECT status, origin, total, "paymentMethod" FROM service_orders WHERE "tenantId"=$1 AND origin='recorrencia'`,
      [ids.a],
    );
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      status: 'faturada',
      paymentMethod: 'pix',
    });
    expect(Number(orders[0].total)).toBe(100);

    const detail = await http()
      .get(`/recurring-contracts/${c.id}`)
      .set(bearer(tok.cashier))
      .expect(200);
    expect(detail.body.runs).toHaveLength(1);
    await http()
      .post(`/recurring-contracts/${c.id}/end`)
      .set(bearer(tok.admin))
      .expect(201);
  });

  it('autoNfse: billed run ends nfse_requested and an AUTHORIZED NFS-e exists for the OS', async () => {
    const c = (
      await http()
        .post('/recurring-contracts')
        .set(bearer(tok.adminC))
        .send(body({ customerId: ids.custC, autoNfse: true }))
        .expect(201)
    ).body as { id: string };
    const r = await http()
      .post('/recurring-contracts/run-due')
      .set(bearer(tok.adminC))
      .expect(201);
    expect(r.body[0]).toMatchObject({
      contractId: c.id,
      status: 'nfse_requested',
    });
    const docs = await ds.query(
      `SELECT state, "accessKey" FROM fiscal_documents WHERE "serviceOrderId"=$1`,
      [r.body[0].serviceOrderId],
    );
    expect(docs).toHaveLength(1);
    expect(docs[0].state).toBe('AUTHORIZED');
    expect(docs[0].accessKey).toHaveLength(50);
    await http()
      .post(`/recurring-contracts/${c.id}/end`)
      .set(bearer(tok.adminC));
  });

  it('autoNfse requires the nfse module: 400 on create/update, run note when off', async () => {
    await http()
      .post('/recurring-contracts')
      .set(bearer(tok.admin))
      .send(body({ autoNfse: true }))
      .expect(400);
    const c = (
      await http()
        .post('/recurring-contracts')
        .set(bearer(tok.admin))
        .send(body({}))
        .expect(201)
    ).body as { id: string };
    await http()
      .put(`/recurring-contracts/${c.id}`)
      .set(bearer(tok.admin))
      .send({ autoNfse: true })
      .expect(400);
    await ds.query(
      `UPDATE recurring_contracts SET "autoNfse"=true WHERE id=$1`,
      [c.id],
    );
    const r = await http()
      .post('/recurring-contracts/run-due')
      .set(bearer(tok.admin))
      .expect(201);
    const run = r.body.find(
      (x: { contractId: string }) => x.contractId === c.id,
    );
    expect(run.status).toBe('billed');
    expect(run.note).toContain('sem caixa aberto: sem lançamento');
    expect(run.note).toContain('módulo NFS-e não contratado');
    expect(
      await ds.query(
        `SELECT 1 FROM fiscal_documents WHERE "serviceOrderId"=$1`,
        [run.serviceOrderId],
      ),
    ).toHaveLength(0);
    await http()
      .post(`/recurring-contracts/${c.id}/end`)
      .set(bearer(tok.admin));
  });

  it('concurrent runs still produce one OS', async () => {
    const c = await mk();
    await Promise.all([runDue(), runDue(), runDue()]);
    const [{ n }] = await ds.query(
      `SELECT count(*)::int n FROM service_orders WHERE "tenantId"=$1 AND "externalRef" LIKE $2`,
      [ids.a, `recorrencia:${c.id}:%`],
    );
    expect(n).toBe(1);
    await http()
      .post(`/recurring-contracts/${c.id}/end`)
      .set(bearer(tok.admin));
  });

  it('no payment method leaves the OS concluded (run generated)', async () => {
    const c = await mk({ paymentMethod: undefined });
    const r = await runDue().expect(201);
    expect(r.body[0]).toMatchObject({ contractId: c.id, status: 'generated' });
    const [o] = await ds.query(
      `SELECT status FROM service_orders WHERE id=$1`,
      [r.body[0].serviceOrderId],
    );
    expect(o.status).toBe('concluida');
    await http()
      .post(`/recurring-contracts/${c.id}/end`)
      .set(bearer(tok.admin));
  });

  it('paused and ended contracts generate nothing; resume works', async () => {
    const c = await mk();
    await http()
      .post(`/recurring-contracts/${c.id}/pause`)
      .set(bearer(tok.admin))
      .expect(201);
    expect((await runDue().expect(201)).body).toHaveLength(0);
    await http()
      .post(`/recurring-contracts/${c.id}/resume`)
      .set(bearer(tok.admin))
      .expect(201);
    await http()
      .post(`/recurring-contracts/${c.id}/end`)
      .set(bearer(tok.admin))
      .expect(201);
    expect((await runDue().expect(201)).body).toHaveLength(0);
    await http()
      .post(`/recurring-contracts/${c.id}/resume`)
      .set(bearer(tok.admin))
      .expect(400);
  });

  it('validation, roles and tenant isolation', async () => {
    await http()
      .post('/recurring-contracts')
      .set(bearer(tok.admin))
      .send(body({ billingDay: 29 }))
      .expect(400);
    await http()
      .post('/recurring-contracts')
      .set(bearer(tok.admin))
      .send(body({ items: [] }))
      .expect(400);
    await http()
      .post('/recurring-contracts')
      .set(bearer(tok.admin))
      .send(body({ customerId: '00000000-0000-4000-8000-000000000000' }))
      .expect(404);
    await http()
      .post('/recurring-contracts')
      .set(bearer(tok.cashier))
      .send(body())
      .expect(403);
    await http()
      .get('/recurring-contracts')
      .set(bearer(tok.cashier))
      .expect(200);
    await http()
      .post('/recurring-contracts/run-due')
      .set(bearer(tok.cashier))
      .expect(403);
    const list = await http()
      .get('/recurring-contracts?status=ativo&search=Recorrente')
      .set(bearer(tok.admin))
      .expect(200);
    expect(list.body).toMatchObject({ page: 1, pageSize: 20 });
  });

  it('module disabled -> 403 MODULE_DISABLED', async () => {
    const res = await http()
      .get('/recurring-contracts')
      .set(bearer(tok.adminB))
      .expect(403);
    expect(res.body.code).toBe('MODULE_DISABLED');
  });
});
