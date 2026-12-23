'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { withAuth } from '@/components/auth/with-auth';
import { TitlesTable } from '@/components/financeiro/titles-table';
import { CashFlowView } from '@/components/financeiro/cash-flow-view';
import { DreView } from '@/components/financeiro/dre-view';
import { CategoriesView } from '@/components/financeiro/categories-view';
import { withModule } from '@/components/module-gate';
import { Button } from '@/components/ui/button';
import { PageLoading } from '@/components/ui/loading-spinner';
import { TITLE_STATUSES } from '@/lib/labels';

const TABS = [
  { key: 'pagar', label: 'Contas a pagar' },
  { key: 'receber', label: 'Contas a receber' },
  { key: 'fluxo', label: 'Fluxo de caixa' },
  { key: 'dre', label: 'DRE' },
  { key: 'categorias', label: 'Categorias' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function FinanceiroTabs() {
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get('tab');
  const tab: TabKey = TABS.find((t) => t.key === requested)?.key ?? TABS[0].key;

  const requestedStatus = params.get('status');
  const status = requestedStatus === 'vencido' ? 'vencido' : TITLE_STATUSES.find((s) => s === requestedStatus);

  const dateParam = (k: string) => {
    const v = params.get(k);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
  };
  const dueFrom = dateParam('dueFrom');
  const dueTo = dateParam('dueTo');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Financeiro</h1>
        <p className="text-muted-foreground">Contas a pagar e receber, fluxo de caixa e resultado</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-2 border-b pb-2">
        {TABS.map((t) => (
          <Button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            variant={tab === t.key ? 'default' : 'ghost'}
            size="sm"
            onClick={() => router.replace(`/financeiro?tab=${t.key}`)}
          >
            {t.label}
          </Button>
        ))}
      </div>
      {(tab === 'pagar' || tab === 'receber') && <TitlesTable key={`${tab}-${status}-${dueFrom}-${dueTo}`} type={tab} initialStatus={status} initialDueFrom={dueFrom} initialDueTo={dueTo} />}
      {tab === 'fluxo' && <CashFlowView />}
      {tab === 'dre' && <DreView />}
      {tab === 'categorias' && <CategoriesView />}
    </div>
  );
}

function FinanceiroPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <FinanceiroTabs />
    </Suspense>
  );
}

export default withAuth(withModule(FinanceiroPage, 'financeiro'));
