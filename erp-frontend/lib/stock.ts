import type { ProductUnit } from '@/types';

/** Single low-stock rule shared by Painel, Estoque and PDV so their counts agree. */
export const LOW_STOCK_THRESHOLD = 10;

export function isLowStock(quantity: number): boolean {
  return quantity > 0 && quantity <= LOW_STOCK_THRESHOLD;
}

export const UNIT_OPTIONS: ProductUnit[] = ['UN', 'KG', 'L', 'M'];

const UNIT_LABEL: Record<ProductUnit, string> = { UN: 'un.', KG: 'kg', L: 'L', M: 'm' };

/** "kg" / "L" / "m" / "un." */
export const unitSuffix = (unit: ProductUnit = 'UN') => UNIT_LABEL[unit];

/** "3" for UN, "0,350 kg" / "1,500 L" / "2,500 m" otherwise (pt-BR). */
export function formatQuantity(quantity: number, unit: ProductUnit = 'UN'): string {
  if (unit === 'UN') return String(Number(quantity));
  const n = Number(quantity).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return `${n} ${UNIT_LABEL[unit]}`;
}

/** "R$ 39,90/kg" for non-UN products, plain price for UN. */
export const unitPriceSuffix = (unit: ProductUnit = 'UN') => (unit === 'UN' ? '' : `/${UNIT_LABEL[unit]}`);

export type QuantityParse = { value: number; error?: undefined } | { value?: undefined; error: string };

/** Parses user text (comma or dot): > 0, at most 3 decimals, integer for UN. */
export function parseQuantity(text: string, unit: ProductUnit = 'UN', allowZero = false): QuantityParse {
  const s = text.trim().replace(',', '.');
  if (s === '') return { error: 'Informe a quantidade' };
  if (!/^\d+(\.\d*)?$/.test(s)) return { error: 'Quantidade inválida' };
  const decimals = s.split('.')[1] ?? '';
  if (decimals.length > 3) return { error: 'Use no máximo 3 casas decimais' };
  const value = Number(s);
  if (unit === 'UN' && !Number.isInteger(value)) return { error: 'Quantidade deve ser inteira para produtos em UN' };
  if (value === 0 && !allowZero) return { error: 'A quantidade deve ser maior que zero' };
  return { value };
}

/** Mirrors the server's lineSubtotal: integer math, half-up to cents (13.965 -> 13.97). */
export const lineSubtotal = (quantity: number, price: number): number =>
  Math.round((Math.round(quantity * 1000) * Math.round(price * 100)) / 1000) / 100;

/** Header count: UN adds its quantity, any other unit adds 1 per line (kg are never added to units). */
export const itemCount = (items: Array<{ quantity: number; unit?: ProductUnit }>): number =>
  items.reduce((sum, i) => sum + ((i.unit ?? 'UN') === 'UN' ? i.quantity : 1), 0);
