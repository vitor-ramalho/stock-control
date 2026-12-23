import { BadRequestException } from '@nestjs/common';
import {
  parseScaleLabel,
  resolveScaleLabel,
  ScaleLabelConfig,
} from './scale-label';

const price4: ScaleLabelConfig = { codeLength: 4, valueType: 'price' };
const weight4: ScaleLabelConfig = { codeLength: 4, valueType: 'weight' };

/** Build a valid 13-digit label from the first 12 digits. */
function withDv(first12: string): string {
  const sum = [...first12].reduce(
    (s, c, i) => s + Number(c) * (i % 2 ? 3 : 1),
    0,
  );
  return first12 + ((10 - (sum % 10)) % 10);
}

describe('scale label', () => {
  it('price label 2001200013966 -> code 12, R$ 13,96, q 0.350 at R$ 39,90', () => {
    const parsed = parseScaleLabel('2001200013966', price4);
    expect(parsed).toEqual({ scaleCode: 12, value: 1396 });
    expect(resolveScaleLabel(parsed, 39.9, price4)).toEqual({
      quantity: 0.35,
      subtotal: 13.96,
    });
  });

  it('weight label 00350 -> 0.350 kg, R$ 13,97', () => {
    const label = withDv('200120000350');
    const parsed = parseScaleLabel(label, weight4);
    expect(resolveScaleLabel(parsed, 39.9, weight4)).toEqual({
      quantity: 0.35,
      subtotal: 13.97,
    });
  });

  it('price label after a price change derives quantity from the current price (AC22)', () => {
    const parsed = parseScaleLabel('2001200013966', price4);
    expect(resolveScaleLabel(parsed, 45, price4)).toEqual({
      quantity: 0.31,
      subtotal: 13.96,
    });
  });

  it('rejects a bad check digit', () => {
    expect(() => parseScaleLabel('2001200013967', price4)).toThrow(
      'Etiqueta inválida (dígito verificador)',
    );
  });

  it('rejects a label whose filler digits are not all 0', () => {
    expect(() => parseScaleLabel(withDv('200121000350'), price4)).toThrow(
      'Etiqueta inválida',
    );
  });

  it('rejects a zero value', () => {
    expect(() => parseScaleLabel(withDv('200120000000'), price4)).toThrow(
      'Etiqueta com peso/valor zero',
    );
  });

  it('rejects a price label whose quantity rounds to zero', () => {
    const parsed = parseScaleLabel(withDv('200120000001'), price4); // R$ 0,01
    expect(() => resolveScaleLabel(parsed, 100000, price4)).toThrow(
      BadRequestException,
    );
  });

  it('rejects labels that are not 13 digits starting with 2', () => {
    expect(() => parseScaleLabel('200120001396', price4)).toThrow(
      BadRequestException,
    );
    expect(() => parseScaleLabel('7891000100103', price4)).toThrow(
      BadRequestException,
    );
    expect(() => parseScaleLabel('20012000139AB', price4)).toThrow(
      BadRequestException,
    );
  });

  it('honours codeLength 5 and 6 offsets', () => {
    expect(
      parseScaleLabel(withDv('200012000350'), {
        codeLength: 5,
        valueType: 'weight',
      }).scaleCode,
    ).toBe(12);
    expect(
      parseScaleLabel(withDv('200001200350'), {
        codeLength: 6,
        valueType: 'weight',
      }).scaleCode,
    ).toBe(12);
    // codeLength too short for this label: the leftover code digits are non-zero filler
    expect(() =>
      parseScaleLabel(withDv('200001200350'), {
        codeLength: 4,
        valueType: 'weight',
      }),
    ).toThrow('Etiqueta inválida');
  });
});
