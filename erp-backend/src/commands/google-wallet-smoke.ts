/**
 * Dev-only real smoke against Google Wallet (Demo Mode): creates the LoyaltyClass of a seeded tenant and
 * prints one "Save to Google Wallet" link. Needs LOYALTY_GOOGLE_* in env (key read from the key file at
 * runtime, never printed). Usage: npm run smoke:google-wallet [-- <slug>]   (default cafe-fidelidade)
 */
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { GoogleWalletService } from '../modules/loyalty/google-wallet.service';
import { LoyaltyService } from '../modules/loyalty/loyalty.service';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('smoke:google-wallet is dev-only');
  }
  process.env.RECURRENCE_JOB_DISABLED = 'true';
  process.env.LOYALTY_OUTBOX_DISABLED = 'true';
  const slug = process.argv[2] ?? 'cafe-fidelidade';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const google = app.get(GoogleWalletService);
    if (!google.config) {
      throw new Error(
        'Google Wallet not configured: LOYALTY_GOOGLE_ISSUER_ID, LOYALTY_GOOGLE_SA_KEY_FILE (or _SA_EMAIL + _SA_PRIVATE_KEY) and LOYALTY_GOOGLE_DEFAULT_LOGO_URL',
      );
    }
    const [card] = await app.get(DataSource).query<{ id: string }[]>(
      `SELECT c.id FROM loyalty_cards c JOIN tenants t ON t.id = c."tenantId"
         WHERE t.slug = $1 AND c.status = 'active' ORDER BY c."createdAt" LIMIT 1`,
      [slug],
    );
    if (!card)
      throw new Error(`no active card in ${slug}: run seed:fidelidade`);
    const d = await app.get(LoyaltyService).passData({ cardId: card.id });
    if (!d) throw new Error('card not found');
    console.log(`LoyaltyClass: ${await google.ensureClass(d)}`);
    console.log(`Save link (card of ${d.card.customerName?.split(' ')[0]}):`);
    console.log(google.saveUrl(d));
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
