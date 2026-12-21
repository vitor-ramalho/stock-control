'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { formatCurrency, parseCurrency } from '@/lib/currency';

export interface CurrencyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value?: number;
  onValueChange?: (value: number) => void;
}

/** BRL input: shows "R$ 24,90" at rest; while editing accepts "24,90" or "24.90". */
const CurrencyInput = React.forwardRef<HTMLInputElement, CurrencyInputProps>(
  ({ value = 0, onValueChange, onFocus, onBlur, ...props }, ref) => {
    const [draft, setDraft] = React.useState<string | null>(null);

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      // Empty instead of "0" so typing replaces the default.
      setDraft(value ? value.toFixed(2).replace('.', ',') : '');
      e.target.select();
      onFocus?.(e);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const typed = e.target.value.replace(/[^\d.,]/g, '');
      setDraft(typed);
      onValueChange?.(parseCurrency(typed));
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      setDraft(null);
      onBlur?.(e);
    };

    return (
      <Input
        ref={ref}
        type="text"
        inputMode="decimal"
        value={draft ?? formatCurrency(value)}
        onChange={handleChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        placeholder="R$ 0,00"
        {...props}
      />
    );
  }
);

CurrencyInput.displayName = 'CurrencyInput';

export { CurrencyInput };
