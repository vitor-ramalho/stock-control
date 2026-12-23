import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import type { ModuleKey } from '@/lib/labels';

// Frozen API contract (docs/specs/planos/TECHPLAN.md).
export type ModuleSource = 'plano' | 'addon' | 'removido' | 'inativo_dependencia' | 'off';
export type SubStatus = 'trial' | 'ativo' | 'inadimplente' | 'cancelado';
export type AccessState = 'trial' | 'grace' | 'trial_expired' | 'ativo' | 'inadimplente' | 'cancelado';
/** null = ilimitado */
export interface Limits {
  maxUsers: number | null;
  maxOpenCashRegisters: number | null;
}

export interface Plan {
  id: string;
  slug: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  annualPriceCents: number | null;
  modules: ModuleKey[];
  limits: Limits;
  isActive: boolean;
  sortOrder: number;
  tenantsCount: number;
}

export interface MeAccess {
  tenantName: string;
  planName: string;
  status: SubStatus;
  state: AccessState;
  access: 'full' | 'restrito';
  trialEndsAt: string | null;
  daysLeft: number | null;
  graceDaysLeft: number | null;
  salesWhatsapp: string | null;
  /** Only non-effective modules; null = no active plan has it. */
  suggestions: Partial<Record<ModuleKey, { slug: string; name: string } | null>>;
}

export interface MePlan extends MeAccess {
  plan: Omit<Plan, 'tenantsCount'>;
  modules: { plano: ModuleKey[]; adicionais: ModuleKey[] };
  limits: Limits;
  usage: { users: number; openCashRegisters: number; nfceMonth: number; nfseMonth: number; establishments: number };
}

export const ACCESS_QUERY_KEY = ['me-access'];

/** Subscription access of the logged tenant. Superadmin has no tenant, so it never fetches. */
export function useAccess() {
  const { user } = useAuth();
  const query = useQuery<MeAccess>({
    queryKey: ACCESS_QUERY_KEY,
    queryFn: async () => (await api.get('/me/access')).data,
    enabled: !!user && user.role?.toLowerCase() !== 'superadmin',
  });
  return { ...query, restricted: query.data?.access === 'restrito' };
}

export const RESTRICTED_HINT = 'Seu plano está em modo restrito. Fale com a softV para reativar.';

/** Props for a primary create CTA: disabled + tooltip while the subscription is restrito. */
export function useRestrictedProps() {
  const { restricted } = useAccess();
  return restricted ? { disabled: true, title: RESTRICTED_HINT } : {};
}

export function useMyPlan() {
  return useQuery<MePlan>({
    queryKey: ['me-plan'],
    queryFn: async () => (await api.get('/me/plan')).data,
    retry: false,
  });
}
