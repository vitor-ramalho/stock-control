'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { withAuth } from '@/components/auth/with-auth';
import { ConfigTab } from '@/components/loyalty/config-tab';
import { CounterTab } from '@/components/loyalty/counter-tab';
import { CustomersTab } from '@/components/loyalty/customers-tab';
import { HistoryTab } from '@/components/loyalty/history-tab';
import { MetricsTab } from '@/components/loyalty/metrics-tab';
import { QueryState } from '@/components/loyalty/query-state';
import { withModule } from '@/components/module-gate';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageLoading } from '@/components/ui/loading-spinner';
import { useProgram } from '@/hooks/use-loyalty';
import { usePermissions } from '@/hooks/use-permissions';

const TABS = [
  { key: 'balcao', label: 'Balcão' },
  { key: 'clientes', label: 'Clientes' },
  { key: 'historico', label: 'Histórico' },
  { key: 'metricas', label: 'Métricas' },
  { key: 'config', label: 'Configurar' },
] as const;

function FidelidadeTabs() {
  const router = useRouter();
  const params = useSearchParams();
  const { canManageProducts: isManager } = usePermissions();
  const query = useProgram();
  const tabs = TABS.filter((t) => t.key !== 'config' || isManager);
  const tab = tabs.find((t) => t.key === params.get('tab'))?.key ?? 'balcao';

  if (!query.data) return <QueryState query={query} />;
  const { program } = query.data;

  const content = () => {
    if (tab === 'config') return <ConfigTab data={query.data} />;
    if (!program)
      return (
        <Card>
          <CardContent className="space-y-4 text-center">
            {isManager ? (
              <>
                <p className="text-lg font-semibold">Configure seu programa</p>
                <Button className="h-11" onClick={() => router.replace('/fidelidade?tab=config')}>Configurar</Button>
              </>
            ) : (
              <p>O programa ainda não foi configurado. Fale com o gerente.</p>
            )}
          </CardContent>
        </Card>
      );
    if (tab === 'clientes') return <CustomersTab />;
    if (tab === 'historico') return <HistoryTab />;
    if (tab === 'metricas') return <MetricsTab />;
    return <CounterTab program={program} cardId={params.get('card')} />;
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-3xl font-bold">Fidelidade</h1>
        {program && <p className="text-muted-foreground">{program.name}</p>}
      </div>
      <div role="tablist" className="flex flex-wrap gap-2 border-b pb-2">
        {tabs.map((t) => (
          <Button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            variant={tab === t.key ? 'default' : 'ghost'}
            className="h-11"
            onClick={() => router.replace(`/fidelidade?tab=${t.key}`)}
          >
            {t.label}
          </Button>
        ))}
      </div>
      {content()}
    </div>
  );
}

function FidelidadePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <FidelidadeTabs />
    </Suspense>
  );
}

export default withAuth(withModule(FidelidadePage, 'fidelidade'));
