import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { connect } from 'http2';
import * as forge from 'node-forge';
import { firstName, PassData, passProgress, ruleText } from './loyalty-view';
import { rgb, solidPng, zipStored } from './pkpass-files';
import { WalletHttpError } from './google-wallet.service';

export interface AppleConfig {
  passTypeId: string;
  teamId: string;
  certPem: string;
  keyPem: string;
  keyPassphrase?: string;
  wwdrPem: string;
  webServiceUrl: string;
  apnsHost: string;
}

const pem = (v: string) => v.replace(/\\n/g, '\n');

/** CONTRACT decision 5: Apple stays off until LOYALTY_APPLE_ENABLED=true and every secret is in env. */
export function appleConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): AppleConfig | null {
  if (env.LOYALTY_APPLE_ENABLED !== 'true') return null;
  const {
    LOYALTY_APPLE_PASS_TYPE_ID: passTypeId,
    LOYALTY_APPLE_TEAM_ID: teamId,
    LOYALTY_APPLE_CERT_PEM: cert,
    LOYALTY_APPLE_KEY_PEM: key,
    LOYALTY_APPLE_WWDR_PEM: wwdr,
    LOYALTY_PUBLIC_API_URL: api,
  } = env;
  if (!passTypeId || !teamId || !cert || !key || !wwdr || !api) return null;
  return {
    passTypeId,
    teamId,
    certPem: pem(cert),
    keyPem: pem(key),
    keyPassphrase: env.LOYALTY_APPLE_KEY_PASSPHRASE || undefined,
    wwdrPem: pem(wwdr),
    webServiceUrl: `${api.replace(/\/$/, '')}/passkit`,
    apnsHost: env.LOYALTY_APPLE_APNS_HOST || 'https://api.push.apple.com',
  };
}

export function passJson(c: AppleConfig, d: PassData) {
  const active = d.card.status === 'active';
  const { lat, lng } = d.program;
  const back = [
    { key: 'premio', label: 'Prêmio', value: d.program.rewardDescription },
    { key: 'regra', label: 'Como funciona', value: ruleText(d.program) },
    ...(d.program.termsText
      ? [{ key: 'regras', label: 'Regras', value: d.program.termsText }]
      : []),
    ...(d.program.contactText
      ? [{ key: 'contato', label: 'Contato', value: d.program.contactText }]
      : []),
    ...(active
      ? [{ key: 'link', label: 'Meu cartão na web', value: d.cardUrl }]
      : []),
  ];
  return {
    formatVersion: 1,
    passTypeIdentifier: c.passTypeId,
    teamIdentifier: c.teamId,
    serialNumber: d.card.serial,
    organizationName: d.tenantName.slice(0, 60),
    description: `Cartão fidelidade ${d.program.name}`,
    logoText: d.program.name,
    backgroundColor: rgb(d.program.color),
    foregroundColor: 'rgb(255,255,255)',
    labelColor: 'rgb(255,255,255)',
    webServiceURL: c.webServiceUrl,
    authenticationToken: d.card.authToken,
    voided: !active,
    barcodes: [
      {
        format: 'PKBarcodeFormatQR',
        message: d.card.serial,
        messageEncoding: 'iso-8859-1',
      },
    ],
    // Etapa 6: lock-screen relevance near the store (native, no GPS tracking by softV).
    ...(lat != null && lng != null
      ? {
          locations: [
            {
              latitude: lat,
              longitude: lng,
              relevantText:
                d.program.relevantText ||
                `Você está perto de ${d.program.name}: mostre seu cartão!`,
            },
          ],
          maxDistance: d.program.radiusM,
        }
      : {}),
    storeCard: {
      primaryFields: [
        {
          key: 'points',
          label: 'PONTOS',
          value: active ? d.card.points : 0,
          changeMessage: 'Agora você tem %@ pontos',
        },
      ],
      secondaryFields: [{ key: 'meta', label: 'META', value: passProgress(d) }],
      auxiliaryFields: [
        {
          key: 'cliente',
          label: 'CLIENTE',
          value: active ? firstName(d.card.customerName) : '—',
        },
      ],
      backFields: back,
    },
  };
}

