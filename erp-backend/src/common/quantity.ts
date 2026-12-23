import { BadRequestException } from '@nestjs/common';

export enum ProductUnit {
  UN = 'UN',
  KG = 'KG',
  L = 'L',
  M = 'M',
}

export const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 1000) / 1000;

/**
 * Line total, half-up to cents, via integer math (no float error: 13.965 -> 13.97).
 * Exact while q*1000 * price*100 < 2^53 (q < 1e6, price < R$ 90k).
 */
export const lineSubtotal = (quantity: number, price: number): number =>
  Math.round((Math.round(quantity * 1000) * Math.round(price * 100)) / 1000) /
  100;

export function assertQuantity(
  unit: ProductUnit | string,
  quantity: number,
): void {
  if (unit === ProductUnit.UN && !Number.isInteger(quantity)) {
    throw new BadRequestException(
      'Quantidade deve ser inteira para produtos em UN',
    );
  }
}

/** pt-BR quantity for messages: "3" for UN, "0,200 kg" otherwise. */
export function formatQty(
  quantity: number,
  unit: ProductUnit | string = ProductUnit.UN,
): string {
  if (unit === ProductUnit.UN) return String(quantity);
  return `${quantity.toFixed(3).replace('.', ',')} ${unit.toLowerCase()}`;
}

/** "Itens vendidos" (AC28): UN adds its quantity, any other unit adds 1 per line. */
export const itemCount = (
  items: { quantity: number; unit?: ProductUnit | string }[],
): number =>
  items.reduce(
    (sum, i) =>
      sum + (!i.unit || i.unit === ProductUnit.UN ? Number(i.quantity) : 1),
    0,
  );
