'use client';

import { useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/currency';
import { formatQuantity, lineSubtotal, parseQuantity, unitPriceSuffix } from '@/lib/stock';
import type { ProductUnit } from '@/types';
import type { ScaleReader } from '@/lib/scale/reader';
import { useScaleRead, type ScaleReadPhase } from '@/hooks/use-scale-read';

/** Props of the field that produces the quantity text. Etapa 2 swaps this for a scale-reading field. */
export interface QuantitySourceProps {
  text: string;
  onTextChange: (text: string) => void;
  unit: ProductUnit;
  invalid: boolean;
  describedBy?: string;
}

export function ManualQuantityField({ text, onTextChange, invalid, describedBy }: QuantitySourceProps) {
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
  onConfirm: (quantity: number, source: 'scale' | 'manual') => void;
  /** 'scale' reads the weight from the checkout scale (read-only); 'manual' is the typed flow. */
  initialMode?: 'scale' | 'manual';
  reader?: ScaleReader | null;
  /** Seam for the quantity source; defaults to typing it by hand. */
  quantitySource?: (props: QuantitySourceProps) => ReactNode;
}

const SCALE_MESSAGE: Partial<Record<ScaleReadPhase['name'], string>> = {
  waiting: 'Coloque o produto na balança',
  remove: 'Retire e coloque o produto',
  unstable: 'Estabilizando…',
  negative: 'Peso negativo: zere a balança',
  overload: 'Acima da capacidade da balança',
  timeout: 'Não foi possível ler um peso estável',
  disconnected: 'Balança desconectada',
};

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
  initialMode = 'manual',
  reader = null,
  quantitySource = (p) => <ManualQuantityField {...p} />,
}: WeightDialogProps) {
  // Mounted only while open (see WeightDialogHost), so the initial text is always fresh.
  const [text, setText] = useState(initialQuantity ? String(initialQuantity).replace('.', ',') : '');

  const [mode, setMode] = useState(initialMode);
  const scaleMode = mode === 'scale';
  const { phase, reread } = useScaleRead(reader, scaleMode);

  const parsed = parseQuantity(text, unit);
  const empty = text.trim() === '';
  // Non-UN products never block on stock (PRD amendment): over-stock is only a warning. UN keeps the block.
  const blocksOnStock = unit === 'UN';
  const overStock = parsed.error === undefined && parsed.value > available + 1e-9;
  const stockMessage = `Disponível: ${formatQuantity(available, unit)}`;
  const error = empty ? undefined : (parsed.error ?? (overStock && blocksOnStock ? stockMessage : undefined));
  const manualWarning = !empty && overStock && !blocksOnStock ? stockMessage : undefined;
  const valid = parsed.error === undefined && !(overStock && blocksOnStock);

  const stableKg = phase.name === 'stable' ? phase.kg : null;
  const scaleOverStock = stableKg !== null && stableKg > available + 1e-9;
  const scaleBlocked = scaleOverStock && blocksOnStock;
  const canRead = ['stable', 'negative', 'overload', 'timeout'].includes(phase.name);
  const canType = phase.name === 'timeout' || phase.name === 'disconnected'; // AC17: explicit fallback only

  const submit = () => {
    if (scaleMode) {
      if (stableKg !== null && !scaleBlocked) onConfirm(stableKg, 'scale');
    } else if (valid) onConfirm(parsed.value, 'manual');
  };

  // F2 and Enter are scoped to this dialog (never global). Enter on a button keeps its own meaning.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!scaleMode) return;
    if (e.key === 'F2') {
      e.preventDefault();
      if (canRead) reread();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[420px]"
        onKeyDown={onKeyDown}
        onOpenAutoFocus={scaleMode ? (e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); } : undefined}
      >
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>
            {formatCurrency(price)}{unitPriceSuffix(unit)}
          </DialogDescription>
        </DialogHeader>

        {scaleMode ? (
          <div className="space-y-4">
            <div className="space-y-2 rounded-lg bg-muted p-4 text-center" role="status" aria-live="polite">
              {stableKg !== null ? (
                <>
                  <p className="text-4xl font-bold tabular-nums" data-testid="scale-weight">{formatQuantity(stableKg, 'KG')}</p>
                  <p className="text-sm text-muted-foreground">
                    × {formatCurrency(price)}{unitPriceSuffix(unit)} = {formatCurrency(lineSubtotal(stableKg, price))}
                  </p>
                  <p className="text-xs text-muted-foreground">Origem: Balança</p>
                  {scaleOverStock && (
                    <p role="alert" className={blocksOnStock ? 'text-sm text-destructive' : 'text-sm text-yellow-600'}>{stockMessage}</p>
                  )}
                </>
              ) : (
                <p className="py-4 text-lg font-medium">{SCALE_MESSAGE[phase.name]}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              {canRead && (
                <Button type="button" variant="outline" className="flex-1" onClick={reread}>
                  Repetir (F2)
                </Button>
              )}
              {canType && (
                <Button type="button" variant="outline" className="flex-1" onClick={() => setMode('manual')}>
                  Digitar peso
                </Button>
              )}
              {stableKg !== null && (
                <Button type="button" className="flex-1" disabled={scaleBlocked} onClick={submit}>
                  Confirmar
                </Button>
              )}
            </div>
          </div>
        ) : (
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
            {manualWarning && (
              <p role="status" className="text-sm text-yellow-600">{manualWarning}</p>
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
        )}
      </DialogContent>
    </Dialog>
  );
}

