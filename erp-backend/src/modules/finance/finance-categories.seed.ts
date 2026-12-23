import { EntityManager } from 'typeorm';

export type CategoryKind = 'receita' | 'despesa';

const DEFAULTS: { name: string; kind: CategoryKind; isSystem: boolean }[] = [
  { name: 'Vendas', kind: 'receita', isSystem: true },
  { name: 'Serviços', kind: 'receita', isSystem: true },
  { name: 'Juros e multas recebidos', kind: 'receita', isSystem: true },
  { name: 'Outras receitas', kind: 'receita', isSystem: false },
  { name: 'Aluguel', kind: 'despesa', isSystem: false },
  { name: 'Fornecedores', kind: 'despesa', isSystem: false },
  { name: 'Salários', kind: 'despesa', isSystem: false },
  { name: 'Energia/Água/Internet', kind: 'despesa', isSystem: false },
  { name: 'Impostos', kind: 'despesa', isSystem: false },
  { name: 'Taxas de cartão', kind: 'despesa', isSystem: false },
  { name: 'Outras despesas', kind: 'despesa', isSystem: false },
];

/**
 * Inserts the defaults only when the tenant has NO category, so enable -> disable -> enable
 * (and defaults the owner deleted) never repopulate. Safe under concurrent calls.
 */
export async function seedFinanceCategories(
  m: EntityManager,
  tenantId: string,
): Promise<void> {
  await m.query(
    `INSERT INTO financial_categories ("tenantId", name, kind, "isSystem")
     SELECT $1, v.name, v.kind, v."isSystem"
       FROM unnest($2::text[], $3::text[], $4::boolean[]) AS v(name, kind, "isSystem")
      WHERE NOT EXISTS (SELECT 1 FROM financial_categories WHERE "tenantId" = $1)
     ON CONFLICT DO NOTHING`,
    [
      tenantId,
      DEFAULTS.map((d) => d.name),
      DEFAULTS.map((d) => d.kind),
      DEFAULTS.map((d) => d.isSystem),
    ],
  );
}

/** Get-or-create one of the system receita categories (OS billing / sales), returns its id. */
export async function ensureSystemCategory(
  m: EntityManager,
  tenantId: string,
  name: 'Serviços' | 'Vendas' | 'Juros e multas recebidos',
): Promise<string> {
  // A same-named user category is promoted to system (and reactivated) instead of being duplicated.
  const [row] = await m.query<{ id: string }[]>(
    `INSERT INTO financial_categories ("tenantId", name, kind, "isSystem")
     VALUES ($1, $2, 'receita', true)
     ON CONFLICT ("tenantId", kind, lower(name)) DO UPDATE SET "isSystem" = true, active = true
     RETURNING id`,
    [tenantId, name],
  );
  return row.id;
}
