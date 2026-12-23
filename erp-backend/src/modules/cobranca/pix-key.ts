import { isValidCnpj, normalizeCnpj } from '../fiscal-config/utils/cnpj.util';

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'telefone' | 'evp';

function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  const dv = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(digits[i]) * (len + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return dv(9) === Number(digits[9]) && dv(10) === Number(digits[10]);
}

/** Returns the normalized key to store, or null when invalid for the type. */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const v = raw.trim();
  switch (type) {
    case 'cpf': {
      const d = v.replace(/\D/g, '');
      return isValidCpf(d) ? d : null;
    }
    case 'cnpj':
      return isValidCnpj(v) ? normalizeCnpj(v) : null;
    case 'email': {
      const e = v.toLowerCase();
      return e.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
    }
    case 'telefone':
      return /^\+55\d{10,11}$/.test(v) ? v : null;
    case 'evp': {
      const u = v.toLowerCase();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        u,
      )
        ? u
        : null;
    }
    default:
      return null;
  }
}
