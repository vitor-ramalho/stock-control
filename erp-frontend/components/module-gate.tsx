'use client';

import type { ReactNode } from 'react';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useModules } from '@/hooks/use-modules';
import type { ModuleKey } from '@/lib/labels';

export function ModuleGate({ module, children }: { module: ModuleKey | ModuleKey[]; children: ReactNode }) {
  const { isLoading, isError, refetch, isEnabled } = useModules();
  if (isLoading) return <PageLoading />;
  if (isError) return <ErrorState message="Falha ao carregar módulos" retry={() => refetch()} />;
  if (![module].flat().some(isEnabled)) {
    return <EmptyState title="Módulo não contratado. Fale com a softV para ativar." />;
  }
  return <>{children}</>;
}

/** Wraps a page component so a direct URL hit on a disabled module shows the gate. */
export function withModule<P extends object>(Component: React.ComponentType<P>, module: ModuleKey | ModuleKey[]) {
  return function GatedPage(props: P) {
    return (
      <ModuleGate module={module}>
        <Component {...props} />
      </ModuleGate>
    );
  };
}
