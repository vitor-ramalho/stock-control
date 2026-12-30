import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createSign } from 'crypto';
import { readFileSync } from 'fs';
import {
  firstName,
  isStampCard,
  PassData,
  passProgress,
  ruleText,
  stampFilled,
} from './loyalty-view';

export interface GoogleWalletConfig {
  issuerId: string;
  serviceAccountEmail: string;
  privateKeyPem: string;
  origins: string[];
  defaultLogoUrl: string;
  /** Public API base (ends in /api) for the stamp hero image; Google fetches it, so https only. */
  apiUrl: string | null;
}

const SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://walletobjects.googleapis.com/walletobjects/v1';
export const SAVE_URL = 'https://pay.google.com/gp/v/save/';

const keyFiles = new Map<string, { email: string; key: string } | null>();
const log = new Logger('GoogleWallet');

/**
 * Service-account JSON read at runtime only (kept outside any repo); its content is never logged.
 * Cached per path: config is read on every request.
 */
function serviceAccountFile(path: string) {
  if (!keyFiles.has(path)) {
    try {
      const j = JSON.parse(readFileSync(path, 'utf8')) as {
        client_email?: unknown;
        private_key?: unknown;
      };
      keyFiles.set(
        path,
        typeof j.client_email === 'string' && typeof j.private_key === 'string'
          ? { email: j.client_email, key: j.private_key }
          : null,
      );
    } catch {
      keyFiles.set(path, null);
    }
    if (!keyFiles.get(path)) {
      log.warn(
        'LOYALTY_GOOGLE_SA_KEY_FILE unreadable or not a service-account key',
      );
    }
  }
  return keyFiles.get(path) ?? null;
}

/** null = Google Wallet not configured: enrollment falls back to the web card (CONTRACT decision 5). */
export function googleConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): GoogleWalletConfig | null {
  const issuerId = env.LOYALTY_GOOGLE_ISSUER_ID;
  const file = env.LOYALTY_GOOGLE_SA_KEY_FILE
    ? serviceAccountFile(env.LOYALTY_GOOGLE_SA_KEY_FILE)
    : null;
  const serviceAccountEmail = file?.email ?? env.LOYALTY_GOOGLE_SA_EMAIL;
  const key = file?.key ?? env.LOYALTY_GOOGLE_SA_PRIVATE_KEY;
  const defaultLogoUrl = env.LOYALTY_GOOGLE_DEFAULT_LOGO_URL;
  if (!issuerId || !serviceAccountEmail || !key || !defaultLogoUrl) return null;
  return {
    issuerId,
    serviceAccountEmail,
    privateKeyPem: key.replace(/\\n/g, '\n'),
    origins: (env.LOYALTY_GOOGLE_ORIGINS || env.FRONTEND_URL || '') // compose passes unset vars as ""
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    defaultLogoUrl,
    apiUrl: env.LOYALTY_PUBLIC_API_URL?.startsWith('https://')
      ? env.LOYALTY_PUBLIC_API_URL.replace(/\/$/, '')
      : null,
  };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

export function signJwtRs256(payload: object, privateKeyPem: string): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = createSign('RSA-SHA256')
    .update(`${head}.${body}`)
    .sign(privateKeyPem);
  return `${head}.${body}.${b64url(sig)}`;
}

// Google ids allow [A-Za-z0-9._-]; uuids already fit.
export const classId = (c: GoogleWalletConfig, tenantId: string) =>
  `${c.issuerId}.softv-${tenantId}`;
export const objectId = (c: GoogleWalletConfig, serial: string) =>
  `${c.issuerId}.card-${serial}`;

/**
 * Nearby Passes notifications (Google, since 14/10/2025): `merchantLocations` on class and object, up to
 * 10 each; the deprecated `locations` never triggers. Google picks radius, dwell time and the text.
 */
function merchantLocations(d: PassData) {
  const { lat, lng } = d.program;
  return lat != null && lng != null
    ? [{ latitude: lat, longitude: lng }]
    : undefined;
}

export function loyaltyClass(c: GoogleWalletConfig, d: PassData) {
  return {
    id: classId(c, d.program.tenantId),
    issuerName: d.tenantName.slice(0, 60),
    programName: d.program.name,
    programLogo: {
      sourceUri: { uri: d.program.logoUrl ?? c.defaultLogoUrl },
      contentDescription: {
        defaultValue: { language: 'pt-BR', value: d.program.name },
      },
    },
    hexBackgroundColor: d.program.color,
    reviewStatus: 'UNDER_REVIEW',
    countryCode: 'BR',
    merchantLocations: merchantLocations(d),
  };
}

/** Visit counter and stamp grid image; the URL carries the count, so each visit changes it. */
function stampFields(c: GoogleWalletConfig, d: PassData, points: number) {
  const { goal, color } = d.program;
  const filled = stampFilled(points, goal);
  return {
    loyaltyPoints: {
      label: 'Visitas',
      balance: { string: `${filled}/${goal}` },
    },
    heroImage: c.apiUrl
      ? {
          sourceUri: {
            uri: `${c.apiUrl}/public/loyalty/stamps/${goal}/${filled}.png?c=${color.slice(1)}`,
          },
          contentDescription: {
            defaultValue: {
              language: 'pt-BR',
              value: `${filled} de ${goal} visitas`,
            },
          },
        }
      : undefined,
  };
}

