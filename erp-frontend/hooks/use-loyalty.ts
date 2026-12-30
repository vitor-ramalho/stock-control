import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { create } from 'zustand';
import api, { apiErrorCode, apiErrorMessage } from '@/lib/api';
import type { LedgerResult, LoyaltyCard, Metrics, Movement, ProgramInput, ProgramResponse } from '@/types/loyalty';

export const isModuleDisabled = (error: unknown) => apiErrorCode(error) === 'MODULE_DISABLED';

const UNDO_WINDOW_MS = 15 * 60_000;

/** UI-only: when each card was credited in this browser session (drives "Desfazer"). */
export const useSessionCredits = create<{
  at: Record<string, number>;
  mark: (cardId: string) => void;
  clear: (cardId: string) => void;
}>((set) => ({
  at: {},
  mark: (cardId) => set((s) => ({ at: { ...s.at, [cardId]: Date.now() } })),
  clear: (cardId) =>
    set((s) => {
      const at = { ...s.at };
      delete at[cardId];
      return { at };
    }),
}));

export function useCanUndo(cardId: string) {
  const at = useSessionCredits((s) => s.at[cardId]);
  const clear = useSessionCredits((s) => s.clear);
  useEffect(() => {
    if (!at) return;
    const timer = setTimeout(() => clear(cardId), at + UNDO_WINDOW_MS - Date.now());
    return () => clearTimeout(timer);
  }, [at, cardId, clear]);
  return !!at;
}

/** Card search from 3 characters, debounced 300 ms; `term` is '' below that. */
export function useSearchTerm(q: string) {
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const typed = q.trim();
  return { term: typed.length >= 3 && term.length >= 3 ? term : '', pending: typed.length >= 3 && typed !== term };
}

export function useProgram() {
  return useQuery<ProgramResponse>({
    queryKey: ['loyalty', 'program'],
    queryFn: async () => (await api.get('/loyalty/program')).data,
  });
}

export function useSaveProgram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ProgramInput) => (await api.put('/loyalty/program', data)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['loyalty', 'program'] });
      toast.success('Programa salvo');
    },
  });
}

export function useCards(q: string, limit: number, enabled = true) {
  return useQuery<LoyaltyCard[]>({
    queryKey: ['loyalty', 'cards', q, limit],
    queryFn: async () => (await api.get('/loyalty/cards', { params: { q: q || undefined, limit } })).data,
    enabled,
  });
}

export function useCard(id: string | null) {
  return useQuery<LoyaltyCard>({
    queryKey: ['loyalty', 'card', id],
    queryFn: async () => (await api.get(`/loyalty/cards/${id}`)).data,
    enabled: !!id,
    retry: false,
  });
}

export async function lookupCard(serial: string): Promise<LoyaltyCard> {
  return (await api.get(`/loyalty/lookup/${serial}`)).data;
}

export function useMovements() {
  return useQuery<Movement[]>({
    queryKey: ['loyalty', 'movements'],
    queryFn: async () => (await api.get('/loyalty/movements', { params: { limit: 100 } })).data,
    staleTime: 0,
  });
}

export function useMetrics() {
  return useQuery<Metrics>({
    queryKey: ['loyalty', 'metrics'],
    queryFn: async () => (await api.get('/loyalty/metrics')).data,
    staleTime: 0,
  });
}

type CardAction =
  | { type: 'credit'; requestId: string; amountCents?: number }
  | { type: 'redeem'; requestId: string }
  | { type: 'adjust'; requestId: string; points: number; reason: string }
  | { type: 'undo' };

/** Every balance change of one card; success callbacks belong to the caller. */
export function useCardAction(cardId: string) {
  const queryClient = useQueryClient();
  return useMutation<LedgerResult, unknown, CardAction>({
    mutationFn: async ({ type, ...body }) => (await api.post(`/loyalty/cards/${cardId}/${type}`, body)).data,
    onSuccess: (result) => {
      queryClient.setQueryData<LoyaltyCard>(['loyalty', 'card', cardId], (c) => c && { ...c, points: result.points });
    },
    onError: (error) => {
      if (!isModuleDisabled(error)) toast.error(apiErrorMessage(error, 'Não foi possível concluir. Tente novamente.'));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['loyalty'] }),
  });
}

export function useDeleteCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (cardId: string) => (await api.delete(`/loyalty/cards/${cardId}`)).data,
    onSuccess: (_data, cardId) => {
      queryClient.removeQueries({ queryKey: ['loyalty', 'card', cardId] });
      queryClient.invalidateQueries({ queryKey: ['loyalty'] });
      toast.success('Dados do cliente excluídos');
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível excluir. Tente novamente.')),
  });
}
