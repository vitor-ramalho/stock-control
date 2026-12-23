import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '@/lib/api';
import { apiErrorMessage, type PaymentMethodKey } from '@/hooks/use-service-orders';
import type { TitleStatus, TitleType } from '@/lib/labels';

// Types mirror the frozen API contract in docs/specs/financeiro/TECHPLAN.md. Money = reais (number), dates YYYY-MM-DD.
export type CategoryKind = 'receita' | 'despesa';

export interface FinanceCategory {
  id: string;
  name: string;
  kind: CategoryKind;
  active: boolean;
  isSystem: boolean;
  inUse: boolean;
}

export interface FinanceTitle {
  id: string;
  type: TitleType;
  description: string;
  categoryId: string;
  categoryName: string;
  customerId: string | null;
  customerName: string | null;
  counterpartyName: string | null;
  dueDate: string;
  amount: number;
  paidAmount: number;
  balance: number;
  status: TitleStatus;
  overdue: boolean;
  paidAt: string | null;
  origin: 'manual' | 'os' | 'recorrencia';
  originId: string | null;
  notes: string | null;
  groupId: string | null;
  installmentNumber: number | null;
  installmentCount: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinancePayment {
  id: string;
  titleId: string;
  amount: number;
  paidAt: string;
  paymentMethod: PaymentMethodKey;
  source: 'manual' | 'cobranca';
  externalRef: string | null;
  cashEntryId: string | null;
  reversedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export type FinanceTitleDetail = FinanceTitle & { payments: FinancePayment[] };

export interface TitleFilters {
  type: TitleType;
  status?: TitleStatus | 'vencido';
  dueFrom?: string;
  dueTo?: string;
  categoryId?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface TitleInput {
  type: TitleType;
  description: string;
  categoryId: string;
  customerId?: string;
  counterpartyName?: string;
  dueDate: string;
  amount: number;
  notes?: string;
  schedule?: { mode: 'parcelas' | 'repetir'; count: number };
}

export type TitleUpdate = Partial<Omit<TitleInput, 'type' | 'schedule'>>;

export interface TitlePreviewRow {
  dueDate: string;
  amount: number;
  installmentNumber: number;
  installmentCount: number;
}

export interface SettleInput {
  idempotencyKey?: string;
  amount: number;
  paidAt?: string;
  paymentMethod: PaymentMethodKey;
  registerCash?: boolean;
}

export interface CashFlowBucket {
  key: string;
  realizedIn: number;
  realizedOut: number;
  forecastIn: number;
  forecastOut: number;
  balance: number;
}

export interface CashFlow {
  buckets: CashFlowBucket[];
  overdue: { in: number; out: number };
  totals: { realizedIn: number; realizedOut: number; forecastIn: number; forecastOut: number };
}

export interface DreLine {
  category: string;
  amount: number;
}

export interface DreMonth {
  receitas: DreLine[];
  despesas: DreLine[];
  totalReceitas: number;
  totalDespesas: number;
  result: number;
}

export type Dre = DreMonth & { month: string; previous: DreMonth };

interface CountSum {
  count: number;
  sum: number;
}

export interface FinanceSummary {
  today: string;
  payToday: CountSum;
  receiveToday: CountSum;
  overduePay: CountSum;
  overdueReceive: CountSum;
  monthProjected: number;
}

const KEY = ['finance'] as const;

/** Mutations can touch titles, reports, the cash register and (OS billing) service orders. */
function useInvalidateFinance() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: KEY });
    queryClient.invalidateQueries({ queryKey: ['cash-register'] });
  };
}

export function useCategories(opts: { kind?: CategoryKind; includeInactive?: boolean } = {}) {
  return useQuery<FinanceCategory[]>({
    queryKey: [...KEY, 'categories', opts],
    queryFn: async () => (await api.get('/finance/categories', { params: opts })).data,
    retry: false,
  });
}

