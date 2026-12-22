import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as forge from 'node-forge';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { LocalSecretCipherService } from '../src/common/services/local-secret-cipher.service';

// NFS-e runs against the in-process STUB adapter (NFSE_TRANSMISSION_MODE defaults to STUB outside
// production): no government endpoint is ever called. Needs a migrated Postgres (see .env).
describe('NFS-e E2E (STUB transmission)', () => {
  let app: INestApplication;
  let ds: DataSource;
  const suffix = Date.now().toString(36);
  const ids: {
    a?: string;
    b?: string;
    c?: string;
    est?: string;
    cust?: string;
  } = {};
  const tok: {
    admin?: string;
    cashier?: string;
    adminB?: string;
    adminC?: string;
  } = {};
  const http = () => request(app.getHttpServer());
  const bearer = (t?: string) => ({ Authorization: `Bearer ${t}` });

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
  async function mkTenant(slug: string, modules: string[]) {
    const [row] = await ds.query(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$1,true) RETURNING id`,
      [slug],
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
  async function billedOrder(description = 'Manutenção preventiva') {
    const created = await http()
      .post('/service-orders')
      .set(bearer(tok.admin))
      .send({
        customerId: ids.cust,
        items: [{ type: 'service', description, quantity: 1, unitPrice: 200 }],
      })
      .expect(201);
    const id = created.body.id as string;
    await http()
      .post(`/service-orders/${id}/start`)
      .set(bearer(tok.admin))
      .expect(201);
    await http()
      .post(`/service-orders/${id}/conclude`)
      .set(bearer(tok.admin))
      .expect(201);
    await http()
      .post(`/service-orders/${id}/bill`)
      .set(bearer(tok.admin))
      .send({ paymentMethod: 'pix' })
      .expect(201);
    return id;
  }
  const emit = (orderId: string, token = tok.admin) =>
    http().post(`/service-orders/${orderId}/nfse`).set(bearer(token)).send({});
  const putConfig = (body: object) =>
    http().put('/nfse/config').set(bearer(tok.admin)).send(body);
  const readiness = () => http().get('/nfse/readiness').set(bearer(tok.admin));

  beforeAll(async () => {
    process.env.SECURE_FILES_ROOT = mkdtempSync(join(tmpdir(), 'nfse-e2e-'));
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

    ids.a = await mkTenant(`nfse-a-${suffix}`, ['servicos', 'nfse', 'caixa']);
    ids.b = await mkTenant(`nfse-b-${suffix}`, ['servicos', 'nfse']);
    ids.c = await mkTenant(`nfse-c-${suffix}`, ['servicos']);
    await mkUser(ids.a, `admin-${suffix}@a.test`, 'admin');
    await mkUser(ids.a, `cash-${suffix}@a.test`, 'cashier');
    await mkUser(ids.b, `admin-${suffix}@b.test`, 'admin');
    await mkUser(ids.c, `admin-${suffix}@c.test`, 'admin');
    tok.admin = await login(`admin-${suffix}@a.test`, `nfse-a-${suffix}`);
    tok.cashier = await login(`cash-${suffix}@a.test`, `nfse-a-${suffix}`);
    tok.adminB = await login(`admin-${suffix}@b.test`, `nfse-b-${suffix}`);
    tok.adminC = await login(`admin-${suffix}@c.test`, `nfse-c-${suffix}`);
    ids.cust = (
      await ds.query(
        `INSERT INTO customers ("tenantId", name, phone, document, email) VALUES ($1,'Maria Teste','(31) 99999-0000','123.456.789-09','m@t.test') RETURNING id`,
        [ids.a],
      )
    )[0].id;
    ids.est = (
      await ds.query(
        `INSERT INTO establishments ("tenantId", "legalName", cnpj, street, number, neighborhood, "cityName", "stateCode", "cityIbgeCode")
         VALUES ($1,'Empresa Teste LTDA','57411441000101','Rua A','10','Centro','Pedro Leopoldo','MG','3149309') RETURNING id`,
        [ids.a],
      )
    )[0].id;
  });

  afterAll(async () => {
    const t = [ids.a, ids.b, ids.c];
    await ds.query(`DELETE FROM fiscal_documents WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM service_orders WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM tenant_sequences WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM financial_entries WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(`DELETE FROM customers WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM establishments WHERE "tenantId" = ANY($1)`, [
      t,
    ]);
    await ds.query(
      `DELETE FROM backoffice_audit_log WHERE "tenantId" = ANY($1)`,
      [t],
    );
    await ds.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [t]);
    await ds.query(`DELETE FROM tenants WHERE id = ANY($1)`, [t]);
    await app.close();
  });

  it('module nfse disabled -> 403 on every route', async () => {
    await http().get('/nfse/readiness').set(bearer(tok.adminC)).expect(403);
    await http()
      .put('/nfse/config')
      .set(bearer(tok.adminC))
      .send({})
      .expect(403);
    await http()
      .post('/service-orders/550e8400-e29b-41d4-a716-446655440000/nfse')
      .set(bearer(tok.adminC))
      .send({})
      .expect(403);
  });

  it('readiness reports missing certificate, config and IM, then turns ready', async () => {
    const r0 = (await readiness().expect(200)).body;
    expect(r0).toMatchObject({
      ready: false,
      transmissionMode: 'STUB',
      environment: 'HOMOLOGATION',
    });
    expect(r0.municipality).toMatchObject({
      status: 'aderente_emissor_nacional',
    });
    const failing = (r: { checks: { key: string; ok: boolean }[] }) =>
      r.checks.filter((c) => !c.ok && c).map((c) => c.key);
    expect(failing(r0)).toEqual(
      expect.arrayContaining([
        'certificate',
        'config',
        'municipalRegistration',
        'cTribNac',
      ]),
    );

    // cashier cannot touch the config; admin sets it without IM first
    await http()
      .put('/nfse/config')
      .set(bearer(tok.cashier))
      .send({})
      .expect(403);
    const first = await putConfig({
      defaultCTribNac: '010701',
      opSimpNac: 3,
      regApTribSN: 1,
    });
    expect([first.status, first.body.message]).toEqual([200, undefined]);
    const pfx = selfSignedPfx('pw');
    writeFileSync(
      join(process.env.SECURE_FILES_ROOT as string, 'cert.p12'),
      pfx,
    );
    await ds.query(
      `INSERT INTO digital_certificates ("tenantId","establishmentId","certificateType","holderName","secureFileRef","encryptedPassphrase","configuredByUserId")
       VALUES ($1,$2,'A1','Empresa Teste','cert.p12',$3,$4)`,
      [
        ids.a,
        ids.est,
        new LocalSecretCipherService().encrypt('pw'),
        (
          await ds.query(`SELECT id FROM users WHERE email=$1`, [
            `admin-${suffix}@a.test`,
          ])
        )[0].id,
      ],
    );
    const r1 = (await readiness().expect(200)).body;
    expect(failing(r1)).toEqual(['municipalRegistration']);
    expect(r1.ready).toBe(false);

    // rule violations are rejected on save
    await putConfig({ issRetido: true }).expect(422);
    await putConfig({ municipalRegistration: '123456' }).expect(200);
    const r2 = (await readiness().expect(200)).body;
    expect(r2.ready).toBe(true);
    const cfg = (
      await http().get('/nfse/config').set(bearer(tok.admin)).expect(200)
    ).body;
    expect(cfg.config).toMatchObject({
      municipalRegistration: '123456',
      defaultCTribNac: '010701',
      dpsSerie: '1',
    });
  });

  it('a tenant with nfse but without nfce can read fiscal establishments and certificates', async () => {
    await http()
      .get('/fiscal/establishments')
      .set(bearer(tok.adminB))
      .expect(200);
    await http()
      .get(`/fiscal/establishments/${ids.est}/certificates`)
      .set(bearer(tok.admin))
      .expect(200);
  });

  it('emits only for billed orders (409 otherwise)', async () => {
    const created = await http()
      .post('/service-orders')
      .set(bearer(tok.admin))
      .send({
        customerId: ids.cust,
        items: [
          { type: 'service', description: 'x', quantity: 1, unitPrice: 10 },
        ],
      })
      .expect(201);
    await emit(created.body.id).expect(409);
  });

  it('emits via STUB, stores chave/number/XML, serves xml+pdf, and is idempotent', async () => {
    const orderId = await billedOrder();
    const res = await emit(orderId).expect(201);
    expect(res.body).toMatchObject({
      state: 'AUTHORIZED',
      serviceOrderId: orderId,
      environment: 'HOMOLOGATION',
    });
    expect(res.body.chaveAcesso).toMatch(/^\d{50}$/);
    expect(res.body.dpsId).toMatch(/^DPS3149309257411441000101\d{20}$/);
    expect(res.body.nfseNumber).toBeTruthy();

    const again = await emit(orderId).expect(201);
    expect(again.body.id).toBe(res.body.id);
    expect(
      (
        await ds.query(
          `SELECT count(*)::int AS n FROM fiscal_documents WHERE "serviceOrderId"=$1`,
          [orderId],
        )
      )[0].n,
    ).toBe(1);

    const got = await http()
      .get(`/service-orders/${orderId}/nfse`)
      .set(bearer(tok.admin))
      .expect(200);
    expect(got.body.id).toBe(res.body.id);

    const xml = await http()
      .get(`/nfse/${res.body.id}/xml`)
      .set(bearer(tok.admin))
      .expect(200);
    expect(xml.text).toContain(`<nNFSe>${res.body.nfseNumber}</nNFSe>`);
    expect(xml.text).toContain('<infDPS');
    const pdf = await http()
      .get(`/nfse/${res.body.id}/pdf`)
      .set(bearer(tok.admin))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((pdf.body as Buffer).toString('latin1')).toContain(
      res.body.chaveAcesso,
    );

    const [stored] = await ds.query(
      `SELECT "signedXml", "authorizedXml", "accessKey" FROM fiscal_documents WHERE id=$1`,
      [res.body.id],
    );
    expect(stored.signedXml).toContain(`<Reference URI="#${res.body.dpsId}">`);
    expect(stored.accessKey).toHaveLength(50);
  });

  it('rejection is stored, then a re-emit after the fix authorizes with a new nDPS', async () => {
    const orderId = await billedOrder('Serviço REJEITAR');
    const rejected = await emit(orderId).expect(201);
    expect(rejected.body).toMatchObject({
      state: 'REJECTED',
      rejectionCode: 'E9999',
    });
    expect(rejected.body.rejectionReason).toContain('Rejeição simulada');

    await ds.query(
      `UPDATE service_order_items SET description='Serviço corrigido' WHERE "orderId"=$1`,
      [orderId],
    );
    const ok = await emit(orderId).expect(201);
    expect(ok.body.state).toBe('AUTHORIZED');
    expect(ok.body.id).not.toBe(rejected.body.id);
    expect(Number(ok.body.nDPS)).toBeGreaterThan(Number(rejected.body.nDPS));
    expect(
      (
        await http()
          .get(`/service-orders/${orderId}/nfse`)
          .set(bearer(tok.admin))
          .expect(200)
      ).body.id,
    ).toBe(ok.body.id);
  });

  it('cancels an authorized NFS-e (101101) once, validating the justification', async () => {
    const orderId = await billedOrder('Serviço para cancelar');
    const doc = (await emit(orderId).expect(201)).body;
    await http()
      .post(`/nfse/${doc.id}/cancel`)
      .set(bearer(tok.admin))
      .send({ motivo: 1, justificativa: 'curta' })
      .expect(400);
    await http()
      .post(`/nfse/${doc.id}/cancel`)
      .set(bearer(tok.admin))
      .send({ motivo: 3, justificativa: 'Erro na emissao do documento' })
      .expect(400);
    const res = await http()
      .post(`/nfse/${doc.id}/cancel`)
      .set(bearer(tok.admin))
      .send({ motivo: 1, justificativa: 'Erro na emissao do documento' })
      .expect(201);
    expect(res.body.state).toBe('CANCELED');
    expect(res.body.cancel).toMatchObject({ motivo: 1 });
    await http()
      .post(`/nfse/${doc.id}/cancel`)
      .set(bearer(tok.admin))
      .send({ motivo: 1, justificativa: 'Erro na emissao do documento' })
      .expect(409);
    const hist = await ds.query(
      `SELECT "toState" FROM fiscal_state_history WHERE "fiscalDocumentId"=$1 ORDER BY "createdAt"`,
      [doc.id],
    );
    expect(hist.map((h: { toState: string }) => h.toState)).toEqual(
      expect.arrayContaining([
        'TRANSMITTING',
        'AUTHORIZED',
        'CANCEL_REQUESTED',
        'CANCELED',
      ]),
    );
  });

  it('does not leak documents across tenants', async () => {
    const orderId = await billedOrder('Isolamento');
    const doc = (await emit(orderId).expect(201)).body;
    await http().get(`/nfse/${doc.id}/xml`).set(bearer(tok.adminB)).expect(404);
  });

  it('concurrent emits of the same order create a single document', async () => {
    const orderId = await billedOrder('Concorrência');
    const [r1, r2] = await Promise.all([emit(orderId), emit(orderId)]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(r1.body.id).toBe(r2.body.id);
    expect(
      (
        await ds.query(
          `SELECT count(*)::int AS n FROM fiscal_documents WHERE "serviceOrderId"=$1`,
          [orderId],
        )
      )[0].n,
    ).toBe(1);
  });

  it('concurrent resumes of an UNKNOWN_RESULT document transmit once and keep authorized data', async () => {
    const orderId = await billedOrder('Resume concorrente');
    const first = (await emit(orderId).expect(201)).body;
    await ds.query(
      `UPDATE fiscal_documents SET state='UNKNOWN_RESULT' WHERE id=$1`,
      [first.id],
    );
    const [r1, r2] = await Promise.all([emit(orderId), emit(orderId)]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    const [row] = await ds.query(
      `SELECT state, "accessKey", "nfseNumber", "authorizedXml" FROM fiscal_documents WHERE id=$1`,
      [first.id],
    );
    expect(row.state).toBe('AUTHORIZED');
    expect(row.accessKey).toHaveLength(50);
    expect(row.authorizedXml).toBeTruthy();
    const n = await ds.query(
      `SELECT count(*)::int AS n FROM fiscal_state_history WHERE "fiscalDocumentId"=$1 AND "toState"='AUTHORIZED'`,
      [first.id],
    );
    expect(n[0].n).toBe(2); // initial emit + exactly one resume
  });
});
