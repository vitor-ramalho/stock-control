'use client';

import { formatCurrency } from '@/lib/currency';
import { useState, useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from '@/components/ui/form';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useCheckout, CheckoutPayload, CheckoutResponse } from '@/hooks/use-pos';
import { useSearchCustomers } from '@/hooks/use-customers';
import { usePOSCartStore, cartSubtotal, cartUnitCount } from '@/store/pos-cart';
import { CurrencyInput } from '@/components/ui/currency-input';
import { CreditCard, Banknote, Smartphone } from 'lucide-react';
import { Separator } from '@/components/ui/separator';

const checkoutSchema = z.object({
  paymentMethod: z.enum(['cash', 'credit_card', 'debit_card', 'pix']),
  customerName: z.string().optional(),
  customerId: z.string().optional(),
  discount: z.number().min(0).optional(),
  tax: z.number().min(0).optional(),
  amountReceived: z.number().optional(),
});

type CheckoutFormData = z.infer<typeof checkoutSchema>;

interface CheckoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (data: CheckoutResponse) => void;
}

export function CheckoutDialog({ open, onOpenChange, onSuccess }: CheckoutDialogProps) {
  const items = usePOSCartStore((state) => state.items);
  const checkoutMutation = useCheckout();
  const [change, setChange] = useState(0);
  const [customerSearch, setCustomerSearch] = useState('');
  const [linkedCustomerName, setLinkedCustomerName] = useState('');
  const [showCustomerResults, setShowCustomerResults] = useState(false);
  const customerResultsRef = useRef<HTMLDivElement>(null);
  const { data: customerResults = [] } = useSearchCustomers(customerSearch);

  const form = useForm<CheckoutFormData>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      paymentMethod: 'cash',
      customerName: '',
      customerId: '',
      discount: 0,
      tax: 0,
      amountReceived: undefined,
    },
  });

  const paymentMethod = form.watch('paymentMethod');
  const amountReceived = form.watch('amountReceived');
  const discount = form.watch('discount') || 0;
  const tax = form.watch('tax') || 0;
  const subtotal = cartSubtotal(items);
  const total = Math.max(0, subtotal - discount + tax);

  const customerResultsOpen = showCustomerResults && customerSearch.trim().length >= 2;

  // The customer field is at the bottom of the scroll area: bring the results into view.
  useEffect(() => {
    if (customerResultsOpen) customerResultsRef.current?.scrollIntoView({ block: 'nearest' });
  }, [customerResultsOpen, customerResults.length]);

  // Calculate change for cash payments
  useEffect(() => {
    if (paymentMethod === 'cash' && amountReceived) {
      const calculatedChange = amountReceived - total;
      setChange(calculatedChange > 0 ? calculatedChange : 0);
    } else {
      setChange(0);
    }
  }, [paymentMethod, amountReceived, total]);

  const handleSubmit = async (data: CheckoutFormData) => {
    // Validate amount received for cash payments
    if (data.paymentMethod === 'cash' && (!data.amountReceived || data.amountReceived < total)) {
      form.setError('amountReceived', {
        message: 'O valor recebido deve ser maior ou igual ao total',
      });
      return;
    }

    const payload: CheckoutPayload = {
      items: items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: item.price,
        scaleLabel: item.scaleLabel,
      })),
      paymentMethod: data.paymentMethod,
      customerName: data.customerName || undefined,
      customerId: data.customerId || undefined,
      discount: data.discount || 0,
      tax: data.tax || 0,
      total,
      amountReceived: data.paymentMethod === 'cash' ? data.amountReceived : undefined,
    };

    try {
      const result = await checkoutMutation.mutateAsync(payload);
      onSuccess(result);
      form.reset();
      setCustomerSearch('');
      setLinkedCustomerName('');
      setShowCustomerResults(false);
      onOpenChange(false);
    } catch {
      // Error is handled by mutation
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Finalizar venda</DialogTitle>
          <DialogDescription>
            Escolha a forma de pagamento e conclua a venda
          </DialogDescription>
        </DialogHeader>

        {/* Scrolls on short screens; the action buttons below stay visible */}
        <div className="space-y-4 overflow-y-auto min-h-0 flex-1 -mx-6 px-6">
          {/* Order Summary */}
          <div className="rounded-lg bg-muted p-4 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Itens:</span>
              <span className="font-medium">{cartUnitCount(items)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Subtotal:</span>
              <span className="font-medium">{formatCurrency(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Desconto:</span>
                <span className="font-medium text-red-600">- {formatCurrency(discount)}</span>
              </div>
            )}
            {tax > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Acréscimo:</span>
                <span className="font-medium">+ {formatCurrency(tax)}</span>
              </div>
            )}
            <Separator />
            <div className="flex justify-between">
              <span className="font-semibold">Total:</span>
              <span className="font-bold text-xl text-green-600">
                {formatCurrency(total)}
              </span>
            </div>
          </div>

          <Form {...form}>
            <form id="checkout-form" onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
              {/* Payment Method */}
              <FormField
                control={form.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Forma de pagamento</FormLabel>
                    <FormControl>
                      <RadioGroup
                        onValueChange={field.onChange}
                        value={field.value}
                        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
                      >
                        <div>
                          <RadioGroupItem
                            value="cash"
                            id="cash"
                            className="peer sr-only"
                          />
                          <Label
                            htmlFor="cash"
                            className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
                          >
                            <Banknote className="h-6 w-6" />
                            <span className="text-sm font-medium">Dinheiro</span>
                          </Label>
                        </div>

                        <div>
                          <RadioGroupItem
                            value="credit_card"
                            id="credit_card"
                            className="peer sr-only"
                          />
                          <Label
                            htmlFor="credit_card"
                            className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
                          >
                            <CreditCard className="h-6 w-6" />
                            <span className="text-sm font-medium">Crédito</span>
                          </Label>
                        </div>

                        <div>
                          <RadioGroupItem
                            value="debit_card"
                            id="debit_card"
                            className="peer sr-only"
                          />
                          <Label
                            htmlFor="debit_card"
                            className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
                          >
                            <CreditCard className="h-6 w-6" />
                            <span className="text-sm font-medium">Débito</span>
                          </Label>
                        </div>

                        <div>
                          <RadioGroupItem value="pix" id="pix" className="peer sr-only" />
                          <Label
                            htmlFor="pix"
                            className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
                          >
                            <Smartphone className="h-6 w-6" />
                            <span className="text-sm font-medium">PIX</span>
                          </Label>
                        </div>
                      </RadioGroup>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="discount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Desconto</FormLabel>
                      <FormControl>
                        <CurrencyInput value={field.value} onValueChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="tax"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Acréscimo</FormLabel>
                      <FormControl>
                        <CurrencyInput value={field.value} onValueChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Amount Received (Cash only) */}
              {paymentMethod === 'cash' && (
                <FormField
                  control={form.control}
                  name="amountReceived"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Valor recebido</FormLabel>
                      <FormControl>
                        <CurrencyInput value={field.value} onValueChange={field.onChange} />
                      </FormControl>
                      <FormDescription>
                        Valor em dinheiro entregue pelo cliente
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              {/* Change Display */}
              {paymentMethod === 'cash' && amountReceived && amountReceived >= total && (
                <div className="rounded-lg bg-green-50 border border-green-200 p-4">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-medium text-green-900">
                      Troco:
                    </span>
                    <span className="text-2xl font-bold text-green-600">
                      {formatCurrency(change)}
                    </span>
                  </div>
                </div>
              )}

              {/* Customer Name */}
              <FormField
                control={form.control}
                name="customerName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome do cliente (opcional)</FormLabel>
                    <FormControl>
                      <Input placeholder="Consumidor final" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Customer Selection */}
              <FormField
                control={form.control}
                name="customerId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Vincular cliente cadastrado (opcional)</FormLabel>
                    <FormControl>
                      <div className="space-y-2">
                        <Input
                          placeholder="Buscar por nome, e-mail, telefone ou documento"
                          value={customerSearch}
                          onChange={(e) => {
                            setCustomerSearch(e.target.value);
                            setShowCustomerResults(true);
                          }}
                        />

                        {customerResultsOpen && (
                          <div
                            ref={customerResultsRef}
                            className="max-h-36 overflow-y-auto rounded-md border p-2 space-y-1"
                          >
                            {customerResults.length === 0 ? (
                              <p className="text-sm text-muted-foreground px-2 py-1">
                                Nenhum cliente ativo encontrado
                              </p>
                            ) : (
                              customerResults.map((customer) => (
                                <button
                                  key={customer.id}
                                  type="button"
                                  className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
                                  onClick={() => {
                                    field.onChange(customer.id);
                                    form.setValue('customerName', customer.name);
                                    setLinkedCustomerName(customer.name);
                                    setCustomerSearch(customer.name);
                                    setShowCustomerResults(false);
                                  }}
                                >
                                  <div className="font-medium">{customer.name}</div>
                                  <div className="text-xs text-muted-foreground">
                                    {customer.email || customer.phone || customer.document || 'Sem dados adicionais'}
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        )}

                        {field.value && (
                          <p className="text-xs text-muted-foreground">
                            Cliente vinculado: {linkedCustomerName}
                          </p>
                        )}
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </form>
          </Form>
        </div>
        {/* Action Buttons (outside the scroll area) */}
        <div className="flex gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={() => onOpenChange(false)}
            disabled={checkoutMutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form="checkout-form"
            className="flex-1"
            disabled={checkoutMutation.isPending}
          >
            {checkoutMutation.isPending ? 'Processando...' : 'Concluir venda'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