export function useCreateCategory() {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async (data: { name: string; kind: CategoryKind }) =>
      (await api.post('/finance/categories', data)).data as FinanceCategory,
    onSuccess: () => {
      invalidate();
      toast.success('Categoria criada');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao criar categoria')),
  });
}

export function useUpdateCategory() {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string; name?: string; active?: boolean }) =>
      (await api.patch(`/finance/categories/${id}`, data)).data as FinanceCategory,
    onSuccess: invalidate,
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao atualizar categoria')),
  });
}

export function useDeleteCategory() {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async (id: string) =>
      (await api.delete(`/finance/categories/${id}`)).data as { deleted?: boolean; deactivated?: boolean },
    onSuccess: (r) => {
      invalidate();
      toast.success(r.deactivated ? 'Categoria em uso: desativada' : 'Categoria removida');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao remover categoria')),
  });
}

export function useTitles(filters: TitleFilters) {
  return useQuery<{ items: FinanceTitle[]; total: number; page: number; pageSize: number }>({
    queryKey: [...KEY, 'titles', filters],
    queryFn: async () => (await api.get('/finance/titles', { params: filters })).data,
    retry: false,
  });
}

export function useTitle(id: string | null) {
  return useQuery<FinanceTitleDetail>({
    queryKey: [...KEY, 'title', id],
    queryFn: async () => (await api.get(`/finance/titles/${id}`)).data,
    enabled: !!id,
    retry: false,
  });
}

export function usePreviewTitles() {
  return useMutation({
    mutationFn: async (data: TitleInput) => (await api.post('/finance/titles/preview', data)).data as TitlePreviewRow[],
  });
}

export function useCreateTitles() {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async (data: TitleInput) => (await api.post('/finance/titles', data)).data as FinanceTitle[],
    onSuccess: (rows) => {
      invalidate();
      toast.success(rows.length > 1 ? `${rows.length} títulos criados` : 'Título criado');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao criar título')),
  });
}

export function useUpdateTitle(id: string) {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async (data: TitleUpdate) => (await api.patch(`/finance/titles/${id}`, data)).data as FinanceTitle,
    onSuccess: () => {
      invalidate();
      toast.success('Título atualizado');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao atualizar título')),
  });
}

export function useCancelTitle() {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async (id: string) => (await api.post(`/finance/titles/${id}/cancel`)).data as FinanceTitle,
    onSuccess: () => {
      invalidate();
      toast.success('Título cancelado');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao cancelar título')),
  });
}

/** Errors are not toasted: the dialog shows them inline (422 balance, 409 not open). */
export function useSettleTitle(id: string) {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async (data: SettleInput) =>
      (await api.post(`/finance/titles/${id}/payments`, data)).data as {
        title: FinanceTitle;
        payment: FinancePayment;
        alreadyApplied: boolean;
      },
    onSuccess: () => {
      invalidate();
      toast.success('Baixa registrada');
    },
  });
}

export function useReversePayment() {
  const invalidate = useInvalidateFinance();
  return useMutation({
    mutationFn: async ({ titleId, paymentId }: { titleId: string; paymentId: string }) =>
      (await api.delete(`/finance/titles/${titleId}/payments/${paymentId}`)).data as FinanceTitle,
    onSuccess: () => {
      invalidate();
      toast.success('Baixa estornada');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao estornar')),
  });
}

export function useCashFlow(params: { from: string; to: string; groupBy: 'day' | 'month' }) {
  return useQuery<CashFlow>({
    queryKey: [...KEY, 'cash-flow', params],
    queryFn: async () => (await api.get('/finance/cash-flow', { params })).data,
    retry: false,
  });
}

export function useDre(month: string) {
  return useQuery<Dre>({
    queryKey: [...KEY, 'dre', month],
    queryFn: async () => (await api.get('/finance/dre', { params: { month } })).data,
    retry: false,
  });
}

export function useFinanceSummary(enabled: boolean) {
  return useQuery<FinanceSummary>({
    queryKey: [...KEY, 'summary'],
    queryFn: async () => (await api.get('/finance/summary')).data,
    enabled,
    retry: false,
  });
}
