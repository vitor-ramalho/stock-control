'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { parseCurrency } from '@/lib/currency';
import { cn } from '@/lib/utils';

const formatAmount = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface CurrencyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value?: number;
  onValueChange?: (value: number) => void;
}

/** BRL input with a fixed "R$" prefix: shows "24,90" at rest; while editing accepts "24,90" or "24.90". */
const CurrencyInput = React.forwardRef<HTMLInputElement, CurrencyInputProps>(
  ({ value = 0, onValueChange, onFocus, onBlur, className, ...props }, ref) => {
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
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          R$
        </span>
        <Input
          ref={ref}
          type="text"
          inputMode="decimal"
          value={draft ?? formatAmount(value)}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder="0,00"
          {...props}
          className={cn('pl-9', className)}
        />
      </div>
    );
  }
);

CurrencyInput.displayName = 'CurrencyInput';

export { CurrencyInput };
