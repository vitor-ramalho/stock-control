/**
 * Dev-only demo data for the cobranca module (GIF / manual QA). Idempotent by slug: deletes and
 * recreates the `oficina-exemplo` tenant. Refuses NODE_ENV=production.
 * Run: npm run seed:cobranca
 */
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { ChargesService } from '../modules/cobranca/charges.service';
import { ChargeSettingsService } from '../modules/cobranca/charge-settings.service';
import { DEFAULT_TEMPLATES } from '../modules/cobranca/reminders';
import { EntitlementsService } from '../modules/entitlements/entitlements.service';
import { ModuleKey } from '../modules/entitlements/module-keys';
import { addDays } from '../modules/finance/finance-schedule';
import { FinanceService } from '../modules/finance/finance.service';
import { PaymentMethod } from '../modules/pos/entities/sale.entity';
import { localDay } from '../modules/recurrence/recurrence-schedule';
import { ServiceOrderItemType } from '../modules/service-orders/entities/service-order-item.entity';
import { ServiceOrdersService } from '../modules/service-orders/service-orders.service';

const SLUG = 'oficina-exemplo';
const EMAIL = 'admin@oficina-exemplo.test';
const PASSWORD = 'Demo@123';

async function wipe(ds: DataSource) {
  const [t] = await ds.query<{ id: string }[]>(
    `SELECT id FROM tenants WHERE slug = $1`,
    [SLUG],
  );
  if (!t) return;
  await ds.query(
    `DELETE FROM recurring_runs WHERE "contractId" IN (SELECT id FROM recurring_contracts WHERE "tenantId" = $1)`,
    [t.id],
  );
  for (const table of [
    'charge_reminders',
    'charges',
    'charge_settings',
    'financial_entries',
    'financial_title_payments',
    'financial_titles',
    'financial_categories',
    'recurring_contracts',
    'sales',
    'service_orders',
    'tenant_sequences',
    'cash_registers',
    'customers',
    'backoffice_audit_log',
    'users',
  ]) {
    await ds.query(`DELETE FROM ${table} WHERE "tenantId" = $1`, [t.id]);
  }
  await ds.query(`DELETE FROM tenants WHERE id = $1`, [t.id]);
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'seed:cobranca is dev-only and refuses NODE_ENV=production',
    );
  }
  process.env.RECURRENCE_JOB_DISABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);
    const finance = app.get(FinanceService);
    const charges = app.get(ChargesService, { strict: false });
    const settings = app.get(ChargeSettingsService, { strict: false });
    const orders = app.get(ServiceOrdersService);
    const entitlements = app.get(EntitlementsService);

    await wipe(ds);
    const [tenant] = await ds.query<{ id: string }[]>(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ('Oficina Exemplo', $1, true) RETURNING id`,
      [SLUG],
    );
    const tenantId = tenant.id;
    const hash = await bcrypt.hash(PASSWORD, 10);
    const [admin] = await ds.query<{ id: string }[]>(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'Admin Demo','admin',true,$3) RETURNING id`,
      [tenantId, EMAIL, hash],
    );
    const userId = admin.id;
    for (const m of [
      ModuleKey.CAIXA,
      ModuleKey.PDV,
      ModuleKey.ESTOQUE,
      ModuleKey.SERVICOS,
      ModuleKey.FINANCEIRO,
      ModuleKey.COBRANCA,
    ]) {
      await entitlements.set(userId, tenantId, m, true);
    }
    await settings.upsert(tenantId, userId, {
      pixKeyType: 'cnpj',
      pixKey: '11222333000181',
      merchantName: 'Oficina Exemplo',
      merchantCity: 'Pedro Leopoldo',
      templates: DEFAULT_TEMPLATES,
      reminderOffsets: [-3, 0, 3, 7],
      feesEnabled: true,
      finePct: 2,
      interestPctMonth: 1,
    });

    const today = localDay(new Date()).date;
    const [{ id: categoryId }] = await ds.query<{ id: string }[]>(
      `SELECT id FROM financial_categories WHERE "tenantId" = $1 AND name = 'Serviços'`,
      [tenantId],
    );
    const customer = async (name: string, phone: string | null) =>
      (
        await ds.query<{ id: string }[]>(
          `INSERT INTO customers ("tenantId", name, phone, "isActive") VALUES ($1,$2,$3,true) RETURNING id`,
          [tenantId, name, phone],
        )
      )[0].id;
    const ana = await customer('Ana Souza', '(31) 99111-2233');
    const bruno = await customer('Bruno Alves', '(31) 99222-3344');
    const carla = await customer('Carla Dias', '(31) 99333-4455');
    const diego = await customer('Diego Lima', '(31) 99444-5566');
    const eva = await customer('Eva Martins', null);

    const receber = async (
      customerId: string,
      description: string,
      amount: number,
      dueOffset: number,
    ) =>
      (
        await finance.createTitles(
          tenantId,
          {
            type: 'receber',
            description,
            categoryId,
            customerId,
            dueDate: addDays(today, dueOffset),
            amount,
          },
          userId,
        )
      )[0];

    const late10 = await receber(ana, 'Revisão completa', 450, -10);
    await receber(ana, 'Troca de óleo', 180, -3);
    const partial = await receber(bruno, 'Manutenção preventiva', 300, 0);
    await finance.settle(
      tenantId,
      partial.id,
      { amount: 100, paymentMethod: PaymentMethod.PIX },
      userId,
    );
    await receber(carla, 'Alinhamento', 250, 3);
    await receber(diego, 'Balanceamento', 120, 3);
    await receber(eva, 'Diagnóstico', 120, 3);
    const paid = await receber(carla, 'Serviço quitado', 90, -1);
    await finance.settle(
      tenantId,
      paid.id,
      { amount: 90, paymentMethod: PaymentMethod.PIX },
      userId,
    );
    const cancelled = await receber(diego, 'Serviço cancelado', 70, 2);
    await finance.cancelTitle(tenantId, cancelled.id);

    // OS billed a prazo; the API rejects past due dates, so age it directly (due 3 days ago)
    const o = await orders.create(
      tenantId,
      {
        customerId: bruno,
        items: [
          {
            type: ServiceOrderItemType.SERVICE,
            description: 'Serviço técnico',
            quantity: 1,
            unitPrice: 220,
          },
        ],
      },
      userId,
    );
    await orders.start(tenantId, o.id);
    await orders.conclude(tenantId, o.id);
    await orders.bill(tenantId, o.id, { dueDate: addDays(today, 30) }, userId);
    await ds.query(
      `UPDATE financial_titles SET "dueDate" = $2 WHERE "tenantId" = $1 AND "originId" = $3`,
      [tenantId, addDays(today, -3), o.id],
    );

    // two ready-made public links for the GIF: the long overdue one and the partially paid one
    for (const id of [late10.id, partial.id]) {
      const view = await charges.create(tenantId, userId, id);
      console.log(`  link ${view.title.description}: ${view.link}`);
    }
    console.log(`\nTenant: ${SLUG}  login: ${EMAIL} / ${PASSWORD}`);
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