/** PKCS#7 detached signature of manifest.json: pass cert + key, with the Apple WWDR intermediate. */
export function signManifest(c: AppleConfig, manifest: Buffer): Buffer {
  const cert = forge.pki.certificateFromPem(c.certPem);
  const key = c.keyPassphrase
    ? forge.pki.decryptRsaPrivateKey(c.keyPem, c.keyPassphrase)
    : forge.pki.privateKeyFromPem(c.keyPem);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifest.toString('binary'));
  p7.addCertificate(cert);
  p7.addCertificate(forge.pki.certificateFromPem(c.wwdrPem));
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign({ detached: true });
  return Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary');
}

const LOGO_MAX_BYTES = 512 * 1024;

@Injectable()
export class ApplePassService {
  private readonly log = new Logger('AppleWallet');

  get config(): AppleConfig | null {
    return appleConfigFromEnv();
  }

  async build(d: PassData, logo?: Buffer | null): Promise<Buffer> {
    const c = this.config;
    if (!c) throw new Error('Apple Wallet disabled');
    const files: { name: string; data: Buffer }[] = [
      { name: 'pass.json', data: Buffer.from(JSON.stringify(passJson(c, d))) },
      { name: 'icon.png', data: solidPng(29, d.program.color) },
      { name: 'icon@2x.png', data: solidPng(58, d.program.color) },
    ];
    const logoPng =
      logo === undefined ? await this.fetchLogo(d.program.logoUrl) : logo;
    if (logoPng) files.push({ name: 'logo.png', data: logoPng });
    const manifest = Buffer.from(
      JSON.stringify(
        Object.fromEntries(
          files.map((f) => [
            f.name,
            createHash('sha1').update(f.data).digest('hex'),
          ]),
        ),
      ),
    );
    files.push({ name: 'manifest.json', data: manifest });
    files.push({ name: 'signature', data: signManifest(c, manifest) });
    return zipStored(files);
  }

  /** Q5: the https logo is fetched at build time (PNG only, 512 KB, 3 s); any failure = no logo. */
  private async fetchLogo(url: string | null): Promise<Buffer | null> {
    if (!url?.startsWith('https://')) return null;
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3000),
        redirect: 'error',
      });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.startsWith('image/png')) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length <= LOGO_MAX_BYTES ? buf : null;
    } catch {
      this.log.warn('logo fetch failed');
      return null;
    }
  }

  /** APNs for passes: empty payload, topic = pass type id, TLS with the Pass Type ID certificate. */
  async push(pushTokens: string[]): Promise<{ sent: number; gone: string[] }> {
    const c = this.config;
    if (!c || !pushTokens.length) return { sent: 0, gone: [] };
    const session = connect(c.apnsHost, {
      cert: c.certPem,
      key: c.keyPem,
      passphrase: c.keyPassphrase,
    });
    session.on('error', (e) => this.log.warn(`APNs session: ${e.message}`)); // request errors reject below
    try {
      const gone: string[] = [];
      let sent = 0;
      for (const token of pushTokens) {
        const status = await new Promise<number>((resolve, reject) => {
          const req = session.request({
            ':method': 'POST',
            ':path': `/3/device/${token}`,
            'apns-topic': c.passTypeId,
            'content-type': 'application/json',
          });
          req.on('response', (h) => resolve(Number(h[':status'])));
          req.on('error', reject);
          req.setTimeout(10_000, () => {
            req.close();
            reject(new WalletHttpError(504, 'APNs timeout'));
          });
          req.end('{}');
        });
        if (status === 200) sent++;
        else if (status === 410 || status === 400) gone.push(token);
        else throw new WalletHttpError(status, `APNs ${status}`);
      }
      return { sent, gone };
    } finally {
      session.close();
    }
  }
}
