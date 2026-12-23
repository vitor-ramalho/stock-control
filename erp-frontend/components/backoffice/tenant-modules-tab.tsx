'use client';

import { Badge } from '@/components/ui/badge';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState } from '@/components/ui/states';
import { TenantSubscriptionPanel } from '@/components/backoffice/tenant-subscription-panel';
import { useBackofficeTenantModules, useSetTenantModule } from '@/hooks/use-backoffice';
import type { ModuleSource } from '@/hooks/use-plan';
import { MODULE_INFO, moduleLabel } from '@/lib/labels';
import { SOURCE_LABEL } from '@/lib/plan-format';
import { cn } from '@/lib/utils';

const SOURCE_CLASS: Record<ModuleSource, string> = {
  plano: 'border-green-300 bg-green-50 text-green-800',
  addon: 'border-blue-200 bg-blue-50 text-blue-800',
  removido: 'border-red-300 bg-red-50 text-red-800',
  inativo_dependencia: 'border-amber-300 bg-amber-50 text-amber-800',
  off: 'border-gray-200 bg-gray-50 text-gray-600',
};

type Choice = 'plano' | 'on' | 'off';
const toChoice = (o: boolean | null | undefined): Choice => (o == null ? 'plano' : o ? 'on' : 'off');
const fromChoice = (c: Choice): boolean | null => (c === 'plano' ? null : c === 'on');

export function TenantModulesTab({ tenantId }: { tenantId: string }) {
  const { data, isLoading, isError, refetch } = useBackofficeTenantModules(tenantId);
  const setModule = useSetTenantModule(tenantId);

  return (
    <div className="space-y-6">
      <TenantSubscriptionPanel tenantId={tenantId} />
      {isLoading ? (
        <PageLoading />
      ) : isError || !data ? (
        <ErrorState message="Falha ao carregar módulos" retry={() => refetch()} />
      ) : (
        <ul className="space-y-3">
          {data.map(({ module, enabled, source, override, requires }) => {
            const saving = setModule.isPending && setModule.variables?.module === module;
            const info = MODULE_INFO[module];
            // Older backends send no source: derive the tag from `enabled`.
            const tag: ModuleSource = source ?? (enabled ? 'addon' : 'off');
            return (
              <li key={module} className="flex items-start justify-between gap-4 rounded-lg border p-3">
                <div>
                  <p className="flex items-center gap-2 font-medium">
                    {info.label}
                    <Badge variant="outline" className={cn(SOURCE_CLASS[tag])} data-testid={`source-${module}`}>
                      {SOURCE_LABEL[tag]}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">{info.description}</p>
                  {tag === 'inativo_dependencia' && (
                    <p className="mt-1 text-xs text-amber-700">
                      Requer o módulo: {(requires ?? []).map(moduleLabel).join(', ') || '-'}
                    </p>
                  )}
                  {saving && <p className="mt-1 text-xs text-muted-foreground">Salvando...</p>}
                </div>
                <Select
                  value={toChoice(override)}
                  disabled={saving}
                  onValueChange={(c) => setModule.mutate({ module, enabled: fromChoice(c as Choice) })}
                >
                  <SelectTrigger className="w-44" aria-label={`Controle de ${info.label}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="plano">Seguir plano</SelectItem>
                    <SelectItem value="on">Forçar ligado</SelectItem>
                    <SelectItem value="off">Forçar desligado</SelectItem>
                  </SelectContent>
                </Select>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
