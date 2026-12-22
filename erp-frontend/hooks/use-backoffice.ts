import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { toast } from 'sonner';
import type { ModuleState } from '@/hooks/use-modules';
import type { NfseReadiness } from '@/hooks/use-nfse';
import type { ModuleKey } from '@/lib/labels';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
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
export type TenantModuleState = ModuleState & { requires?: ModuleKey[]; dependents?: ModuleKey[] };

export function useBackofficeTenantModules(tenantId: string) {
  return useQuery<TenantModuleState[]>({
    queryKey: ['backoffice-tenant-modules', tenantId],
    queryFn: async () => (await api.get(`/backoffice/tenants/${tenantId}/modules`)).data,
    enabled: !!tenantId,
  });
}

/** Optimistic toggle; rolls back and shows the API's pt-BR message on error. */
export function useSetTenantModule(tenantId: string) {
  const queryClient = useQueryClient();
  const key = ['backoffice-tenant-modules', tenantId];

  return useMutation({
    mutationFn: async ({ module, enabled }: { module: string; enabled: boolean }) =>
      (await api.put<ModuleState[]>(`/backoffice/tenants/${tenantId}/modules/${module}`, { enabled })).data,
    onMutate: async ({ module, enabled }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ModuleState[]>(key);
      queryClient.setQueryData<ModuleState[]>(key, (old) =>
        old?.map((m) => (m.module === module ? { ...m, enabled } : m)),
      );
      return { previous };
    },
    onError: (error, _vars, ctx) => {
      queryClient.setQueryData(key, ctx?.previous);
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao atualizar módulo');
    },
    onSuccess: (data) => queryClient.setQueryData(key, data),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['backoffice-tenant-audit', tenantId] }),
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
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const response = await api.patch(`/backoffice/tenants/${id}/status`, {
        isActive,
      });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backoffice-tenants'] });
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
