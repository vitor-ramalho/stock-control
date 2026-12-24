'use client';

import { useWatch, type UseFormReturn } from 'react-hook-form';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { UNIT_OPTIONS, unitSuffix } from '@/lib/stock';
import { useScaleLabelConfig } from '@/hooks/use-pos';
import type { ProductUnit, ScaleLabelConfig } from '@/types';

/** Max PLU that fits the label's code field; null while label reading is off. */
export const maxPlu = (config: ScaleLabelConfig | null | undefined) => (config ? 10 ** config.codeLength - 1 : null);

export interface ProductFormValues {
  name: string;
  sku: string;
  barcode?: string;
  description?: string;
  price: number;
  cost: number;
  quantity: string; // text so "12,5" can be typed; parsed with parseQuantity on submit
  unit: ProductUnit;
  scaleCode?: string;
  categoryId?: string;
}

/** Unit / price / cost / stock / PLU fields shared by the create and edit dialogs. */
export function ProductFormFields({ form }: { form: UseFormReturn<ProductFormValues> }) {
  const unit = useWatch({ control: form.control, name: 'unit' });
  const weighed = unit !== 'UN';
  const suffix = unitSuffix(unit);
  const { data: labelConfig } = useScaleLabelConfig();
  const max = maxPlu(labelConfig);
  const plu = useWatch({ control: form.control, name: 'scaleCode' });
  const pluTooLong = max !== null && Number(plu) > max;

  return (
    <>
      <FormField
        control={form.control}
        name="unit"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Unidade</FormLabel>
            <Select
              value={field.value}
              onValueChange={(v) => {
                field.onChange(v);
                if (v === 'UN') form.setValue('scaleCode', ''); // PLU only exists for KG/L/M
              }}
            >
              <FormControl>
                <SelectTrigger><SelectValue /></SelectTrigger>
              </FormControl>
              <SelectContent>
                {UNIT_OPTIONS.map((u) => (
                  <SelectItem key={u} value={u}>{u}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="price"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{weighed ? `Preço por ${suffix}` : 'Preço'}</FormLabel>
            <FormControl>
              <CurrencyInput value={field.value} onValueChange={field.onChange} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="cost"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Custo</FormLabel>
            <FormControl>
              <CurrencyInput value={field.value} onValueChange={field.onChange} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="quantity"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{weighed ? `Estoque (${suffix})` : 'Quantidade'}</FormLabel>
            <FormControl>
              {/* select on focus: typing replaces the default "0" instead of appending to it */}
              <Input type="text" inputMode={weighed ? 'decimal' : 'numeric'} onFocus={(e) => e.currentTarget.select()} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      {weighed && (
        <FormField
          control={form.control}
          name="scaleCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Código de balança (PLU) (Opcional)</FormLabel>
              <FormControl>
                <Input inputMode="numeric" maxLength={6} aria-invalid={pluTooLong} {...field} value={field.value ?? ''} />
              </FormControl>
              {max !== null && (
                <p role={pluTooLong ? 'alert' : undefined} className={pluTooLong ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                  {pluTooLong ? `Código acima do limite da etiqueta (máx. ${max})` : `Etiqueta configurada: até ${max}`}
                </p>
              )}
              <FormMessage />
            </FormItem>
          )}
        />
      )}
    </>
  );
}
