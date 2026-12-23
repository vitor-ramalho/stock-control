import { BadRequestException } from '@nestjs/common';
import { lineSubtotal, round2, round3 } from '../../common/quantity';

export type ScaleLabelConfig = {
  codeLength: 4 | 5 | 6;
  valueType: 'price' | 'weight';
};

export const ZERO_VALUE_MSG = 'Etiqueta com peso/valor zero';

/** EAN-13 check digit of the first 12 digits. */
const checkDigit = (d: number[]): number =>
  (10 - (d.slice(0, 12).reduce((s, n, i) => s + n * (i % 2 ? 3 : 1), 0) % 10)) %
  10;

/**
 * Layout: 2 | code (N digits) | filler (ignored) | value (digits 8-12) | DV.
 * Value decimals follow valueType: weight = 3 (kg), price = 2 (R$).
 */
export function parseScaleLabel(
  code: string,
  cfg: ScaleLabelConfig,
): { scaleCode: number; value: number } {
  if (!/^2\d{12}$/.test(code)) {
    throw new BadRequestException('Etiqueta inválida');
  }
  const d = [...code].map(Number);
  if (checkDigit(d) !== d[12]) {
    throw new BadRequestException('Etiqueta inválida (dígito verificador)');
  }
  // Filler digits must be 0, or a mis-configured codeLength would silently undercharge.
  if (!/^0*$/.test(code.slice(1 + cfg.codeLength, 7))) {
    throw new BadRequestException('Etiqueta inválida');
  }
  const value = Number(code.slice(7, 12));
  if (value === 0) throw new BadRequestException(ZERO_VALUE_MSG);
  return { scaleCode: Number(code.slice(1, 1 + cfg.codeLength)), value };
}

/** Quantity and charged subtotal for a parsed label against the product's current price. */
export function resolveScaleLabel(
  parsed: { value: number },
  price: number,
  cfg: ScaleLabelConfig,
): { quantity: number; subtotal: number } {
  if (cfg.valueType === 'weight') {
    const quantity = round3(parsed.value / 1000);
    return { quantity, subtotal: lineSubtotal(quantity, price) };
  }
  // Price label: charge the printed total, derive the quantity from the current price.
  const subtotal = round2(parsed.value / 100);
  const quantity = price > 0 ? round3(subtotal / price) : 0;
  if (quantity <= 0) throw new BadRequestException(ZERO_VALUE_MSG);
  return { quantity, subtotal };
}
