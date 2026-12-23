import { BadRequestException } from '@nestjs/common';
import {
  assertQuantity,
  formatQty,
  itemCount,
  lineSubtotal,
  ProductUnit,
  round2,
  round3,
} from './quantity';

describe('quantity', () => {
  it('lineSubtotal rounds half-up to cents without float error', () => {
    expect(lineSubtotal(0.35, 39.9)).toBe(13.97);
    expect(lineSubtotal(0.31, 45)).toBe(13.95);
    expect(lineSubtotal(3, 10.5)).toBe(31.5);
    expect(lineSubtotal(0.005, 1)).toBe(0.01);
    expect(lineSubtotal(0.004, 1)).toBe(0);
  });

  it('round2 / round3', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round3(0.0005)).toBe(0.001);
  });

  it('assertQuantity enforces integers only for UN', () => {
    expect(() => assertQuantity(ProductUnit.UN, 2.5)).toThrow(
      BadRequestException,
    );
    expect(() => assertQuantity(ProductUnit.UN, 2)).not.toThrow();
    expect(() => assertQuantity(ProductUnit.KG, 0.001)).not.toThrow();
  });

  it('formatQty uses pt-BR and unit', () => {
    expect(formatQty(0.2, ProductUnit.KG)).toBe('0,200 kg');
    expect(formatQty(3, ProductUnit.UN)).toBe('3');
    expect(formatQty(2.5, ProductUnit.M)).toBe('2,500 m');
  });

  it('itemCount: UN adds quantity, others add 1', () => {
    expect(
      itemCount([
        { quantity: 3, unit: 'UN' },
        { quantity: 0.35, unit: 'KG' },
        { quantity: 2 },
      ]),
    ).toBe(6);
  });
});
