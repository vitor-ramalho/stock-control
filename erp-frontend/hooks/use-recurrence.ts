import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '@/lib/api';
import { apiErrorMessage, type PaymentMethodKey } from '@/hooks/use-service-orders';
import type { ContractStatus, RunStatus } from '@/lib/labels';
import type { Customer } from '@/types';

export interface ContractItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface RecurringRun {
  id: string;
  competence: string;
  status: RunStatus;
  note: string | null;
  serviceOrderId: string | null;
}

export interface RecurringContract {
  id: string;
  customerId: string;
  customer?: Customer;
  description: string;
  items: ContractItem[];
  billingDay: number;
  startDate: string;
  endDate: string | null;
  status: ContractStatus;
  autoBill: boolean;
  paymentMethod: PaymentMethodKey | null;
  autoNfse: boolean;
  dueDays?: number;
  runs?: RecurringRun[];
}

export interface ContractInput {
  customerId: string;
  description: string;
  items: ContractItem[];
  billingDay: number;
  startDate: string;
  endDate?: string;
  autoBill: boolean;
  paymentMethod?: PaymentMethodKey;
  autoNfse: boolean;
  /** Days after the run date for the receivable (financeiro on, billed a prazo). */
  dueDays?: number;
}

export interface ContractFilters {
  status?: ContractStatus;
  search?: string;
  page: number;
  pageSize: number;
}

export type ContractAction = 'pause' | 'resume' | 'end';

export const contractMonthly = (items: ContractItem[]) =>
  Math.round(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0) * 100) / 100;

export function useContracts(filters: ContractFilters) {
  return useQuery<{ items: RecurringContract[]; total: number; page: number; pageSize: number }>({
    queryKey: ['recurring-contracts', 'list', filters],
    queryFn: async () => (await api.get('/recurring-contracts', { params: filters })).data,
    retry: false,
  });
}

export function useContract(id: string | null) {
  return useQuery<RecurringContract>({
    queryKey: ['recurring-contracts', 'detail', id],
    queryFn: async () => (await api.get(`/recurring-contracts/${id}`)).data,
    enabled: !!id,
    retry: false,
  });
}

export function useCreateContract() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ContractInput) => (await api.post('/recurring-contracts', data)).data as RecurringContract,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recurring-contracts'] });
      toast.success('Contrato criado');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao criar contrato')),
  });
}

/** Backend update ignores customer and start date (not editable). */
export function useUpdateContract(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ContractInput) => {
      const rest: Partial<ContractInput> = { ...data };
      delete rest.customerId;
      delete rest.startDate;
      return (await api.put(`/recurring-contracts/${id}`, rest)).data as RecurringContract;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recurring-contracts'] });
      toast.success('Contrato atualizado');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao atualizar contrato')),
  });
}

export function useContractAction(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: ContractAction) =>
      (await api.post(`/recurring-contracts/${id}/${action}`)).data as RecurringContract,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recurring-contracts'] }),
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao executar a ação')),
  });
}

export function useRunDue() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post('/recurring-contracts/run-due')).data as RecurringRun[],
    onSuccess: (runs) => {
      queryClient.invalidateQueries({ queryKey: ['recurring-contracts'] });
      queryClient.invalidateQueries({ queryKey: ['service-orders'] });
      const failed = runs.filter((r) => r.status === 'failed').length;
      const ok = runs.length - failed;
      if (runs.length === 0) toast.info('Nenhuma cobrança pendente para gerar');
      else if (failed) toast.warning(`${ok} OS geradas, ${failed} com falha`);
      else toast.success(`${ok} ${ok === 1 ? 'OS gerada' : 'OS geradas'}`);
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao gerar cobranças')),
  });
}
