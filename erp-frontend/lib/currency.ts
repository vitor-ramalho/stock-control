/**
 * Format number to Brazilian Real (BRL) currency
 */
export function formatCurrency(value: number | string): string {
  const numValue = typeof value === 'string' ? parseFloat(value) : value;
  
  if (isNaN(numValue)) {
    return 'R$ 0,00';
  }

  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(numValue);
}

/**
 * Parse a typed money string to number. Accepts comma or dot as the decimal separator:
 * "24,90", "24.90", "R$ 1.234,56" and "1,234.56" all work. The last separator is the
 * decimal one when followed by at most 2 digits; any other separator is a thousands mark.
 */
export function parseCurrency(value: string): number {
  const cleaned = (value || '').replace(/[^\d.,]/g, '');
  const lastSep = Math.max(cleaned.lastIndexOf(','), cleaned.lastIndexOf('.'));
  const decimals = lastSep >= 0 ? cleaned.slice(lastSep + 1) : '';
  const hasDecimals = lastSep >= 0 && decimals.length <= 2;
  const integer = (hasDecimals ? cleaned.slice(0, lastSep) : cleaned).replace(/[.,]/g, '');
  const parsed = Number(`${integer || '0'}.${hasDecimals && decimals ? decimals : '0'}`);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Format number input as user types (for controlled inputs)
 * Example: user types "12345" -> displays "R$ 123,45"
 */
export function formatCurrencyInput(value: string): string {
  // Remove all non-numeric characters
  const numbers = value.replace(/\D/g, '');
  
  if (!numbers) return '';
  
  // Convert to cents
  const cents = parseInt(numbers, 10);
  
  // Convert to reais
  const reais = cents / 100;
  
  return formatCurrency(reais);
}

/**
 * Get numeric value from formatted currency input
 */
export function getCurrencyValue(formattedValue: string): number {
  return parseCurrency(formattedValue);
}
