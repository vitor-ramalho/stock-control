export type NfseTransmissionMode = 'NACIONAL' | 'STUB';

/** STUB is forbidden in production (mirrors the NFC-e MOCK rule). Outside production it is the default. */
export function resolveNfseMode(
  env: NodeJS.ProcessEnv = process.env,
): NfseTransmissionMode {
  const production = env.NODE_ENV === 'production';
  const mode = (
    env.NFSE_TRANSMISSION_MODE || (production ? 'NACIONAL' : 'STUB')
  ).toUpperCase();
  if (mode !== 'NACIONAL' && mode !== 'STUB') {
    throw new Error(
      `NFSE_TRANSMISSION_MODE must be NACIONAL or STUB (got "${mode}")`,
    );
  }
  if (mode === 'STUB' && production) {
    throw new Error('NFSE_TRANSMISSION_MODE=STUB is not allowed in production');
  }
  return mode;
}
