'use client';

import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { useBackofficeTenantModules, useSetTenantModule } from '@/hooks/use-backoffice';
import { MODULE_INFO, moduleLabel, type ModuleKey } from '@/lib/labels';
import { cn } from '@/lib/utils';

// Mirrors erp-backend MODULE_DEPENDENCIES (module -> requires). The API stays the authority.
const REQUIRES: Partial<Record<ModuleKey, ModuleKey[]>> = {
  nfse: ['servicos'],
  recorrencia: ['servicos'],
  integracao_agendador: ['servicos'],
  nfce: ['pdv'],
  pdv: ['caixa'],
};

export function TenantModulesTab({ tenantId }: { tenantId: string }) {
  const { data, isLoading, isError, refetch } = useBackofficeTenantModules(tenantId);
  const setModule = useSetTenantModule(tenantId);

  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState message="Falha ao carregar módulos" retry={() => refetch()} />;

  const enabled = new Set(data.filter((m) => m.enabled).map((m) => m.module));

  const lockReason = (key: ModuleKey, isOn: boolean): string | null => {
    if (isOn) {
      const dependents = (Object.keys(REQUIRES) as ModuleKey[]).filter(
        (m) => enabled.has(m) && REQUIRES[m]?.includes(key),
      );
      return dependents.length
        ? `Necessário para: ${dependents.map(moduleLabel).join(', ')}. Desative-os primeiro.`
        : null;
    }
    const missing = (REQUIRES[key] ?? []).filter((d) => !enabled.has(d));
    return missing.length ? `Requer o módulo: ${missing.map(moduleLabel).join(', ')}` : null;
  };

  return (
    <ul className="space-y-3">
      {data.map(({ module, enabled: isOn }) => {
        const lock = lockReason(module, isOn);
        const saving = setModule.isPending && setModule.variables?.module === module;
        const info = MODULE_INFO[module];
        return (
          <li key={module} className="flex items-start justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="font-medium">{info.label}</p>
              <p className="text-xs text-muted-foreground">{info.description}</p>
              {lock && <p className="mt-1 text-xs text-amber-700">{lock}</p>}
              {saving && <p className="mt-1 text-xs text-muted-foreground">Salvando...</p>}
            </div>
            {/* Native tooltip via title: no tooltip primitive is installed. */}
            <button
              type="button"
              role="switch"
              aria-checked={isOn}
              aria-label={info.label}
              title={lock ?? undefined}
              disabled={!!lock || saving}
              onClick={() => setModule.mutate({ module, enabled: !isOn })}
              className={cn(
                'relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                isOn ? 'bg-primary' : 'bg-gray-300',
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all',
                  isOn ? 'left-[22px]' : 'left-0.5',
                )}
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
