/**
 * Dev-only demo data for the financeiro module (GIF / manual QA). Idempotent by slug:
 * deletes and recreates the `demo-financeiro` tenant. Refuses NODE_ENV=production.
 * Run: npm run seed:financeiro
 */
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { EntitlementsService } from '../modules/entitlements/entitlements.service';
import { ModuleKey } from '../modules/entitlements/module-keys';
import { FinanceReportsService } from '../modules/finance/finance-reports.service';
import { addDays, addMonthsClamped } from '../modules/finance/finance-schedule';
import { FinanceService } from '../modules/finance/finance.service';
import { toCents } from '../modules/finance/money';
import { PaymentMethod } from '../modules/pos/entities/sale.entity';
import { localDay } from '../modules/recurrence/recurrence-schedule';
import { ServiceOrdersService } from '../modules/service-orders/service-orders.service';
import { ServiceOrderItemType } from '../modules/service-orders/entities/service-order-item.entity';

const SLUG = 'demo-financeiro';
const EMAIL = 'admin@demo-financeiro.test';
const PASSWORD = 'Demo@123';
const fmt = (n: number) => n.toFixed(2).replace('.', ',');

async function wipe(ds: DataSource) {
  const [t] = await ds.query<{ id: string }[]>(
    `SELECT id FROM tenants WHERE slug = $1`,
    [SLUG],
  );
  if (!t) return;
  const run = (table: string) =>
    ds.query(`DELETE FROM ${table} WHERE "tenantId" = $1`, [t.id]);
  await ds.query(
    `DELETE FROM recurring_runs WHERE "contractId" IN (SELECT id FROM recurring_contracts WHERE "tenantId" = $1)`,
    [t.id],
  );
  for (const table of [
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
    await run(table);
  }
  await ds.query(`DELETE FROM tenants WHERE id = $1`, [t.id]);
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'seed:financeiro is dev-only and refuses NODE_ENV=production',
    );
  }
  process.env.RECURRENCE_JOB_DISABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);
    const finance = app.get(FinanceService);
    const reports = app.get(FinanceReportsService);
    const orders = app.get(ServiceOrdersService);
    const entitlements = app.get(EntitlementsService);

    await wipe(ds);
    const [tenant] = await ds.query<{ id: string }[]>(
      `INSERT INTO tenants (name, slug, "isActive") VALUES ('Demo Financeiro', $1, true) RETURNING id`,
      [SLUG],
    );
    const tenantId = tenant.id;
    const hash = await bcrypt.hash(PASSWORD, 10);
    const [admin] = await ds.query<{ id: string }[]>(
      `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,'Admin Demo','admin',true,$3) RETURNING id`,
      [tenantId, EMAIL, hash],
    );
    const userId = admin.id;
    // financeiro goes through set() so its categories are seeded exactly like production
    for (const m of [
      ModuleKey.CAIXA,
      ModuleKey.PDV,
      ModuleKey.ESTOQUE,
      ModuleKey.SERVICOS,
      ModuleKey.FINANCEIRO,
    ]) {
      await entitlements.set(userId, tenantId, m, true);
    }

    const today = localDay(new Date());
    const cat = async (name: string) =>
      (
        await ds.query<{ id: string }[]>(
          `SELECT id FROM financial_categories WHERE "tenantId" = $1 AND name = $2`,
          [tenantId, name],
        )
      )[0].id;
    const customer = async (name: string) =>
      (
        await ds.query<{ id: string }[]>(
          `INSERT INTO customers ("tenantId", name, "isActive") VALUES ($1,$2,true) RETURNING id`,
          [tenantId, name],
        )
      )[0].id;

    // ---- payables ----
    const day5 = `${today.competence}-05`;
    const firstRent = today.day < 5 ? day5 : addMonthsClamped(day5, 1);
    const pagar = async (
      description: string,
      category: string,
      amount: number,
      dueDate: string,
      extra: object = {},
    ) =>
      finance.createTitles(
        tenantId,
        {
          type: 'pagar',
          description,
          categoryId: await cat(category),
          counterpartyName: description,
          dueDate,
          amount,
          ...extra,
        },
        userId,
      );
    await pagar('Aluguel', 'Aluguel', 1500, firstRent, {
      counterpartyName: 'Imobiliária Central',
      schedule: { mode: 'repetir', count: 12 },
    });
    await pagar('Fornecedor X', 'Fornecedores', 900, addDays(today.date, 7), {
      schedule: { mode: 'parcelas', count: 3 },
    });
    await pagar(
      'Energia',
      'Energia/Água/Internet',
      280,
      addDays(today.date, -3),
    );
    await pagar('Internet', 'Energia/Água/Internet', 120, today.date);
    const [contador] = await pagar(
      'Contador',
      'Outras despesas',
      450,
      today.date,
    );
    await finance.settle(
      tenantId,
      contador.id,
      { amount: 450, paymentMethod: PaymentMethod.PIX },
      userId,
    );

    // ---- receivables ----
    const mkOs = async (customerName: string, price: number) => {
      const o = await orders.create(
        tenantId,
        {
          customerId: await customer(customerName),
          items: [
            {
              type: ServiceOrderItemType.SERVICE,
              description: 'Serviço técnico',
              quantity: 1,
              unitPrice: price,
            },
          ],
        },
        userId,
      );
      await orders.start(tenantId, o.id);
      await orders.conclude(tenantId, o.id);
      return o.id;
    };
    const osLate = await mkOs('Maria Souza', 300);
    await orders.bill(
      tenantId,
      osLate,
      { dueDate: addDays(today.date, 30) },
      userId,
    );
    // the API rejects past due dates on purpose, so age this one directly
    await ds.query(
      `UPDATE financial_titles SET "dueDate" = $2 WHERE "tenantId" = $1 AND "originId" = $3`,
      [tenantId, addDays(today.date, -2), osLate],
    );
    const osSoon = await mkOs('João Pereira', 450);
    await orders.bill(
      tenantId,
      osSoon,
      { dueDate: addDays(today.date, 10) },
      userId,
    );

    const receber = async (
      description: string,
      amount: number,
      dueDate: string,
    ) =>
      (
        await finance.createTitles(
          tenantId,
          {
            type: 'receber',
            description,
            categoryId: await cat('Outras receitas'),
            customerId: await customer(description),
            dueDate,
            amount,
          },
          userId,
        )
      )[0];
    const partial = await receber(
      'Cliente Parcial',
      600,
      addDays(today.date, 5),
    );
    await finance.settle(
      tenantId,
      partial.id,
      { amount: 200, paymentMethod: PaymentMethod.PIX },
      userId,
    );
    const paid = await receber('Cliente Quitado', 350, today.date);
    await finance.settle(
      tenantId,
      paid.id,
      { amount: 350, paymentMethod: PaymentMethod.PIX },
      userId,
    );

    // ---- closed sales (this and last month) ----
    const [reg] = await ds.query<{ id: string }[]>(
      `INSERT INTO cash_registers ("tenantId", "userId", status, "closedAt") VALUES ($1,$2,'closed', now()) RETURNING id`,
      [tenantId, userId],
    );
    const lastMonth = localDay(
      new Date(`${addDays(`${today.competence}-01`, -1)}T12:00:00Z`),
    ).competence;
    const methods = ['cash', 'pix', 'credit_card', 'debit_card'];
    let salesThisMonth = 0;
    for (let i = 0; i < 15; i++) {
      const thisMonth = i < 8;
      const dd = thisMonth ? Math.max(1, today.day - i) : 3 + (i - 8) * 3;
      const total = 40 + ((i * 37) % 160) + (i % 2 ? 0.9 : 0);
      if (thisMonth) salesThisMonth += toCents(total);
      await ds.query(
        `INSERT INTO sales ("tenantId", "cashRegisterId", "userId", total, status, "paymentMethod", "createdAt")
         VALUES ($1,$2,$3,$4,'closed',$5,$6)`,
        [
          tenantId,
          reg.id,
          userId,
          total,
          methods[i % 4],
          `${thisMonth ? today.competence : lastMonth}-${String(dd).padStart(2, '0')}T15:00:00Z`,
        ],
      );
    }

    // ---- verification: independent expectation vs the report ----
    const dre = await reports.dre(tenantId, today.competence);
    const expectedReceitas = salesThisMonth + toCents(200) + toCents(350);
    const expectedDespesas = toCents(450);
    const ok =
      toCents(dre.totalReceitas) === expectedReceitas &&
      toCents(dre.totalDespesas) === expectedDespesas;
    console.log(`\nTenant: ${SLUG}  login: ${EMAIL} / ${PASSWORD}`);
    console.log(`DRE ${today.competence} (cash basis)`);
    for (const r of dre.receitas)
      console.log(`  + ${r.category}: ${fmt(r.amount)}`);
    for (const d of dre.despesas)
      console.log(`  - ${d.category}: ${fmt(d.amount)}`);
    console.log(
      `  Receitas ${fmt(dre.totalReceitas)}  Despesas ${fmt(dre.totalDespesas)}  Resultado ${fmt(dre.result)}`,
    );
    console.log(
      `  Expected by hand: receitas ${fmt(expectedReceitas / 100)} (sales ${fmt(salesThisMonth / 100)} + 200,00 + 350,00), despesas ${fmt(expectedDespesas / 100)} -> ${ok ? 'MATCH' : 'MISMATCH'}`,
    );
    if (!ok) process.exitCode = 1;
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
