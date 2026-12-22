'use client';

import { IntegrationKeysTable } from '@/components/integrations/integration-keys-table';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useBackofficeIntegrationKeys } from '@/hooks/use-integration-keys';

export function TenantIntegrationsTab({ tenantId }: { tenantId: string }) {
  const { data, isLoading, isError, refetch } = useBackofficeIntegrationKeys(tenantId);

  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState message="Falha ao carregar integrações" retry={() => refetch()} />;
  if (data.length === 0) return <EmptyState title="Nenhuma chave de integração" />;
  return <IntegrationKeysTable keys={data} />;
}
