import { MODULE_DEPENDENCIES, MODULE_KEYS, ModuleKey } from './module-keys';

export type ModuleSource =
  | 'plano'
  | 'addon'
  | 'removido'
  | 'inativo_dependencia'
  | 'off';

export interface ModuleOverride {
  module: ModuleKey;
  enabled: boolean;
}

/**
 * effective = (plan ∪ overrides.on) − overrides.off, then modules whose dependencies are not
 * effective are dropped until stable. No plan (legado) = `[]`, so overrides alone decide.
 */
export function effectiveModules(
  planModules: readonly ModuleKey[],
  overrides: readonly ModuleOverride[],
): Map<ModuleKey, ModuleSource> {
  const plan = new Set(planModules);
  const on = new Set(overrides.filter((o) => o.enabled).map((o) => o.module));
  const off = new Set(overrides.filter((o) => !o.enabled).map((o) => o.module));

  const sources = new Map<ModuleKey, ModuleSource>();
  for (const m of MODULE_KEYS) {
    if (off.has(m)) sources.set(m, plan.has(m) ? 'removido' : 'off');
    else if (on.has(m)) sources.set(m, plan.has(m) ? 'plano' : 'addon');
    else sources.set(m, plan.has(m) ? 'plano' : 'off');
  }

  const isOn = (m: ModuleKey) => {
    const s = sources.get(m);
    return s === 'plano' || s === 'addon';
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of MODULE_KEYS) {
      if (isOn(m) && (MODULE_DEPENDENCIES[m] ?? []).some((d) => !isOn(d))) {
        sources.set(m, 'inativo_dependencia');
        changed = true;
      }
    }
  }
  return sources;
}

export function effectiveSet(
  sources: ReadonlyMap<ModuleKey, ModuleSource>,
): Set<ModuleKey> {
  return new Set(
    [...sources]
      .filter(([, s]) => s === 'plano' || s === 'addon')
      .map(([m]) => m),
  );
}