export function loyaltyObject(c: GoogleWalletConfig, d: PassData) {
  const active = d.card.status === 'active';
  const points = active ? d.card.points : 0;
  return {
    id: objectId(c, d.card.serial),
    classId: classId(c, d.program.tenantId),
    state: active ? 'ACTIVE' : 'INACTIVE',
    accountId: d.card.serial,
    accountName: active ? firstName(d.card.customerName) : 'Cartão excluído',
    ...(isStampCard(d.program)
      ? stampFields(c, d, points)
      : { loyaltyPoints: { label: 'Pontos', balance: { int: points } } }),
    barcode: { type: 'QR_CODE', value: d.card.serial },
    textModulesData: [
      { id: 'meta', header: 'Meta', body: passProgress(d) },
      { id: 'premio', header: 'Prêmio', body: d.program.rewardDescription },
      { id: 'regra', header: 'Como funciona', body: ruleText(d.program) },
      ...(d.program.contactText
        ? [{ id: 'contato', header: 'Contato', body: d.program.contactText }]
        : []),
    ],
    linksModuleData: active
      ? { uris: [{ id: 'cartao', uri: d.cardUrl, description: 'Meu cartão' }] }
      : undefined,
    merchantLocations: merchantLocations(d),
  };
}

export class WalletHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

@Injectable()
export class GoogleWalletService implements OnModuleInit {
  private readonly log = new Logger('GoogleWallet');
  private token: { value: string; exp: number } | null = null;

  /** One boot line for the deploy smoke: names of missing variables only, never values. */
  onModuleInit() {
    if (this.config) {
      this.log.log('Google Wallet enabled');
      return;
    }
    const env = process.env;
    const missing = [
      !env.LOYALTY_GOOGLE_ISSUER_ID && 'LOYALTY_GOOGLE_ISSUER_ID',
      !env.LOYALTY_GOOGLE_SA_KEY_FILE &&
        !(env.LOYALTY_GOOGLE_SA_EMAIL && env.LOYALTY_GOOGLE_SA_PRIVATE_KEY) &&
        'LOYALTY_GOOGLE_SA_KEY_FILE',
      !env.LOYALTY_GOOGLE_DEFAULT_LOGO_URL && 'LOYALTY_GOOGLE_DEFAULT_LOGO_URL',
    ].filter(Boolean);
    this.log.log(
      `Google Wallet disabled (web card only)${missing.length ? `: missing ${missing.join(', ')}` : ': key file unreadable'}`,
    );
  }

  get config(): GoogleWalletConfig | null {
    return googleConfigFromEnv();
  }

  /** "Save to Google Wallet": class + object in the JWT, so Google creates both on first save. */
  saveUrl(d: PassData): string | null {
    const c = this.config;
    if (!c) return null;
    const jwt = signJwtRs256(
      {
        iss: c.serviceAccountEmail,
        aud: 'google',
        typ: 'savetowallet',
        iat: Math.floor(Date.now() / 1000),
        origins: c.origins,
        payload: {
          loyaltyClasses: [loyaltyClass(c, d)],
          loyaltyObjects: [loyaltyObject(c, d)],
        },
      },
      c.privateKeyPem,
    );
    return SAVE_URL + jwt;
  }

  /** Creates the tenant's LoyaltyClass up front (smoke / publishing request); updates it if it exists. */
  async ensureClass(d: PassData): Promise<'created' | 'updated' | 'disabled'> {
    const c = this.config;
    if (!c) return 'disabled';
    const body = loyaltyClass(c, d);
    const created = await this.call('POST', '/loyaltyClass', body, [409]);
    if (created !== 409) return 'created';
    await this.call('PATCH', `/loyaltyClass/${body.id}`, body);
    return 'updated';
  }

  /** Pushes the card's current state; a 404 means the customer never saved it (nothing to update). */
  async sync(d: PassData): Promise<'patched' | 'not_saved' | 'disabled'> {
    const c = this.config;
    if (!c) return 'disabled';
    const cls = await this.call(
      'PATCH',
      `/loyaltyClass/${classId(c, d.program.tenantId)}`,
      loyaltyClass(c, d),
    );
    if (cls === 404) return 'not_saved';
    const next = loyaltyObject(c, d);
    // PATCH merges: explicit nulls drop what the other mode left behind (int/string balance, hero).
    const obj = await this.call(
      'PATCH',
      `/loyaltyObject/${objectId(c, d.card.serial)}`,
      {
        heroImage: null,
        ...next,
        loyaltyPoints: {
          ...next.loyaltyPoints,
          balance: {
            int: null,
            string: null,
            ...next.loyaltyPoints.balance,
          },
        },
      },
    );
    return obj === 404 ? 'not_saved' : 'patched';
  }

  private async call(
    method: string,
    path: string,
    body: object,
    accept: number[] = [404],
  ): Promise<number> {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (res.ok || accept.includes(res.status)) return res.status;
    // Google's error text (no credentials in it) helps debugging; it never contains the key.
    const detail = await res
      .json()
      .then((j: { error?: { message?: string } }) => j.error?.message ?? '')
      .catch(() => '');
    throw new WalletHttpError(
      res.status,
      `Google ${method} ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`,
    );
  }

  private async accessToken(): Promise<string> {
    const c = this.config!;
    const now = Math.floor(Date.now() / 1000);
    if (this.token && this.token.exp - 60 > now) return this.token.value;
    const assertion = signJwtRs256(
      {
        iss: c.serviceAccountEmail,
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      },
      c.privateKeyPem,
    );
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!res.ok) {
      this.log.warn(`token request failed: ${res.status}`);
      throw new WalletHttpError(res.status, `Google token ${res.status}`);
    }
    const json = (await res.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.token = { value: json.access_token, exp: now + json.expires_in };
    return json.access_token;
  }
}
