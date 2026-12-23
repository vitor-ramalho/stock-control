import { MODULE_DEPENDENCIES, MODULE_KEYS, ModuleKey } from './module-keys';

export interface SuggestablePlan {
  slug: string;
  name: string;
  modules: readonly ModuleKey[];
  isActive: boolean;
  sortOrder: number;
}

function withDependencies(module: ModuleKey, seen = new Set<ModuleKey>()) {
  if (seen.has(module)) return seen;
  seen.add(module);
  for (const dep of MODULE_DEPENDENCIES[module] ?? [])
    withDependencies(dep, seen);
  return seen;
}

/** AC26: per non-effective module, the active plan with the lowest sortOrder holding it and its transitive deps. */
export function suggestPlans(
  plans: readonly SuggestablePlan[],
  effective: ReadonlySet<ModuleKey>,
): Partial<Record<ModuleKey, { slug: string; name: string } | null>> {
  const candidates = plans
    .filter((p) => p.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const out: Partial<Record<ModuleKey, { slug: string; name: string } | null>> =
    {};
  for (const module of MODULE_KEYS) {
    if (effective.has(module)) continue;
    const needed = [...withDependencies(module)];
    const plan = candidates.find((p) =>
      needed.every((m) => p.modules.includes(m)),
    );
    out[module] = plan ? { slug: plan.slug, name: plan.name } : null;
  }
  return out;
}
