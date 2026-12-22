import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '@/lib/api';
import { apiErrorMessage } from '@/hooks/use-service-orders';

export interface IntegrationKey {
  id: string;
  name: string;
  prefix: string;
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedIntegrationKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  key: string; // plaintext, returned once
}

const KEYS = ['integration-keys'];

export function useIntegrationKeys(enabled = true) {
  return useQuery<IntegrationKey[]>({
    queryKey: KEYS,
    queryFn: async () => (await api.get('/integrations/keys')).data,
    enabled,
  });
}

export function useCreateIntegrationKey() {
  const qc = useQueryClient();
  return useMutation<CreatedIntegrationKey, unknown, string>({
    mutationFn: async (name) => (await api.post('/integrations/keys', { name })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS }),
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao criar chave')),
  });
}

export function useRevokeIntegrationKey() {
  const qc = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: async (id) => {
      await api.delete(`/integrations/keys/${id}`);
    },
    onSuccess: () => {
      toast.success('Chave revogada');
      return qc.invalidateQueries({ queryKey: KEYS });
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao revogar chave')),
  });
}

export function useBackofficeIntegrationKeys(tenantId: string) {
  return useQuery<IntegrationKey[]>({
    queryKey: ['backoffice-integration-keys', tenantId],
    queryFn: async () => (await api.get(`/backoffice/tenants/${tenantId}/integration-keys`)).data,
    enabled: !!tenantId,
  });
}
