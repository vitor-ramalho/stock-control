import { formatCurrency } from '@/lib/currency';
import type { AccessState, ModuleSource } from '@/hooks/use-plan';

export const ACCESS_STATE_LABEL: Record<AccessState, string> = {
  trial: 'Teste grátis',
  grace: 'Teste encerrado (carência)',
  trial_expired: 'Restrito (teste encerrado)',
  ativo: 'Ativo',
  inadimplente: 'Inadimplente',
  cancelado: 'Cancelado',
};

/** Tailwind classes per access state (same palette as the banner). */
export const ACCESS_STATE_CLASS: Record<AccessState, string> = {
  trial: 'border-blue-200 bg-blue-50 text-blue-800',
  grace: 'border-amber-300 bg-amber-50 text-amber-800',
  trial_expired: 'border-red-300 bg-red-50 text-red-800',
  ativo: 'border-green-300 bg-green-50 text-green-800',
  inadimplente: 'border-amber-300 bg-amber-50 text-amber-800',
  cancelado: 'border-red-300 bg-red-50 text-red-800',
};

export const SOURCE_LABEL: Record<ModuleSource, string> = {
  plano: 'plano',
  addon: 'add-on',
  removido: 'removido',
  inativo_dependencia: 'inativo por dependência',
  off: 'desligado',
};

/** Tenant-facing price: 0 means "not defined yet". */
export function tenantPriceLabel(cents: number): string {
  return cents > 0 ? `${formatCurrency(cents / 100)}/mês` : 'Sob consulta';
}

/** Backoffice price: 0 is shown explicitly as pending. */
export function backofficePriceLabel(cents: number): string {
  return cents > 0 ? formatCurrency(cents / 100) : 'R$ 0,00 · a definir';
}

/** "YYYY-MM-DD" -> "dd/MM/yyyy" without timezone math. */
export function formatLocalDate(date: string | null): string {
  if (!date) return '-';
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

/** Usage bar tone: amber from 80%, red at 100%. */
export function usageTone(used: number, max: number): 'ok' | 'warn' | 'full' {
  if (used >= max) return 'full';
  return used / max >= 0.8 ? 'warn' : 'ok';
}
