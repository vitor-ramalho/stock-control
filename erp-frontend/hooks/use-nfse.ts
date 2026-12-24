import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '@/lib/api';
import { apiErrorMessage } from '@/hooks/use-service-orders';

export type NfseState =
  | 'TRANSMITTING'
  | 'UNKNOWN_RESULT'
  | 'AUTHORIZED'
  | 'REJECTED'
  | 'CANCEL_REQUESTED'
  | 'CANCELED';

export interface NfseView {
  id: string;
  serviceOrderId: string;
  state: NfseState;
  environment: 'HOMOLOGATION' | 'PRODUCTION';
  dpsId: string | null;
  series: string | null;
  nDPS: number | null;
  nfseNumber: string | null;
  chaveAcesso: string | null;
  total: number | null;
  rejectionCode: string | null;
  rejectionReason: string | null;
  authorizedAt: string | null;
  cancel: { motivo: 1 | 2 | 9; justificativa: string; at?: string } | null;
}

export interface NfseReadiness {
  /** null when the tenant has no fiscal establishment yet (backoffice view). */
  establishmentId: string | null;
  environment: 'HOMOLOGATION' | 'PRODUCTION';
  transmissionMode: 'STUB' | 'NACIONAL';
  municipality: { ibgeCode: string | null; status: 'aderente_emissor_nacional' | 'nao_verificado'; name: string | null };
  ready: boolean;
  checks: { key: string; label: string; ok: boolean; blocking: boolean; detail?: string }[];
}

export interface NfseConfig {
  environment: 'HOMOLOGATION' | 'PRODUCTION';
  municipalRegistration: string | null;
  defaultCTribNac: string | null;
  defaultCNbs: string | null;
  defaultServiceDescription: string | null;
  opSimpNac: number;
  regApTribSN: number | null;
  issRetido: boolean;
  aliquotaIss: number | null;
  dpsSerie: string;
}

export interface NfseConfigResponse {
  establishmentId: string;
  establishmentName: string;
  cityIbgeCode: string | null;
  config: NfseConfig | null;
}

export type NfseConfigInput = Partial<NfseConfig> & { establishmentId?: string };

export const NFSE_TERMINAL: NfseState[] = ['AUTHORIZED', 'REJECTED', 'CANCELED'];
export const NFSE_POLL_MS = 3000;

export function useNfseReadiness(establishmentId?: string | null, enabled = true) {
  return useQuery<NfseReadiness>({
    queryKey: ['nfse', 'readiness', establishmentId ?? null],
    queryFn: async () => (await api.get('/nfse/readiness', { params: { establishmentId } })).data,
    enabled,
  });
}

export function useNfseConfig(establishmentId?: string | null, enabled = true) {
  return useQuery<NfseConfigResponse>({
    queryKey: ['nfse', 'config', establishmentId ?? null],
    queryFn: async () => (await api.get('/nfse/config', { params: { establishmentId } })).data,
    enabled,
  });
}

export function useSaveNfseConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: NfseConfigInput) => (await api.put('/nfse/config', data)).data as NfseConfigResponse,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nfse'] });
      toast.success('Configuração de NFS-e salva');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao salvar configuração de NFS-e')),
  });
}

/** null = no document yet (404). Polls every 3s while the document is non-terminal. */
export function useOrderNfse(orderId: string, enabled = true) {
  return useQuery<NfseView | null>({
    queryKey: ['nfse', 'order', orderId],
    queryFn: async () => {
      try {
        return (await api.get(`/service-orders/${orderId}/nfse`)).data;
      } catch (e) {
        if ((e as { response?: { status?: number } }).response?.status === 404) return null;
        throw e;
      }
    },
    enabled,
    retry: false,
    refetchInterval: (q) => {
      const s = q.state.data?.state;
      return s && !NFSE_TERMINAL.includes(s) ? NFSE_POLL_MS : false;
    },
  });
}

export function useEmitNfse(orderId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post(`/service-orders/${orderId}/nfse`, {})).data as NfseView,
    onSuccess: (doc) => queryClient.setQueryData(['nfse', 'order', orderId], doc),
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao emitir NFS-e')),
  });
}

export function useCancelNfse(orderId: string, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { motivo: 1 | 2 | 9; justificativa: string }) =>
      (await api.post(`/nfse/${id}/cancel`, body)).data as NfseView,
    onSuccess: (doc) => {
      queryClient.setQueryData(['nfse', 'order', orderId], doc);
      toast.success('Cancelamento solicitado');
    },
  });
}

/** Authenticated fetch (no token in URL); returns a blob URL. */
export async function fetchNfseFile(id: string, kind: 'xml' | 'pdf'): Promise<{ blob: Blob; name: string }> {
  const res = await api.get(`/nfse/${id}/${kind}`, { responseType: 'blob' });
  return { blob: res.data as Blob, name: `nfse-${id}.${kind}` };
}
