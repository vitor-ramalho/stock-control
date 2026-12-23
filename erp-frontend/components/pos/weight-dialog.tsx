'use client';

import { useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/currency';
import { formatQuantity, lineSubtotal, parseQuantity, unitPriceSuffix } from '@/lib/stock';
import type { ProductUnit } from '@/types';

/** Props of the field that produces the quantity text. Etapa 2 swaps this for a scale-reading field. */
export interface QuantitySourceProps {
  text: string;
  onTextChange: (text: string) => void;
  unit: ProductUnit;
  invalid: boolean;
  describedBy?: string;
}

export function ManualQuantityField({ text, onTextChange, unit, invalid, describedBy }: QuantitySourceProps) {
  return (
    <Input
      id="weight-dialog-quantity"
      autoFocus
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onChange={(e) => onTextChange(e.target.value)}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      placeholder="0,000"
      className="h-12 text-lg"
    />
  );
}

interface WeightDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  unit: ProductUnit;
  price: number;
  available: number; // stock not already in other cart lines
  initialQuantity?: number;
  onConfirm: (quantity: number) => void;
  /** Seam for the quantity source; defaults to typing it by hand. */
  quantitySource?: (props: QuantitySourceProps) => ReactNode;
}

const quantityLabel = (unit: ProductUnit) => (unit === 'KG' ? 'Peso (kg)' : `Quantidade (${unit === 'L' ? 'L' : 'm'})`);

export function WeightDialog({
  open,
  onOpenChange,
  name,
  unit,
  price,
  available,
  initialQuantity,
  onConfirm,
  quantitySource = (p) => <ManualQuantityField {...p} />,
}: WeightDialogProps) {
  // Mounted only while open (see WeightDialogHost), so the initial text is always fresh.
  const [text, setText] = useState(initialQuantity ? String(initialQuantity).replace('.', ',') : '');

  const parsed = parseQuantity(text, unit);
  const empty = text.trim() === '';
  const overStock = parsed.error === undefined && parsed.value > available + 1e-9;
  const error = empty ? undefined : (parsed.error ?? (overStock ? `Disponível: ${formatQuantity(available, unit)}` : undefined));
  const valid = parsed.error === undefined && !overStock;

  const submit = () => {
    if (valid) onConfirm(parsed.value);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>
            {formatCurrency(price)}{unitPriceSuffix(unit)}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="weight-dialog-quantity">{quantityLabel(unit)}</Label>
            {quantitySource({
              text,
              onTextChange: setText,
              unit,
              invalid: !!error,
              describedBy: error ? 'weight-dialog-error' : undefined,
            })}
            {error && (
              <p id="weight-dialog-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between rounded-lg bg-muted p-4">
            <span className="text-sm text-muted-foreground">Total</span>
            <span className="text-2xl font-bold text-green-600">
              {formatCurrency(valid ? lineSubtotal(parsed.value, price) : 0)}
            </span>
          </div>

          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" className="flex-1" disabled={!valid}>
              Confirmar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

