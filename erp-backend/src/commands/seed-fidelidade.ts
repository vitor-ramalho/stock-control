/**
 * Dev-only demo data for the Fidelidade GIFs / manual QA. Idempotent by tenant slug (wipe + recreate).
 *   cafe-fidelidade     Fidelidade-only (plan "fidelidade"): admin@ and caixa@, 3 cards with history
 *   padaria-fidelidade  Essencial + fidelidade add-on: admin@, open cash register, products, a customer
 *                       whose phone has a card (PDV credit / cancellation reversal)
 * Login: <user>@<slug>.test / Demo@123. Refuses NODE_ENV=production. Run: npm run seed:fidelidade
 */
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { CashRegisterService } from '../modules/cash-register/cash-register.service';
import { LoyaltyLedgerService } from '../modules/loyalty/loyalty-ledger.service';
import { LoyaltyService } from '../modules/loyalty/loyalty.service';
import { UpsertProgramDto } from '../modules/loyalty/dto/loyalty.dto';
import { wipeTenant } from './wipe-tenant';

const PASSWORD = 'Demo@123';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'seed:fidelidade is dev-only and refuses NODE_ENV=production',
    );
  }
  process.env.RECURRENCE_JOB_DISABLED = 'true';
  process.env.LOYALTY_OUTBOX_DISABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);
    const loyalty = app.get(LoyaltyService);
    const ledger = app.get(LoyaltyLedgerService);
    const hash = await bcrypt.hash(PASSWORD, 10);
    const plan = async (slug: string) => {
      const [p] = await ds.query<{ id: string }[]>(
        `SELECT id FROM plans WHERE slug = $1`,
        [slug],
      );
      if (!p)
        throw new Error(`plan "${slug}" missing: run migration:run first`);
      return p.id;
    };

    async function tenant(
      slug: string,
      name: string,
      planSlug: string,
      users: [string, string, string][],
    ) {
      const [old] = await ds.query<{ id: string }[]>(
        `SELECT id FROM tenants WHERE slug = $1`,
        [slug],
      );
      if (old) await wipeTenant(ds, old.id);
      const [{ id }] = await ds.query<{ id: string }[]>(
        `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$2,true) RETURNING id`,
        [name, slug],
      );
      await ds.query(
        `INSERT INTO tenant_subscriptions ("tenantId","planId",status) VALUES ($1,$2,'ativo')`,
        [id, await plan(planSlug)],
      );
      const userIds: Record<string, string> = {};
      for (const [email, uname, role] of users) {
        const [u] = await ds.query<{ id: string }[]>(
          `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,$3,$4,true,$5) RETURNING id`,
          [id, `${email}@${slug}.test`, uname, role, hash],
        );
        userIds[role] = u.id;
      }
      return { id, users: userIds };
    }

    // 1) Fidelidade-only café
    const cafe = await tenant(
      'cafe-fidelidade',
      'Café da Praça',
      'fidelidade',
      [
        ['admin', 'Dona Rosa', 'admin'],
        ['caixa', 'Lucas (balcão)', 'cashier'],
      ],
    );
    await loyalty.upsertProgram(cafe.id, {
      name: 'Clube do Café',
      color: '#7c2d12',
      ruleType: 'per_visit',
      goal: 10,
      rewardDescription: 'Um café expresso grátis',
      redeemMode: 'reset',
      lat: -19.9245,
      lng: -43.9352,
      radiusM: 100,
      relevantText: 'Passou pelo Café da Praça? Seu ponto está te esperando!',
      contactText: 'WhatsApp (31) 3333-4444 · Praça da Liberdade, 10',
      termsText:
        'Um ponto por compra. 10 pontos valem um expresso. Pontos não expiram.',
    } as UpsertProgramDto);
    const cards: [string, string, number][] = [
      ['Maria Souza', '(31) 99999-0001', 8],
      ['João Lima', '(31) 99999-0002', 3],
      ['Ana Costa', '(31) 99999-0003', 10],
      ['Bruno Alves', '(31) 99999-0004', 10],
    ];
    for (const [name, phone, n] of cards) {
      const { card } = await loyalty.enroll('cafe-fidelidade', {
        name,
        phone,
        consent: true,
      });
      for (let i = 0; i < n; i++) {
        await ledger.credit({
          tenantId: cafe.id,
          card: { cardId: card.id },
          sourceRef: `manual:${randomUUID()}`,
          origin: 'manual',
          actorUserId: cafe.users.cashier,
        });
      }
      // Seeded history spread over the last days (the undo window only applies to new credits).
      await ds.query(
        `UPDATE loyalty_movements SET "createdAt" = now() - (random() * interval '20 days') - interval '1 hour'
         WHERE "cardId" = $1`,
        [card.id],
      );
    }

    // 2) Padaria with Caixa + Fidelidade add-on
    const pad = await tenant(
      'padaria-fidelidade',
      'Padaria Pão Quente',
      'essencial',
      [['admin', 'Seu Antônio', 'admin']],
    );
    for (const [module, enabled] of [
      ['fidelidade', true],
      ['nfce', false],
    ] as [string, boolean][]) {
      await ds.query(
        `INSERT INTO tenant_modules ("tenantId", module, enabled) VALUES ($1,$2,$3)`,
        [pad.id, module, enabled],
      );
    }
    await loyalty.upsertProgram(pad.id, {
      name: 'Pão Quente Fidelidade',
      color: '#b45309',
      ruleType: 'per_amount',
      amountPerPointCents: 1000,
      goal: 10,
      rewardDescription: 'Um bolo de fubá',
      redeemMode: 'subtract',
    } as UpsertProgramDto);
    for (const [n, sku, price, qty] of [
      ['Pão francês (10 un)', 'PAO-10', 12.5, 200],
      ['Bolo de fubá', 'BOLO-1', 25, 30],
      ['Café coado 300ml', 'CAFE-1', 6, 100],
    ] as [string, string, number, number][]) {
      await ds.query(
        `INSERT INTO products ("tenantId", name, sku, price, cost, quantity, "isActive") VALUES ($1,$2,$3,$4,$5,$6,true)`,
        [pad.id, n, sku, price, price / 2, qty],
      );
    }
    await ds.query(
      `INSERT INTO customers ("tenantId", name, phone, "isActive") VALUES ($1,'Carla Mendes','(31) 98888-0002',true)`,
      [pad.id],
    );
    await loyalty.enroll('padaria-fidelidade', {
      name: 'Carla Mendes',
      phone: '31988880002',
      consent: true,
    });
    await app
      .get(CashRegisterService)
      .openRegister({ initialBalance: 100 } as never, pad.users.admin, pad.id);

    console.log(`\nLogin: <user>@<slug>.test / ${PASSWORD}`);
    console.log(
      '  cafe-fidelidade     Fidelidade-only  admin@, caixa@   (adesão: /f?e=cafe-fidelidade)',
    );
    console.log(
      '  padaria-fidelidade  Caixa + Fidelidade  admin@ (caixa aberto; cliente Carla com cartão)',
    );
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
