'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { withAuth } from '@/components/auth/with-auth';
import { ChargesList } from '@/components/cobranca/charges-list';
import { RemindersView } from '@/components/cobranca/reminders-view';
import { withModule } from '@/components/module-gate';
import { Button } from '@/components/ui/button';
import { PageLoading } from '@/components/ui/loading-spinner';

const TABS = [
  { key: 'cobrancas', label: 'Cobranças' },
  { key: 'lembrar', label: 'Lembrar hoje' },
] as const;

function CobrancasTabs() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = TABS.find((t) => t.key === params.get('tab'))?.key ?? TABS[0].key;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Cobranças</h1>
          <p className="text-muted-foreground">Links e QR Code PIX, lembretes por WhatsApp e inadimplência</p>
        </div>
        <Button variant="outline" asChild><Link href="/cobrancas/inadimplencia">Inadimplência</Link></Button>
      </div>
      <div role="tablist" className="flex flex-wrap gap-2 border-b pb-2">
        {TABS.map((t) => (
          <Button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            variant={tab === t.key ? 'default' : 'ghost'}
            size="sm"
            onClick={() => router.replace(`/cobrancas?tab=${t.key}`)}
          >
            {t.label}
          </Button>
        ))}
      </div>
      {tab === 'cobrancas' ? <ChargesList /> : <RemindersView />}
    </div>
  );
}

function CobrancasPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CobrancasTabs />
    </Suspense>
  );
}

export default withAuth(withModule(CobrancasPage, 'cobranca'));
