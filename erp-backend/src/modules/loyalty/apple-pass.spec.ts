import { createHash, generateKeyPairSync, verify } from 'crypto';
import * as forge from 'node-forge';
import { appleConfigFromEnv, ApplePassService } from './apple-pass.service';
import { LoyaltyProgram } from './entities/loyalty-program.entity';
import { PassData } from './loyalty-view';

// Self-signed stand-ins for the Apple WWDR CA and a Pass Type ID certificate: never real credentials.
function makeCert(
  cn: string,
  issuer?: { cert: forge.pki.Certificate; key: forge.pki.PrivateKey },
) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keyPem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  const key = forge.pki.privateKeyFromPem(keyPem);
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.setRsaPublicKey(key.n, key.e);
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: 'commonName', value: cn }];
  cert.setSubject(attrs);
  cert.setIssuer(issuer ? issuer.cert.subject.attributes : attrs);
  cert.sign(issuer?.key ?? key, forge.md.sha256.create());
  return { cert, key, keyPem, certPem: forge.pki.certificateToPem(cert) };
}

const wwdr = makeCert('Test WWDR');
const passCert = makeCert('Pass Type ID: pass.test.softv', wwdr);
const ENV = {
  LOYALTY_APPLE_ENABLED: 'true',
  LOYALTY_APPLE_PASS_TYPE_ID: 'pass.test.softv',
  LOYALTY_APPLE_TEAM_ID: 'TEAMID1234',
  LOYALTY_APPLE_CERT_PEM: passCert.certPem,
  LOYALTY_APPLE_KEY_PEM: passCert.keyPem.replace(/\n/g, '\\n'),
  LOYALTY_APPLE_WWDR_PEM: wwdr.certPem,
  LOYALTY_PUBLIC_API_URL: 'https://caixa.softv.test/api/',
};

/** Reads back our stored zip (local headers in order). */
function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const name = buf.subarray(i + 30, i + 30 + nameLen).toString();
    out.set(name, buf.subarray(i + 30 + nameLen, i + 30 + nameLen + size));
    i += 30 + nameLen + size;
  }
  return out;
}

const data = (status: 'active' | 'deleted' = 'active'): PassData => ({
  tenantName: 'Padaria Central',
  program: {
    tenantId: 't1',
    name: 'Clube do Pão',
    logoUrl: null,
    color: '#1d4ed8',
    ruleType: 'per_amount',
    amountPerPointCents: 1000,
    goal: 10,
    rewardDescription: 'Um café',
    lat: -19.9,
    lng: -43.9,
    radiusM: 100,
    relevantText: 'Passe aqui e ganhe ponto!',
    termsText: 'Válido na loja',
    contactText: null,
  } as LoyaltyProgram,
  card: {
    id: 'c1',
    serial: '22222222-2222-4222-8222-222222222222',
    customerName: status === 'active' ? 'Maria Souza' : null,
    phoneE164: null,
    points: 8,
    status,
    authToken: 'A'.repeat(43),
    updatedAt: new Date(),
  },
  cardUrl: 'https://caixa.softv.test/f/cartao?e=p&t=x',
});

