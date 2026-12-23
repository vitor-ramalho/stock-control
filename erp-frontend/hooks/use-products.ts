import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { Product, ProductFormData, ScaleLabelLookup } from '@/types';
import { toast } from 'sonner';

export function useProducts() {
  return useQuery<Product[]>({
    queryKey: ['products'],
    queryFn: async () => {
      const response = await api.get('/products');
      return response.data;
    },
  });
}

export const productSearchKey = (query: string) => ['products', 'search', query] as const;

export async function searchProducts(query: string): Promise<Product[]> {
  const response = await api.get('/products/search', { params: { q: query } });
  return response.data;
}

export function useSearchProducts(query: string) {
  return useQuery<Product[]>({
    queryKey: productSearchKey(query),
    queryFn: () => searchProducts(query),
    // empty query lists every product (the API returns all on an empty q)
  });
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ProductFormData) => {
      const response = await api.post('/products', data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Produto criado com sucesso');
    },
    onError: (error) => {
      const err = error as { response?: { status?: number; data?: { message?: string } } };
      if (err.response?.status === 409) return; // duplicate PLU: shown inline on the field, no toast
      toast.error(err.response?.data?.message || 'Falha ao criar produto');
    },
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<ProductFormData> }) => {
      const response = await api.patch(`/products/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Produto atualizado com sucesso');
    },
    onError: (error) => {
      const err = error as { response?: { status?: number; data?: { message?: string } } };
      if (err.response?.status === 409) return; // duplicate PLU: shown inline on the field, no toast
      toast.error(err.response?.data?.message || 'Falha ao atualizar produto');
    },
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/products/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Produto excluído com sucesso');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao excluir produto');
    },
  });
}

// Scale label (EAN-13 printed by the store's scale): the server parses it and returns the line to add.
export function useScaleLabelLookup() {
  return useMutation({
    mutationFn: async (code: string) => {
      const response = await api.get(`/products/scale-label/${code}`);
      return response.data as ScaleLabelLookup;
    },
    // errors are shown by the caller: the PDV needs to tell server messages from network failures
  });
}
