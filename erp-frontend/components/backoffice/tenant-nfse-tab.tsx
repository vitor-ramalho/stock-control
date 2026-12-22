'use client';

import { NfseReadinessCard } from '@/components/fiscal/nfse-config-section';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { useBackofficeNfseReadiness } from '@/hooks/use-backoffice';

export function TenantNfseTab({ tenantId }: { tenantId: string }) {
  const { data, isLoading, isError, refetch } = useBackofficeNfseReadiness(tenantId);
  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState message="Falha ao carregar a prontidão da NFS-e" retry={() => refetch()} />;
  return <NfseReadinessCard readiness={data} />;
}
