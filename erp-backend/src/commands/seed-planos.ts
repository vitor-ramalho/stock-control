/**
 * Dev-only demo data for plans / trial / restricted mode (GIF / manual QA). Idempotent by tenant slug:
 * deletes and recreates each `*-exemplo` tenant below with dates relative to today (America/Sao_Paulo).
 * The tier plans themselves come from the migration (price 0, edit them in the backoffice).
 * Refuses NODE_ENV=production. Run: npm run seed:planos
 */
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { addDays } from '../modules/finance/finance-schedule';
import { localDay } from '../modules/recurrence/recurrence-schedule';
import { ServiceOrderItemType } from '../modules/service-orders/entities/service-order-item.entity';
import { ServiceOrdersService } from '../modules/service-orders/service-orders.service';

const PASSWORD = 'Demo@123';

interface DemoTenant {
  slug: string;
  name: string;
  plan: string;
  status: 'trial' | 'ativo' | 'inadimplente' | 'cancelado';
  /** days from today; negative = already expired */
  trialOffset?: number;
  users: ('manager' | 'cashier')[];
}

const TENANTS: DemoTenant[] = [
  {
    slug: 'mercadinho-exemplo',
    name: 'Mercadinho Exemplo',
    plan: 'essencial',
    status: 'ativo',
    users: ['manager', 'cashier'],
  },
  {
    slug: 'oficina-trial-exemplo',
    name: 'Oficina Trial Exemplo',
    plan: 'servicos',
    status: 'trial',
    trialOffset: 2,
    users: [],
  },
  {
    slug: 'padaria-exemplo',
    name: 'Padaria Exemplo',
    plan: 'essencial',
    status: 'trial',
    trialOffset: -2,
    users: [],
  },
  {
    slug: 'acougue-exemplo',
    name: 'Açougue Exemplo',
    plan: 'essencial',
    status: 'trial',
    trialOffset: -10,
    users: ['cashier'],
  },
  {
    slug: 'salao-exemplo',
    name: 'Salão Exemplo',
    plan: 'completo',
    status: 'inadimplente',
    users: [],
  },
  {
    slug: 'loja-legado-exemplo',
    name: 'Loja Legado Exemplo',
    plan: 'legado',
    status: 'ativo',
    users: [],
  },
];

