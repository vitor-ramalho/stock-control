import { createHash } from 'crypto';

export class NfceConfigError extends Error {
  constructor(message: string) {
    // "NFCE-CONFIG" makes the worker treat it as non-retryable (manual action).
    super(`NFCE-CONFIG: ${message}`);
  }
}

// shortcut: MG URLs not verified against SEFAZ-MG/NT; confirm in homologação before go-live
// Single table: UF -> tpAmb ('1' prod, '2' homolog) -> QR base URL + urlChave. Only MG is supported.
const NFCE_QR_URLS: Record<string, Record<'1' | '2', { urlQR: string; urlChave: string }>> = {
  MG: {
    '1': {
      urlQR: 'https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml',
      urlChave: 'https://portalsped.fazenda.mg.gov.br/portalnfce',
    },
    '2': {
      urlQR: 'https://hnfce.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml',
      urlChave: 'https://hnfce.fazenda.mg.gov.br/portalnfce',
    },
  },
};

/** cHashQRCode (QR v2.00 online): uppercase hex SHA-1 of `chave|2|tpAmb|cIdToken` + CSC. */
export function computeQrCodeHash(
  chave: string,
  tpAmb: string,
  cIdToken: string,
  csc: string,
): string {
  return createHash('sha1')
    .update(`${chave}|2|${tpAmb}|${cIdToken}${csc}`)
    .digest('hex')
    .toUpperCase();
}

export function buildNfceSupl(args: {
  uf: string;
  chave: string;
  tpAmb: '1' | '2';
  tpEmis: string;
  cscId: string;
  csc: string;
}): { qrCode: string; urlChave: string } {
  if (args.tpEmis !== '1') {
    throw new NfceConfigError('NFC-e contingency emission (tpEmis != 1) is not supported');
  }
  const urls = NFCE_QR_URLS[args.uf.toUpperCase()]?.[args.tpAmb];
  if (!urls) {
    throw new NfceConfigError(`NFC-e QR Code URLs not configured for UF ${args.uf}`);
  }
  const cIdToken = args.cscId.replace(/^0+/, '') || '0';
  const hash = computeQrCodeHash(args.chave, args.tpAmb, cIdToken, args.csc);
  return {
    qrCode: `${urls.urlQR}?p=${args.chave}|2|${args.tpAmb}|${cIdToken}|${hash}`,
    urlChave: urls.urlChave,
  };
}

/** Reads the QR Code URL back out of a built/signed NFC-e XML (for the DANFE). */
export function extractQrCodeUrl(xml: string): string | null {
  return xml.match(/<qrCode><!\[CDATA\[([^\]]+)\]\]><\/qrCode>/)?.[1] ?? null;
}
