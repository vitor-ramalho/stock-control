import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '@/lib/api';
import type { Plan } from '@/hooks/use-plan';

export const PLANS_QUERY_KEY = ['backoffice-plans'];

export type PlanInput = Omit<Plan, 'id' | 'tenantsCount'>;

export interface ApiError {
  response?: { data?: { code?: string; message?: string; missing?: string[]; tenants?: number } };
}

// Re-exported for existing importers; the one implementation lives in lib/api.
import { apiErrorMessage } from '@/lib/api';
export { apiErrorMessage };

export function useBackofficePlans() {
  return useQuery<Plan[]>({
    queryKey: PLANS_QUERY_KEY,
    queryFn: async () => (await api.get('/backoffice/plans')).data,
  });
}

/** Errors are surfaced by the caller (the drawer shows them inline); no toast here. */
export function useSavePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: string; data: Partial<PlanInput> }) =>
      (id ? await api.patch<Plan>(`/backoffice/plans/${id}`, data) : await api.post<Plan>('/backoffice/plans', data)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PLANS_QUERY_KEY });
      // A plan edit changes tenants' effective modules, plans and suggestions.
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenant-modules'] });
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenants'] });
    },
  });
}

export function useSetPlanActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) =>
      (await api.patch<Plan>(`/backoffice/plans/${id}`, { isActive })).data,
    onSuccess: (_, v) => {
      queryClient.invalidateQueries({ queryKey: PLANS_QUERY_KEY });
      toast.success(v.isActive ? 'Plano ativado' : 'Plano desativado');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao atualizar plano')),
  });
}
