import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createVerify, generateKeyPairSync } from 'crypto';
import {
  GoogleWalletService,
  googleConfigFromEnv,
  loyaltyObject,
  SAVE_URL,
  WalletHttpError,
} from './google-wallet.service';
import { LoyaltyProgram } from './entities/loyalty-program.entity';
import { PassData } from './loyalty-view';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const ENV = {
  LOYALTY_GOOGLE_ISSUER_ID: '3388000000000000000',
  LOYALTY_GOOGLE_SA_EMAIL: 'wallet@test-project.iam.gserviceaccount.com',
  // Env files carry the PEM on one line with literal \n.
  LOYALTY_GOOGLE_SA_PRIVATE_KEY: privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString()
    .replace(/\n/g, '\\n'),
  LOYALTY_GOOGLE_DEFAULT_LOGO_URL: 'https://softv.test/logo.png',
  LOYALTY_GOOGLE_ORIGINS: 'https://caixa.softv.test',
};

const data = (over: Partial<PassData['card']> = {}): PassData => ({
  tenantName: 'Padaria Central',
  program: {
    tenantId: '11111111-1111-4111-8111-111111111111',
    name: 'Clube do Pão',
    logoUrl: null,
    color: '#aa3300',
    ruleType: 'per_visit',
    amountPerPointCents: null,
    goal: 10,
    rewardDescription: 'Um café',
    lat: -19.9,
    lng: -43.9,
    contactText: 'WhatsApp (31) 3333-4444',
  } as LoyaltyProgram,
  card: {
    id: 'c1',
    serial: '22222222-2222-4222-8222-222222222222',
    customerName: 'Maria Souza',
    phoneE164: '+5531999990001',
    points: 8,
    status: 'active',
    authToken: 'tok',
    updatedAt: new Date(),
    ...over,
  },
  cardUrl: 'https://caixa.softv.test/f/cartao?e=padaria',
});

function decode(jwt: string) {
  const [h, p, s] = jwt.split('.');
  const ok = createVerify('RSA-SHA256')
    .update(`${h}.${p}`)
    .verify(publicKey, Buffer.from(s, 'base64url'));
  return {
    ok,
    header: JSON.parse(Buffer.from(h, 'base64url').toString()),
    payload: JSON.parse(Buffer.from(p, 'base64url').toString()),
  };
}

