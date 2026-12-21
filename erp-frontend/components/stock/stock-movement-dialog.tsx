'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { useStockIn, useStockOut } from '@/hooks/use-stock';
import { Product } from '@/types';
import { Plus, Minus, AlertCircle } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { isLowStock } from '@/lib/stock';

const stockMovementSchema = z.object({
  quantity: z.number().min(1, 'A quantidade deve ser pelo menos 1'),
  origin: z.string().optional(),
  reason: z.string().max(500, 'Observação muito longa').optional(),
});

type StockMovementFormData = z.infer<typeof stockMovementSchema>;

interface StockMovementDialogProps {
  product: Product | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: 'in' | 'out';
}

export function StockMovementDialog({ product, open, onOpenChange, type }: StockMovementDialogProps) {
  const stockInMutation = useStockIn();
  const stockOutMutation = useStockOut();
  const mutation = type === 'in' ? stockInMutation : stockOutMutation;

  const form = useForm<StockMovementFormData>({
    resolver: zodResolver(stockMovementSchema),
    defaultValues: {
      quantity: 1,
      origin: '',
      reason: '',
    },
  });

  const handleSubmit = async (data: StockMovementFormData) => {
    if (!product) return;

    // Validate stock out doesn't exceed current stock
    if (type === 'out' && data.quantity > product.quantity) {
      form.setError('quantity', {
        message: `Não é possível remover mais de ${product.quantity} un.`,
      });
      return;
    }

    const payload = {
      productId: product.id,
      quantity: data.quantity,
      origin: data.origin || 'Ajuste manual',
      reason: data.reason,
    };

    await mutation.mutateAsync(payload);
    handleOpenChange(false);
  };

  // Reset on every close so reopening never shows the previous product's values.
  const handleOpenChange = (next: boolean) => {
    if (!next) form.reset();
    onOpenChange(next);
  };

  if (!product) return null;

  const isStockIn = type === 'in';
  const icon = isStockIn ? <Plus className="h-5 w-5" /> : <Minus className="h-5 w-5" />;
  const title = isStockIn ? 'Entrada de estoque' : 'Saída de estoque';
  const description = isStockIn
    ? 'Adicionar unidades ao estoque deste produto'
    : 'Retirar unidades do estoque deste produto';
  const submitLabel = isStockIn ? 'Registrar entrada' : 'Registrar saída';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            {icon}
            <DialogTitle>{title}</DialogTitle>
          </div>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Product Info */}
          <div className="rounded-lg bg-muted p-4 space-y-2">
            <div className="flex justify-between">
              <span className="text-sm font-medium">Produto:</span>
              <span className="text-sm">{product.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm font-medium">SKU:</span>
              <span className="text-sm font-mono">{product.sku}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm font-medium">Estoque atual:</span>
              <span className="text-sm font-bold">{product.quantity} un.</span>
            </div>
          </div>

          {/* Warning for stock out */}
          {type === 'out' && product.quantity === 0 && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Este produto está sem estoque. Não é possível registrar saída.
              </AlertDescription>
            </Alert>
          )}

          {type === 'out' && isLowStock(product.quantity) && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Atenção: estoque baixo ({product.quantity} un. restantes).
              </AlertDescription>
            </Alert>
          )}

          {/* Form */}
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="quantity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Quantidade</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="1"
                        max={type === 'out' ? product.quantity : undefined}
                        placeholder="Informe a quantidade"
                        {...field}
                        onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                        disabled={mutation.isPending}
                      />
                    </FormControl>
                    <FormDescription>
                      {type === 'out' && `Máximo: ${product.quantity} un.`}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="origin"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Origem (opcional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={type === 'in' ? 'Ex.: Fornecedor, Depósito' : 'Ex.: Avaria, Uso interno'}
                        {...field}
                        disabled={mutation.isPending}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="reason"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Observação (opcional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Detalhes sobre esta movimentação"
                        {...field}
                        disabled={mutation.isPending}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex gap-2 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={() => handleOpenChange(false)}
                  disabled={mutation.isPending}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  className="flex-1"
                  disabled={mutation.isPending || (type === 'out' && product.quantity === 0)}
                >
                  {mutation.isPending ? 'Processando...' : submitLabel}
                </Button>
              </div>
            </form>
          </Form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
