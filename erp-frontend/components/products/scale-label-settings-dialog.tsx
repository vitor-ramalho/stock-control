'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState } from '@/components/ui/states';
import { PageLoading } from '@/components/ui/loading-spinner';
import { useScaleLabelConfig, useUpdateScaleLabelConfig } from '@/hooks/use-pos';
import { useScaleLabelLookup } from '@/hooks/use-products';
import { formatCurrency } from '@/lib/currency';
import { formatQuantity } from '@/lib/stock';
import type { ScaleLabelConfig } from '@/types';

const DEFAULT_CONFIG: ScaleLabelConfig = { codeLength: 4, valueType: 'price' };

// 2 | code (N) | filler (6-N, ignored) | value (5) | check digit
const layoutPreview = (n: number) => `2 ${'C'.repeat(n)} ${'0'.repeat(6 - n)} VVVVV D`;

function SettingsForm({ saved }: { saved: ScaleLabelConfig | null }) {
  const [enabled, setEnabled] = useState(saved !== null);
  const [config, setConfig] = useState<ScaleLabelConfig>(saved ?? DEFAULT_CONFIG);
  const [testCode, setTestCode] = useState('');
  const update = useUpdateScaleLabelConfig();
  const lookup = useScaleLabelLookup();

  const dirty = enabled !== (saved !== null) || (enabled && saved !== null && (saved.codeLength !== config.codeLength || saved.valueType !== config.valueType));
  const canTest = saved !== null && !dirty && /^\d{13}$/.test(testCode);
  const lookupError = (lookup.error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message
    ?? (lookup.isError ? 'Não foi possível ler a etiqueta' : undefined);

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        Ler etiquetas de balança
      </label>

      {enabled && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Dígitos do código</Label>
              <Select
                value={String(config.codeLength)}
                onValueChange={(v) => setConfig({ ...config, codeLength: Number(v) as ScaleLabelConfig['codeLength'] })}
              >
                <SelectTrigger aria-label="Dígitos do código"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[4, 5, 6].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Valor na etiqueta</Label>
              <Select
                value={config.valueType}
                onValueChange={(v) => setConfig({ ...config, valueType: v as ScaleLabelConfig['valueType'] })}
              >
                <SelectTrigger aria-label="Valor na etiqueta"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="price">Preço total</SelectItem>
                  <SelectItem value="weight">Peso</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label>Layout da etiqueta</Label>
            <p className="rounded-md bg-muted px-3 py-2 font-mono text-sm" aria-label="Layout da etiqueta">
              {layoutPreview(config.codeLength)}
            </p>
          </div>
        </>
      )}

      <Button
        className="w-full"
        disabled={update.isPending || !dirty}
        onClick={() => update.mutate(enabled ? config : { disabled: true })}
      >
        {update.isPending ? 'Salvando...' : 'Salvar'}
      </Button>

      {saved !== null && (
        <div className="space-y-2 border-t pt-4">
          <Label htmlFor="scale-label-test">Testar código</Label>
          <div className="flex gap-2">
            <Input
              id="scale-label-test"
              inputMode="numeric"
              maxLength={13}
              placeholder="13 dígitos da etiqueta"
              value={testCode}
              onChange={(e) => {
                setTestCode(e.target.value.replace(/\D/g, ''));
                lookup.reset();
              }}
            />
            <Button variant="outline" disabled={!canTest || lookup.isPending} onClick={() => lookup.mutate(testCode)}>
              {lookup.isPending ? 'Lendo...' : 'Testar'}
            </Button>
          </div>
          {dirty && <p className="text-xs text-muted-foreground">Salve as alterações antes de testar.</p>}
          {lookup.data && (
            <p role="status" className="text-sm">
              {lookup.data.product.name}: {formatQuantity(lookup.data.quantity, lookup.data.product.unit)} -{' '}
              {formatCurrency(lookup.data.subtotal)}
            </p>
          )}
          {lookupError && <p role="alert" className="text-sm text-destructive">{lookupError}</p>}
        </div>
      )}
    </div>
  );
}

export function ScaleLabelSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data, isLoading, isError, refetch } = useScaleLabelConfig();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Etiqueta de balança</DialogTitle>
          <DialogDescription>Leitura do código de barras impresso pela balança (EAN-13 iniciado em 2)</DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <PageLoading />
        ) : isError || data === undefined ? (
          <ErrorState message="Falha ao carregar a configuração" retry={() => refetch()} />
        ) : (
          // keyed on the saved value so the form re-syncs after a save
          <SettingsForm key={JSON.stringify(data)} saved={data} />
        )}
      </DialogContent>
    </Dialog>
  );
}