describe('GoogleWalletService', () => {
  const saved = { ...process.env };
  beforeEach(() => Object.assign(process.env, ENV));
  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  it('is disabled without env (no invented credentials)', () => {
    expect(googleConfigFromEnv({})).toBeNull();
    process.env = { ...saved };
    delete process.env.LOYALTY_GOOGLE_ISSUER_ID;
    expect(new GoogleWalletService().saveUrl(data())).toBeNull();
  });

  it('compose-style empty vars ("") count as unset: off when all empty; empty ORIGINS falls back to FRONTEND_URL', () => {
    const empty = {
      LOYALTY_GOOGLE_ISSUER_ID: '',
      LOYALTY_GOOGLE_SA_KEY_FILE: '',
      LOYALTY_GOOGLE_DEFAULT_LOGO_URL: '',
      LOYALTY_GOOGLE_ORIGINS: '',
    };
    expect(googleConfigFromEnv(empty)).toBeNull();
    expect(
      googleConfigFromEnv({
        ...empty,
        LOYALTY_GOOGLE_ISSUER_ID: '1',
        LOYALTY_GOOGLE_SA_EMAIL: 'sa@x.iam.gserviceaccount.com',
        LOYALTY_GOOGLE_SA_PRIVATE_KEY: 'PEM',
        LOYALTY_GOOGLE_DEFAULT_LOGO_URL: 'https://softv.test/l.png',
        FRONTEND_URL: 'https://erp.softv.test',
      })?.origins,
    ).toEqual(['https://erp.softv.test']);
  });

  it('reads email + key from LOYALTY_GOOGLE_SA_KEY_FILE (JSON) at runtime; bad file → not configured', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gw-'));
    const file = join(dir, 'sa.json');
    writeFileSync(
      file,
      JSON.stringify({
        client_email: 'sa@x.iam.gserviceaccount.com',
        private_key: 'PEM',
      }),
    );
    const base = {
      LOYALTY_GOOGLE_ISSUER_ID: '1',
      LOYALTY_GOOGLE_DEFAULT_LOGO_URL: 'https://softv.test/l.png',
    };
    expect(
      googleConfigFromEnv({ ...base, LOYALTY_GOOGLE_SA_KEY_FILE: file }),
    ).toMatchObject({
      serviceAccountEmail: 'sa@x.iam.gserviceaccount.com',
      privateKeyPem: 'PEM',
    });
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{"type":"nope"}');
    expect(
      googleConfigFromEnv({ ...base, LOYALTY_GOOGLE_SA_KEY_FILE: bad }),
    ).toBeNull();
    expect(
      googleConfigFromEnv({
        ...base,
        LOYALTY_GOOGLE_SA_KEY_FILE: join(dir, 'missing.json'),
      }),
    ).toBeNull();
  });

  it('save link carries an RS256 JWT signed by the service account with class + object', () => {
    const url = new GoogleWalletService().saveUrl(data())!;
    expect(url.startsWith(SAVE_URL)).toBe(true);
    const { ok, header, payload } = decode(url.slice(SAVE_URL.length));
    expect(ok).toBe(true);
    expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(payload).toMatchObject({
      iss: ENV.LOYALTY_GOOGLE_SA_EMAIL,
      aud: 'google',
      typ: 'savetowallet',
      origins: ['https://caixa.softv.test'],
    });
    const [cls] = payload.payload.loyaltyClasses;
    const [obj] = payload.payload.loyaltyObjects;
    expect(cls).toMatchObject({
      id: `${ENV.LOYALTY_GOOGLE_ISSUER_ID}.softv-11111111-1111-4111-8111-111111111111`,
      programName: 'Clube do Pão',
      issuerName: 'Padaria Central',
      hexBackgroundColor: '#aa3300',
      programLogo: { sourceUri: { uri: 'https://softv.test/logo.png' } },
      merchantLocations: [{ latitude: -19.9, longitude: -43.9 }],
    });
    expect(cls).not.toHaveProperty('locations'); // deprecated: never triggers Nearby notifications
    expect(obj).toMatchObject({
      id: `${ENV.LOYALTY_GOOGLE_ISSUER_ID}.card-22222222-2222-4222-8222-222222222222`,
      classId: cls.id,
      state: 'ACTIVE',
      accountName: 'Maria',
      loyaltyPoints: { balance: { string: '8/10' } },
      barcode: {
        type: 'QR_CODE',
        value: '22222222-2222-4222-8222-222222222222',
      },
      merchantLocations: [{ latitude: -19.9, longitude: -43.9 }],
      linksModuleData: {
        uris: [{ uri: 'https://caixa.softv.test/f/cartao?e=padaria' }],
      },
    });
    expect(JSON.stringify(payload)).not.toContain('99999'); // never the phone
    expect(obj.textModulesData[0].body).toBe('8/10 — faltam 2 pro prêmio');
  });

  it('sync gets an OAuth token once, PATCHes class and object; 404 = not saved; 5xx throws', async () => {
    const calls: { url: string; method?: string; body?: string }[] = [];
    const reply = (status: number, json: object = {}) =>
      Promise.resolve(new Response(JSON.stringify(json), { status }));
    let objectStatus = 200;
    jest.spyOn(global, 'fetch').mockImplementation((url, init) => {
      calls.push({
        url: String(url),
        method: init?.method,
        body: init?.body?.toString(),
      });
      if (String(url).includes('oauth2'))
        return reply(200, { access_token: 'at', expires_in: 3600 });
      if (String(url).includes('loyaltyObject')) return reply(objectStatus);
      return reply(200);
    });
    const svc = new GoogleWalletService();
    await expect(svc.sync(data())).resolves.toBe('patched');
    const tokenCall = calls[0];
    expect(tokenCall.body).toContain(
      'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer',
    );
    const assertion = new URLSearchParams(tokenCall.body).get('assertion')!;
    expect(decode(assertion)).toMatchObject({
      ok: true,
      payload: {
        scope: 'https://www.googleapis.com/auth/wallet_object.issuer',
      },
    });
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PATCH', 'PATCH']);
    objectStatus = 404;
    await expect(svc.sync(data())).resolves.toBe('not_saved');
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1); // token cached
    objectStatus = 503;
    await expect(svc.sync(data())).rejects.toBeInstanceOf(WalletHttpError);
  });

  it('a deleted card is pushed INACTIVE with no name and zero points', () => {
    const url = new GoogleWalletService().saveUrl(
      data({ status: 'deleted', customerName: null }),
    )!;
    const obj = decode(url.slice(SAVE_URL.length)).payload.payload
      .loyaltyObjects[0];
    expect(obj).toMatchObject({
      state: 'INACTIVE',
      accountName: 'Cartão excluído',
      loyaltyPoints: { balance: { string: '0/10' } },
    });
  });

  describe('stamp card (per_visit, goal <= 12)', () => {
    const API = 'https://api.softv.test/api';
    const of = (program: Partial<LoyaltyProgram>, points = 3) => {
      const d = data({ points });
      return { ...d, program: { ...d.program, ...program } as LoyaltyProgram };
    };
    const object = (d: PassData, apiUrl: string | undefined = API) =>
      loyaltyObject(
        googleConfigFromEnv({ ...ENV, LOYALTY_PUBLIC_API_URL: apiUrl })!,
        d,
      );

    it('shows visits and the hero image for the current count', () => {
      expect(object(of({ goal: 7 }))).toMatchObject({
        loyaltyPoints: { label: 'Visitas', balance: { string: '3/7' } },
        heroImage: {
          sourceUri: { uri: `${API}/public/loyalty/stamps/7/3.png?c=aa3300` },
          contentDescription: {
            defaultValue: { language: 'pt-BR', value: '3 de 7 visitas' },
          },
        },
      });
    });

    it('omits the hero image without an https API base', () => {
      for (const url of ['', 'http://localhost:3000/api']) {
        expect(object(of({ goal: 7 }), url).loyaltyPoints.label).toBe(
          'Visitas',
        );
        expect(object(of({ goal: 7 }), url)).toHaveProperty(
          'heroImage',
          undefined,
        );
      }
    });

    it('per_amount and goal 13 stay in points mode', () => {
      for (const program of [
        { ruleType: 'per_amount' as const, goal: 7 },
        { goal: 13 },
      ]) {
        const o = object(of(program));
        expect(o.loyaltyPoints).toEqual({
          label: 'Pontos',
          balance: { int: 3 },
        });
        expect(o).not.toHaveProperty('heroImage');
      }
    });

    it('sync PATCH sends the new image and nulls what the other mode left', async () => {
      process.env.LOYALTY_PUBLIC_API_URL = API;
      const bodies: Record<string, unknown>[] = [];
      jest.spyOn(global, 'fetch').mockImplementation((url, init) => {
        if (String(url).includes('loyaltyObject'))
          bodies.push(JSON.parse(init!.body as string));
        return Promise.resolve(
          new Response('{"access_token":"at","expires_in":3600}'),
        );
      });
      const svc = new GoogleWalletService();
      await svc.sync(of({ goal: 7 }, 4));
      await svc.sync(of({ goal: 13 }, 4));
      expect(bodies[0]).toMatchObject({
        loyaltyPoints: { balance: { string: '4/7', int: null } },
        heroImage: {
          sourceUri: { uri: `${API}/public/loyalty/stamps/7/4.png?c=aa3300` },
        },
      });
      expect(bodies[1]).toMatchObject({
        loyaltyPoints: { balance: { int: 4, string: null } },
        heroImage: null,
      });
    });
  });
});
