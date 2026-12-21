'use client';

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { useCloseCashRegister } from '@/hooks/use-cash-register';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle } from 'lucide-react';
import { formatCurrency } from '@/lib/currency';
import { CashSummary, ClosedCashRegister } from '@/types';
import { CashSummaryBreakdown } from './cash-summary-breakdown';

const closeCashRegisterSchema = z.object({
  finalBalance: z.number().min(0, 'O valor contado não pode ser negativo'),
});

type CloseCashRegisterFormData = z.infer<typeof closeCashRegisterSchema>;

interface CloseCashRegisterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summary: CashSummary;
  onClosed: (closed: ClosedCashRegister) => void;
}

export function CloseCashRegisterDialog({ open, onOpenChange, summary, onClosed }: CloseCashRegisterDialogProps) {
  const closeMutation = useCloseCashRegister();
  const expectedCash = summary.expectedCash;

  const form = useForm<CloseCashRegisterFormData>({
    resolver: zodResolver(closeCashRegisterSchema),
    defaultValues: { finalBalance: expectedCash },
  });

  // Each close starts from the latest expected cash (sales may have happened since mount).
  useEffect(() => {
    if (open) form.reset({ finalBalance: expectedCash });
  }, [open, expectedCash, form]);

  const finalBalance = form.watch('finalBalance');
  const difference = finalBalance - expectedCash;
  const hasDifference = Math.abs(difference) > 0.009;

  const handleSubmit = async (data: CloseCashRegisterFormData) => {
    const closed = await closeMutation.mutateAsync(data);
    onOpenChange(false);
    onClosed(closed);
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>Fechar Caixa</AlertDialogTitle>
          <AlertDialogDescription>
            Conte o dinheiro físico da gaveta e informe o valor. PIX e cartão não entram na contagem.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg bg-muted p-4">
            <CashSummaryBreakdown summary={summary} />
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="finalBalance"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Dinheiro contado</FormLabel>
                    <FormControl>
                      <CurrencyInput
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={closeMutation.isPending}
                      />
                    </FormControl>
                    <FormDescription>Valor em dinheiro contado na gaveta</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {hasDifference && (
                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>
                    {difference > 0 ? 'Sobra' : 'Falta'} de {formatCurrency(Math.abs(difference))} em relação ao
                    dinheiro esperado. Confira a contagem.
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={() => onOpenChange(false)}
                  disabled={closeMutation.isPending}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="destructive" className="flex-1" disabled={closeMutation.isPending}>
                  {closeMutation.isPending ? 'Fechando...' : 'Fechar Caixa'}
                </Button>
              </div>
            </form>
          </Form>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
