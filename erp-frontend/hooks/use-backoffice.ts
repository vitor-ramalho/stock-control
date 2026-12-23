import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { toast } from 'sonner';
import type { ModuleState } from '@/hooks/use-modules';
import type { NfseReadiness } from '@/hooks/use-nfse';
import type { ModuleKey } from '@/lib/labels';
import type { AccessState, Limits, ModuleSource, Plan, SubStatus } from '@/hooks/use-plan';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** Present once the planos backend is live. */
  planName?: string;
  subscriptionStatus?: SubStatus;
  accessState?: AccessState;
}

interface TenantUser {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: string;
}

interface TenantUserFormData {
  name: string;
  email: string;
  password: string;
  role: 'admin' | 'manager' | 'cashier' | 'user';
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const TENANTS_PAGE_SIZE = 20;

export function useBackofficeTenants(page: number, search: string) {
  return useQuery<Paginated<Tenant>>({
    queryKey: ['backoffice-tenants', page, search],
    queryFn: async () => {
      const response = await api.get('/backoffice/tenants', {
        params: { page, pageSize: TENANTS_PAGE_SIZE, search: search || undefined },
      });
      return response.data;
    },
    placeholderData: keepPreviousData,
  });
}

/** requires/dependents come from the API (module dependency rules); absent on older backends. */
export type TenantModuleState = ModuleState & {
  requires?: ModuleKey[];
  dependents?: ModuleKey[];
  source?: ModuleSource;
  /** null = follows the plan; true = forced on (add-on); false = forced off. */
  override?: boolean | null;
};

export function useBackofficeTenantModules(tenantId: string) {
  return useQuery<TenantModuleState[]>({
    queryKey: ['backoffice-tenant-modules', tenantId],
    queryFn: async () => (await api.get(`/backoffice/tenants/${tenantId}/modules`)).data,
    enabled: !!tenantId,
  });
}

/** Tri-state override (null = "Seguir plano"). The server recomputes sources/dependencies, so no optimistic update. */
export function useSetTenantModule(tenantId: string) {
  const queryClient = useQueryClient();
  const key = ['backoffice-tenant-modules', tenantId];

  return useMutation({
    mutationFn: async ({ module, enabled }: { module: string; enabled: boolean | null }) =>
      (await api.put<TenantModuleState[]>(`/backoffice/tenants/${tenantId}/modules/${module}`, { enabled })).data,
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao atualizar módulo');
    },
    onSuccess: (data) => queryClient.setQueryData(key, data),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['backoffice-tenant-audit', tenantId] }),
  });
}

export interface TenantSubscription {
  planId: string;
  plan: Pick<Plan, 'id' | 'name' | 'slug' | 'isActive'>;
  status: SubStatus;
  trialEndsAt: string | null;
  billingDay: number | null;
  notes: string | null;
  updatedAt: string;
  access: { state: AccessState; access: 'full' | 'restrito'; daysLeft: number | null; graceDaysLeft: number | null };
  limits: Limits;
  usage: { users: number; openCashRegisters: number };
}

export interface LimitWarning {
  limit: keyof Limits;
  max: number;
  current: number;
}

export type SaveSubscriptionInput = Pick<TenantSubscription, 'planId' | 'status' | 'trialEndsAt' | 'billingDay' | 'notes'>;

export function useBackofficeSubscription(tenantId: string) {
  return useQuery<TenantSubscription>({
    queryKey: ['backoffice-tenant-subscription', tenantId],
    queryFn: async () => (await api.get(`/backoffice/tenants/${tenantId}/subscription`)).data,
    enabled: !!tenantId,
  });
}

export function useSaveSubscription(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveSubscriptionInput) =>
      (await api.put<TenantSubscription & { warnings: LimitWarning[] }>(`/backoffice/tenants/${tenantId}/subscription`, input)).data,
    onSuccess: (sub) => {
      queryClient.setQueryData(['backoffice-tenant-subscription', tenantId], sub);
      // The plan decides the effective modules; the audit trail and tenant list also changed.
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenant-modules', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenant-audit', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenants'] });
      toast.success('Assinatura atualizada');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao salvar assinatura');
    },
  });
}

export interface AuditEntry {
  id: string;
  actorUserId: string;
  actorName?: string | null;
  action: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export function useBackofficeTenantAudit(tenantId: string, page: number) {
  return useQuery<Paginated<AuditEntry>>({
    queryKey: ['backoffice-tenant-audit', tenantId, page],
    queryFn: async () =>
      (await api.get(`/backoffice/tenants/${tenantId}/audit`, { params: { page, pageSize: 10 } })).data,
    enabled: !!tenantId,
    placeholderData: keepPreviousData,
  });
}

export function useBackofficeTenant(id: string) {
  return useQuery<Tenant>({
    queryKey: ['backoffice-tenant', id],
    queryFn: async () => {
      const response = await api.get(`/backoffice/tenants/${id}`);
      return response.data;
    },
    enabled: !!id,
  });
}

export function useBackofficeTenantUsers(id: string) {
  return useQuery<TenantUser[]>({
    queryKey: ['backoffice-tenant-users', id],
    queryFn: async () => {
      const response = await api.get(`/backoffice/tenants/${id}/users`);
      return response.data;
    },
    enabled: !!id,
  });
}

export function useToggleTenantStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, isActive, planId, trialDays }: { id: string; isActive: boolean; planId?: string; trialDays?: number }) => {
      const response = await api.patch(`/backoffice/tenants/${id}/status`, {
        isActive,
        ...(planId ? { planId } : {}),
        ...(trialDays ? { trialDays } : {}),
      });
      return response.data;
    },
    onSuccess: (_, v) => {
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenants'] });
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenant-subscription', v.id] });
      toast.success('Status da empresa atualizado com sucesso!');
    },
    onError: () => {
      toast.error('Falha ao atualizar status da empresa');
    },
  });
}

export function useCreateTenantUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      tenantId,
      data,
    }: {
      tenantId: string;
      data: TenantUserFormData;
    }) => {
      const response = await api.post(`/backoffice/tenants/${tenantId}/users`, data);
      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['backoffice-tenant-users', variables.tenantId],
      });
      toast.success('Usuário criado com sucesso!');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao criar usuário');
    },
  });
}

export function useToggleTenantUserStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      tenantId,
      userId,
      isActive,
    }: {
      tenantId: string;
      userId: string;
      isActive: boolean;
    }) => {
      const response = await api.patch(
        `/backoffice/tenants/${tenantId}/users/${userId}/status`,
        {
          isActive,
        },
      );
      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['backoffice-tenant-users', variables.tenantId],
      });
      toast.success('Status do usuário atualizado com sucesso!');
    },
    onError: () => {
      toast.error('Falha ao atualizar status do usuário');
    },
  });
}

export function useBackofficeNfseReadiness(tenantId: string) {
  return useQuery<NfseReadiness>({
    queryKey: ['backoffice-tenant-nfse-readiness', tenantId],
    queryFn: async () => (await api.get(`/backoffice/tenants/${tenantId}/nfse-readiness`)).data,
    enabled: !!tenantId,
    retry: false,
  });
}