async function wipe(ds: DataSource, tenantId: string) {
  const tables: { table_name: string }[] = await ds.query(
    `SELECT DISTINCT table_name FROM information_schema.columns
     WHERE column_name = 'tenantId' AND table_schema = 'public' AND table_name <> 'tenants'`,
  );
  let pending = tables.map((t) => t.table_name);
  // FKs between tenant tables: retry the failures until the dependencies are gone
  for (let pass = 0; pass < 8 && pending.length; pass++) {
    const next: string[] = [];
    for (const table of pending) {
      try {
        await ds.query(`DELETE FROM "${table}" WHERE "tenantId" = $1`, [
          tenantId,
        ]);
      } catch {
        next.push(table);
      }
    }
    pending = next;
  }
  if (pending.length) throw new Error(`could not wipe: ${pending.join(', ')}`);
  await ds.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed:planos is dev-only and refuses NODE_ENV=production');
  }
  process.env.RECURRENCE_JOB_DISABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);
    const orders = app.get(ServiceOrdersService);
    const today = localDay(new Date()).date;
    const hash = await bcrypt.hash(PASSWORD, 10);

    const plans = new Map(
      (
        await ds.query<{ id: string; slug: string }[]>(
          `SELECT id, slug FROM plans`,
        )
      ).map((p) => [p.slug, p.id]),
    );
    const planId = (slug: string) => {
      const id = plans.get(slug);
      if (!id)
        throw new Error(`plan "${slug}" missing: run migration:run first`);
      return id;
    };

    const ids = new Map<
      string,
      { tenantId: string; admin: string; cashier?: string }
    >();
    for (const t of TENANTS) {
      const [old] = await ds.query<{ id: string }[]>(
        `SELECT id FROM tenants WHERE slug = $1`,
        [t.slug],
      );
      if (old) await wipe(ds, old.id);
      const [{ id: tenantId }] = await ds.query<{ id: string }[]>(
        `INSERT INTO tenants (name, slug, "isActive") VALUES ($1,$2,true) RETURNING id`,
        [t.name, t.slug],
      );
      await ds.query(
        `INSERT INTO tenant_subscriptions ("tenantId","planId",status,"trialEndsAt") VALUES ($1,$2,$3,$4)`,
        [
          tenantId,
          planId(t.plan),
          t.status,
          t.trialOffset === undefined ? null : addDays(today, t.trialOffset),
        ],
      );
      const mkUser = async (email: string, name: string, role: string) =>
        (
          await ds.query<{ id: string }[]>(
            `INSERT INTO users ("tenantId", email, name, role, "isActive", password) VALUES ($1,$2,$3,$4,true,$5) RETURNING id`,
            [tenantId, `${email}@${t.slug}.test`, name, role, hash],
          )
        )[0].id;
      const admin = await mkUser('admin', 'Admin Demo', 'admin');
      let cashier: string | undefined;
      if (t.users.includes('manager'))
        await mkUser('gerente', 'Gerente Demo', 'manager');
      if (t.users.includes('cashier'))
        cashier = await mkUser('caixa', 'Caixa Demo', 'cashier');
      ids.set(t.slug, { tenantId, admin, cashier });
    }

    const product = (
      tenantId: string,
      name: string,
      sku: string,
      price: number,
      cost: number,
      qty: number,
    ) =>
      ds.query(
        `INSERT INTO products ("tenantId", name, sku, price, cost, quantity, "isActive") VALUES ($1,$2,$3,$4,$5,$6,true)`,
        [tenantId, name, sku, price, cost, qty],
      );

    // Mercadinho: 3/3 users on Essencial
    const merc = ids.get('mercadinho-exemplo')!;
    for (const [i, [n, p, c]] of (
      [
        ['Arroz 5kg', 24.9, 18],
        ['Feijão 1kg', 8.5, 5.9],
        ['Óleo de soja 900ml', 7.2, 5.1],
        ['Café 500g', 16.9, 12],
      ] as [string, number, number][]
    ).entries()) {
      await product(merc.tenantId, n, `MERC-${i + 1}`, p, c, 40);
    }

    // Açougue: restricted, but the shift opened yesterday 18:00 (SP) is still selling
    const aco = ids.get('acougue-exemplo')!;
    for (const [i, [n, p, c]] of (
      [
        ['Picanha (peça)', 79.9, 55],
        ['Linguiça toscana', 24.9, 15],
        ['Carvão 3kg', 18.9, 11],
      ] as [string, number, number][]
    ).entries()) {
      await product(aco.tenantId, n, `ACO-${i + 1}`, p, c, 30);
    }
    await ds.query(
      `INSERT INTO cash_registers ("tenantId","userId","initialBalance",status,"openedAt") VALUES ($1,$2,100,'open',$3)`,
      [aco.tenantId, aco.cashier, `${addDays(today, -1)}T21:00:00Z`],
    );

    // Oficina: 2 OS
    const ofi = ids.get('oficina-trial-exemplo')!;
    const [{ id: customerId }] = await ds.query<{ id: string }[]>(
      `INSERT INTO customers ("tenantId", name, phone, "isActive") VALUES ($1,'Cliente Exemplo','(31) 99111-2233',true) RETURNING id`,
      [ofi.tenantId],
    );
    for (const [desc, price] of [
      ['Revisão completa', 450],
      ['Troca de óleo', 180],
    ] as [string, number][]) {
      await orders.create(
        ofi.tenantId,
        {
          customerId,
          items: [
            {
              type: ServiceOrderItemType.SERVICE,
              description: desc,
              quantity: 1,
              unitPrice: price,
            },
          ],
        },
        ofi.admin,
      );
    }

    // Legado: overrides only (pdv, caixa, estoque, nfce on; servicos explicitly off)
    const leg = ids.get('loja-legado-exemplo')!;
    for (const [module, enabled] of [
      ['pdv', true],
      ['caixa', true],
      ['estoque', true],
      ['nfce', true],
      ['servicos', false],
    ] as [string, boolean][]) {
      await ds.query(
        `INSERT INTO tenant_modules ("tenantId", module, enabled) VALUES ($1,$2,$3)`,
        [leg.tenantId, module, enabled],
      );
    }

    console.log(
      `\nTenants (login: admin@<slug>.test / ${PASSWORD}; mercadinho also gerente@ and caixa@; acougue caixa@):`,
    );
    for (const t of TENANTS) {
      const when =
        t.trialOffset === undefined
          ? ''
          : ` trialEndsAt ${addDays(today, t.trialOffset)}`;
      console.log(
        `  ${t.slug.padEnd(24)} ${t.plan.padEnd(10)} ${t.status}${when}`,
      );
    }
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
