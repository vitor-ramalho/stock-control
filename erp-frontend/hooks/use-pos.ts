import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { toast } from 'sonner';
import { ScaleLabelConfig } from '@/types';

export interface CheckoutPayload {
  items: Array<{
    productId: string;
    quantity: number;
    unitPrice: number;
    scaleLabel?: string;
  }>;
  paymentMethod: 'cash' | 'credit_card' | 'debit_card' | 'pix';
  customerName?: string;
  customerId?: string;
  discount?: number;
  tax?: number;
  total: number;
  amountReceived?: number;
}

export interface CheckoutResponse {
  saleId: string;
  receiptNumber: string;
  subtotal?: number;
  discount?: number;
  tax?: number;
  total: number;
  change?: number;
  createdAt: string;
  paymentMethod?: string;
  customerName?: string;
  customerId?: string;
}

// Checkout mutation
export function useCheckout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: CheckoutPayload) => {
      const response = await api.post('/pos/checkout', payload);
      return response.data as CheckoutResponse;
    },
    onSuccess: () => {
      // drawer summary, sales list and stock all change with a sale
      queryClient.invalidateQueries({ queryKey: ['cash-register'] });
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Venda concluída com sucesso');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao finalizar a venda');
    },
  });
}

// Quick sale (for testing or simplified checkout)
export function useQuickSale() {
  return useMutation({
    mutationFn: async (payload: CheckoutPayload) => {
      const response = await api.post('/pos/quick-sale', payload);
      return response.data;
    },
    onSuccess: () => {
      toast.success('Venda rápida concluída');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha na venda rápida');
    },
  });
}

// null = scale-label reading is off for this tenant (the default)
export function useScaleLabelConfig() {
  return useQuery<ScaleLabelConfig | null>({
    queryKey: ['pos', 'scale-label-config'],
    queryFn: async () => {
      const response = await api.get('/pos/scale-label-config');
      return response.data || null;
    },
  });
}

export function useUpdateScaleLabelConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (config: ScaleLabelConfig | { disabled: true }) => {
      const response = await api.put('/pos/scale-label-config', config);
      return (response.data || null) as ScaleLabelConfig | null;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['pos', 'scale-label-config'], data);
      toast.success('Configuração da etiqueta salva');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao salvar a configuração');
    },
  });
}
