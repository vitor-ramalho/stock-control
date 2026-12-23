import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '@/lib/api';
import type { ServiceOrderOrigin, ServiceOrderStatus } from '@/lib/labels';
import type { Customer } from '@/types';

export interface ServiceOrderItem {
  id: string;
  type: 'service' | 'part';
  productId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface ServiceOrder {
  id: string;
  number: number;
  customerId: string;
  customer?: Customer;
  status: ServiceOrderStatus;
  origin: ServiceOrderOrigin;
  notes: string | null;
  scheduledAt: string | null;
  professionalName: string | null;
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: string | null;
  billedAt: string | null;
  concludedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  items?: ServiceOrderItem[];
}

export interface ServiceOrderItemInput {
  type: 'service' | 'part';
  productId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface ServiceOrderInput {
  customerId: string;
  items: ServiceOrderItemInput[];
  discount?: number;
  notes?: string;
  scheduledAt?: string;
  professionalName?: string;
}

export interface ServiceOrderFilters {
  status?: ServiceOrderStatus;
  origin?: ServiceOrderOrigin;
  search?: string;
  page: number;
  pageSize: number;
}

export type PaymentMethodKey = 'cash' | 'credit_card' | 'debit_card' | 'pix';
export type ServiceOrderAction = 'start' | 'conclude' | 'cancel' | 'bill';

/** Backend message (string or class-validator array) or a fallback. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  const message = (error as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  return Array.isArray(message) ? message.join('; ') : message || fallback;
}

export function useServiceOrders(filters: ServiceOrderFilters) {
  return useQuery<{ items: ServiceOrder[]; total: number; page: number; pageSize: number }>({
    queryKey: ['service-orders', 'list', filters],
    queryFn: async () => (await api.get('/service-orders', { params: filters })).data,
    retry: false,
  });
}

export function useServiceOrder(id: string | null) {
  return useQuery<ServiceOrder>({
    queryKey: ['service-orders', 'detail', id],
    queryFn: async () => (await api.get(`/service-orders/${id}`)).data,
    enabled: !!id,
    retry: false,
  });
}

export function useCreateServiceOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ServiceOrderInput) => (await api.post('/service-orders', data)).data as ServiceOrder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] });
      toast.success('Ordem de serviço criada');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao criar ordem de serviço')),
  });
}

export function useUpdateServiceOrder(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ServiceOrderInput) => (await api.put(`/service-orders/${id}`, data)).data as ServiceOrder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] });
      toast.success('Ordem de serviço atualizada');
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Falha ao atualizar ordem de serviço')),
  });
}

/** start | conclude | cancel | bill. Errors are NOT toasted: the detail page shows them inline (409 stock). */
export function useServiceOrderAction(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      action,
      paymentMethod,
      dueDate,
    }: {
      action: ServiceOrderAction;
      paymentMethod?: PaymentMethodKey;
      /** a prazo (financeiro on): YYYY-MM-DD; sent instead of paymentMethod. */
      dueDate?: string;
    }) =>
      (await api.post(`/service-orders/${id}/${action}`, action === 'bill' ? (dueDate ? { dueDate } : { paymentMethod }) : undefined))
        .data as ServiceOrder,
    onSuccess: () => {
      // conclude/cancel move stock; bill may post to the cash register
      queryClient.invalidateQueries({ queryKey: ['service-orders'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['cash-register'] });
      queryClient.invalidateQueries({ queryKey: ['finance'] });
    },
  });
}