describe('ApplePassService', () => {
  const saved = { ...process.env };
  beforeEach(() => Object.assign(process.env, ENV));
  afterEach(() => (process.env = { ...saved }));

  it('stays off without LOYALTY_APPLE_ENABLED=true or without every secret', () => {
    expect(
      appleConfigFromEnv({ ...ENV, LOYALTY_APPLE_ENABLED: 'false' }),
    ).toBeNull();
    expect(
      appleConfigFromEnv({ ...ENV, LOYALTY_APPLE_WWDR_PEM: '' }),
    ).toBeNull();
    expect(appleConfigFromEnv(ENV)).toMatchObject({
      webServiceUrl: 'https://caixa.softv.test/api/passkit',
    });
  });

  it('builds a .pkpass: pass.json, icons, manifest SHA-1s and a valid detached PKCS#7 signature', async () => {
    const zip = await new ApplePassService().build(data(), null);
    const files = unzip(zip);
    expect([...files.keys()]).toEqual([
      'pass.json',
      'icon.png',
      'icon@2x.png',
      'manifest.json',
      'signature',
    ]);

    const manifest = JSON.parse(files.get('manifest.json')!.toString());
    for (const name of ['pass.json', 'icon.png', 'icon@2x.png']) {
      expect(manifest[name]).toBe(
        createHash('sha1').update(files.get(name)!).digest('hex'),
      );
    }
    expect(files.get('icon.png')!.subarray(1, 4).toString()).toBe('PNG');

    // Signature: messageDigest attr = sha256(manifest) and RSA over the signed attributes verifies.
    const msg = forge.pkcs7.messageFromAsn1(
      forge.asn1.fromDer(files.get('signature')!.toString('binary')),
    );
    const certs = msg.certificates.map(
      (c: forge.pki.Certificate) => c.subject.getField('CN').value,
    );
    expect(certs).toEqual(['Pass Type ID: pass.test.softv', 'Test WWDR']);
    const attrs = msg.rawCapture.authenticatedAttributes;
    const digestAttr = attrs.find(
      (a: forge.asn1.Asn1) =>
        forge.asn1.derToOid(
          (a.value as forge.asn1.Asn1[])[0].value as string,
        ) === forge.pki.oids.messageDigest,
    );
    const digest = (
      (digestAttr.value as forge.asn1.Asn1[])[1].value as forge.asn1.Asn1[]
    )[0].value as string;
    expect(Buffer.from(digest, 'binary')).toEqual(
      createHash('sha256').update(files.get('manifest.json')!).digest(),
    );
    const signedAttrs = forge.asn1
      .toDer(
        forge.asn1.create(
          forge.asn1.Class.UNIVERSAL,
          forge.asn1.Type.SET,
          true,
          attrs,
        ),
      )
      .getBytes();
    expect(
      verify(
        'sha256',
        Buffer.from(signedAttrs, 'binary'),
        passCert.certPem,
        Buffer.from(msg.rawCapture.signature, 'binary'),
      ),
    ).toBe(true);
  });

  it('pass.json: storeCard with points/goal, QR of the serial, web service, proximity', async () => {
    const pass = JSON.parse(
      unzip(await new ApplePassService().build(data(), null))
        .get('pass.json')!
        .toString(),
    );
    expect(pass).toMatchObject({
      formatVersion: 1,
      passTypeIdentifier: 'pass.test.softv',
      teamIdentifier: 'TEAMID1234',
      serialNumber: '22222222-2222-4222-8222-222222222222',
      webServiceURL: 'https://caixa.softv.test/api/passkit',
      authenticationToken: 'A'.repeat(43),
      backgroundColor: 'rgb(29,78,216)',
      voided: false,
      barcodes: [
        {
          format: 'PKBarcodeFormatQR',
          message: '22222222-2222-4222-8222-222222222222',
        },
      ],
      locations: [
        {
          latitude: -19.9,
          longitude: -43.9,
          relevantText: 'Passe aqui e ganhe ponto!',
        },
      ],
      maxDistance: 100,
      storeCard: {
        primaryFields: [{ key: 'points', value: 8 }],
        secondaryFields: [{ value: '8/10 — faltam 2 pro prêmio' }],
        auxiliaryFields: [{ value: 'Maria' }],
      },
    });
    expect(
      pass.storeCard.backFields.map((f: { key: string }) => f.key),
    ).toEqual(['premio', 'regra', 'regras', 'link']);
  });

  it('a deleted card becomes a voided pass with no name', async () => {
    const pass = JSON.parse(
      unzip(await new ApplePassService().build(data('deleted'), null))
        .get('pass.json')!
        .toString(),
    );
    expect(pass).toMatchObject({
      voided: true,
      storeCard: {
        auxiliaryFields: [{ value: '—' }],
        primaryFields: [{ value: 0 }],
      },
    });
    expect(JSON.stringify(pass)).not.toContain('Maria');
  });

  it('without a location the pass has no locations', async () => {
    const d = data();
    d.program.lat = null;
    const pass = JSON.parse(
      unzip(await new ApplePassService().build(d, null))
        .get('pass.json')!
        .toString(),
    );
    expect(pass.locations).toBeUndefined();
  });
});
