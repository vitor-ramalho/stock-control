import { BadRequestException, ConflictException } from '@nestjs/common';

export enum ModuleKey {
  PDV = 'pdv',
  CAIXA = 'caixa',
  ESTOQUE = 'estoque',
  NFCE = 'nfce',
  SERVICOS = 'servicos',
  NFSE = 'nfse',
  RECORRENCIA = 'recorrencia',
  INTEGRACAO_AGENDADOR = 'integracao_agendador',
  FINANCEIRO = 'financeiro',
  COBRANCA = 'cobranca',
  FIDELIDADE = 'fidelidade',
}

export const MODULE_KEYS: ModuleKey[] = Object.values(ModuleKey);

/** module -> modules it requires. */
export const MODULE_DEPENDENCIES: Partial<Record<ModuleKey, ModuleKey[]>> = {
  [ModuleKey.NFSE]: [ModuleKey.SERVICOS],
  [ModuleKey.RECORRENCIA]: [ModuleKey.SERVICOS],
  [ModuleKey.INTEGRACAO_AGENDADOR]: [ModuleKey.SERVICOS],
  [ModuleKey.NFCE]: [ModuleKey.PDV],
  [ModuleKey.PDV]: [ModuleKey.CAIXA],
  [ModuleKey.COBRANCA]: [ModuleKey.FINANCEIRO],
};

/** Modules every new tenant starts with (the original softV Caixa product). */
export const DEFAULT_MODULES: ModuleKey[] = [
  ModuleKey.PDV,
  ModuleKey.CAIXA,
  ModuleKey.ESTOQUE,
];

export function isModuleKey(value: string): value is ModuleKey {
  return (MODULE_KEYS as string[]).includes(value);
}

/** Validates a toggle in both directions against the currently enabled set. */
export function assertToggleAllowed(
  enabled: ReadonlySet<ModuleKey>,
  key: ModuleKey,
  next: boolean,
): void {
  if (next) {
    const missing = (MODULE_DEPENDENCIES[key] ?? []).filter(
      (dep) => !enabled.has(dep),
    );
    if (missing.length) {
      throw new BadRequestException({
        code: 'MODULE_DEPENDENCY_MISSING',
        module: key,
        missing,
        message: `Não é possível ativar "${key}" sem ativar antes: ${missing.join(', ')}`,
      });
    }
    return;
  }
  const dependents = MODULE_KEYS.filter(
    (m) => enabled.has(m) && MODULE_DEPENDENCIES[m]?.includes(key),
  );
  if (dependents.length) {
    throw new ConflictException({
      code: 'MODULE_HAS_DEPENDENTS',
      module: key,
      dependents,
      message: `Não é possível desativar "${key}" enquanto estes módulos estiverem ativos: ${dependents.join(', ')}`,
    });
  }
}
