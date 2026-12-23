import { MigrationInterface, QueryRunner } from 'typeorm';
import { effectiveModules } from '../modules/entitlements/effective-modules';
import { isModuleKey, ModuleKey } from '../modules/entitlements/module-keys';

const BASE = ['pdv', 'caixa', 'estoque', 'nfce'];
const ALL = [
  'pdv',
  'caixa',
  'estoque',
  'nfce',
  'servicos',
  'nfse',
  'recorrencia',
  'integracao_agendador',
  'financeiro',
  'cobranca',
];
const TBD = '[PREÇO A DEFINIR] ';
// Frozen copy of the PRD tiers (price 0: editable in the backoffice, never code).
const TIERS: {
  slug: string;
  name: string;
  description: string;
  modules: string[];
  limits: object;
  sortOrder: number;
}[] = [
  {
    slug: 'essencial',
    name: 'Essencial',
    description: `${TBD}Venda, caixa, estoque e NFC-e para o balcão do dia a dia.`,
    modules: BASE,
    limits: { maxUsers: 3, maxOpenCashRegisters: 1 },
    sortOrder: 10,
  },
  {
    slug: 'comercio-plus',
    name: 'Comércio+',
    description: `${TBD}Essencial com financeiro e cobrança de clientes.`,
    modules: [...BASE, 'financeiro', 'cobranca'],
    limits: { maxUsers: 6, maxOpenCashRegisters: 3 },
    sortOrder: 20,
  },
  {
    slug: 'servicos',
    name: 'Serviços',
    description: `${TBD}OS com peças, NFS-e, contratos mensais e agendador.`,
    modules: [
      'caixa',
      'estoque',
      'servicos',
      'nfse',
      'recorrencia',
      'integracao_agendador',
    ],
    limits: { maxUsers: 4, maxOpenCashRegisters: 1 },
    sortOrder: 30,
  },
  {
    slug: 'completo',
    name: 'Completo',
    description: `${TBD}Todos os módulos, sem limites.`,
    modules: ALL,
    limits: {},
    sortOrder: 40,
  },
];

export class CreatePlansAndSubscriptions1768900000000 implements MigrationInterface {
  name = 'CreatePlansAndSubscriptions1768900000000';

  public async up(q: QueryRunner): Promise<void> {
    await this.assertNoAccessChange(q);

    await q.query(`
      CREATE TABLE "plans" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "slug" varchar(60) NOT NULL,
        "name" varchar(120) NOT NULL,
        "description" text NOT NULL DEFAULT '',
        "monthlyPriceCents" int NOT NULL DEFAULT 0 CHECK ("monthlyPriceCents" >= 0),
        "annualPriceCents" int CHECK ("annualPriceCents" >= 0),
        "modules" text[] NOT NULL DEFAULT '{}',
        "limits" jsonb NOT NULL DEFAULT '{}',
        "isActive" boolean NOT NULL DEFAULT true,
        "sortOrder" int NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_plans_slug" UNIQUE ("slug")
      )`);
    await q.query(`
      CREATE TABLE "tenant_subscriptions" (
        "tenantId" uuid NOT NULL PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
        "planId" uuid NOT NULL REFERENCES "plans"("id") ON DELETE RESTRICT,
        "status" varchar(14) NOT NULL DEFAULT 'ativo'
          CHECK ("status" IN ('trial','ativo','inadimplente','cancelado')),
        "trialEndsAt" date,
        "billingDay" smallint CHECK ("billingDay" BETWEEN 1 AND 28),
        "notes" text,
        "updatedBy" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX "IDX_tenant_subscriptions_plan" ON "tenant_subscriptions" ("planId")`,
    );

    await q.query(
      `INSERT INTO "plans" ("slug","name","description","modules","limits","isActive","sortOrder")
       VALUES ('legado','Personalizado (legado)','Somente migração: o acesso vem dos módulos individuais do tenant.','{}','{}',false,0)
       ON CONFLICT ("slug") DO NOTHING`,
    );
    for (const t of TIERS) {
      await q.query(
        `INSERT INTO "plans" ("slug","name","description","modules","limits","isActive","sortOrder")
         VALUES ($1,$2,$3,$4,$5,true,$6) ON CONFLICT ("slug") DO NOTHING`,
        [
          t.slug,
          t.name,
          t.description,
          t.modules,
          JSON.stringify(t.limits),
          t.sortOrder,
        ],
      );
    }

    await q.query(`
      INSERT INTO "tenant_subscriptions" ("tenantId","planId","status")
      SELECT t."id", (SELECT "id" FROM "plans" WHERE "slug" = 'legado'), 'ativo' FROM "tenants" t`);
  }

  /** Plan `legado` has no modules, so rows alone decide; pruning must not change anything. */
  private async assertNoAccessChange(q: QueryRunner) {
    const rows = (await q.query(
      `SELECT "tenantId", array_agg("module") AS modules FROM "tenant_modules"
       WHERE "enabled" = true GROUP BY "tenantId"`,
    )) as { tenantId: string; modules: string[] }[];
    const broken: string[] = [];
    for (const r of rows) {
      const before = r.modules.filter(isModuleKey);
      const after = effectiveModules(
        [],
        before.map((module: ModuleKey) => ({ module, enabled: true })),
      );
      const kept = before.filter((m) => {
        const s = after.get(m);
        return s === 'plano' || s === 'addon';
      });
      if (kept.length !== before.length) broken.push(r.tenantId);
    }
    if (broken.length) {
      throw new Error(
        `Planos migration would change module access for tenants: ${broken.join(', ')}`,
      );
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "tenant_subscriptions"`);
    await q.query(`DROP TABLE "plans"`);
  }
}
