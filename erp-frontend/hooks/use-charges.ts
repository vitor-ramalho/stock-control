import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '@/lib/api';
import { apiErrorMessage } from '@/hooks/use-service-orders';
import type {
  ChargeSettings,
  ChargeSettingsResponse,
  ChargeView,
  OverdueView,
  PaymentInput,
  PaymentResult,
  ReminderGroup,
} from '@/types/cobranca';

export type ChargeFilters = {
  state?: string;
  customerId?: string;
  dueFrom?: string;
  dueTo?: string;
  page: number;
  pageSize: number;
};

export function useChargeSettings(enabled = true) {
  return useQuery<ChargeSettingsResponse>({
    queryKey: ['charges', 'settings'],
    queryFn: async () => (await api.get('/charges/settings')).data,
    enabled,
    retry: false,
  });
}

export function useSaveChargeSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ChargeSettings) => (await api.put('/charges/settings', data)).data as ChargeSettings,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['charges', 'settings'] });
      toast.success('Configurações de cobrança salvas');
    },
  });
}

/** Field-level errors from a 400 (`{errors: {field: msg}}` or class-validator `"field msg"` strings). */
export function chargeFieldErrors(error: unknown): Record<string, string> {
  const data = (error as { response?: { data?: { errors?: Record<string, string>; message?: string | string[] } } })
    .response?.data;
  if (data?.errors && typeof data.errors === 'object') return data.errors;
  const out: Record<string, string> = {};
  for (const m of Array.isArray(data?.message) ? data.message : []) {
    const field = m.split(/[\s.[]/)[0];
    if (field && !out[field]) out[field] = m;
  }
  return out;
}

export function useCharges(filters: ChargeFilters) {
  return useQuery<{ items: ChargeView[]; total: number }>({
    queryKey: ['charges', 'list', filters],
    queryFn: async () => (await api.get('/charges', { params: filters })).data,
    retry: false,
  });
}

export function useChargeByTitle(titleId: string | null) {
  return useQuery<ChargeView | null>({
    queryKey: ['charges', 'by-title', titleId],
    queryFn: async () => (await api.get(`/charges/by-title/${titleId}`)).data || null, // empty body ("") means no charge
    enabled: !!titleId,
    retry: false,
  });
}

function useChargeMutation<V, R>(fn: (v: V) => Promise<R>, fallback: string, success?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['charges'] });
      queryClient.invalidateQueries({ queryKey: ['finance'] });
      if (success) toast.success(success);
    },
    onError: (e) => toast.error(apiErrorMessage(e, fallback)),
  });
}

export const useCreateCharge = () =>
  useChargeMutation(
    async (titleId: string) => (await api.post('/charges', { titleId })).data as ChargeView,
    'Falha ao gerar cobrança',
  );

export const useRegenerateCharge = () =>
  useChargeMutation(
    async (id: string) => (await api.post(`/charges/${id}/regenerate`)).data as ChargeView,
    'Falha ao gerar novo link',
    'Novo link gerado',
  );

export const useCancelCharge = () =>
  useChargeMutation(
    async (id: string) => (await api.post(`/charges/${id}/cancel`)).data as ChargeView,
    'Falha ao cancelar cobrança',
    'Cobrança cancelada',
  );

export const usePayCharge = () =>
  useChargeMutation(
    async ({ id, ...body }: PaymentInput & { id: string }) =>
      (await api.post(`/charges/${id}/payments`, body)).data as PaymentResult,
    'Falha ao registrar pagamento',
    'Pagamento registrado',
  );

export function useTodayReminders() {
  return useQuery<{ date: string; groups: ReminderGroup[] }>({
    queryKey: ['charges', 'reminders'],
    queryFn: async () => (await api.get('/charges/reminders/today')).data,
    retry: false,
  });
}

export const useMarkReminded = () =>
  useChargeMutation(
    async ({ chargeId, offset }: { chargeId: string; offset: number }) =>
      (await api.post(`/charges/${chargeId}/reminders`, { offset })).data as { id: string; at: string },
    'Falha ao registrar lembrete',
  );

export function useOverdue() {
  return useQuery<OverdueView>({
    queryKey: ['charges', 'overdue'],
    queryFn: async () => (await api.get('/charges/overdue')).data,
    retry: false,
  });
}
