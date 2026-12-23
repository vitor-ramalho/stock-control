'use client';

import { formatCurrency } from '@/lib/currency';
import { formatDateTime, paymentMethodLabel } from '@/lib/labels';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { formatQuantity } from '@/lib/stock';
import type { ProductUnit } from '@/types';
import { CheckCircle, Printer } from 'lucide-react';

interface ReceiptData {
  saleId: string;
  receiptNumber: string;
  subtotal?: number;
  discount?: number;
  tax?: number;
  total: number;
  change?: number;
  createdAt: string;
  items: Array<{
    name: string;
    quantity: number;
    unit?: ProductUnit;
    price: number;
    subtotal: number;
  }>;
  paymentMethod: string;
  customerName?: string;
}

interface ReceiptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ReceiptData | null;
  onNewSale: () => void;
}

export function ReceiptDialog({ open, onOpenChange, data, onNewSale }: ReceiptDialogProps) {
  if (!data) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleNewSale = () => {
    onOpenChange(false);
    onNewSale();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center">
              <CheckCircle className="h-6 w-6 text-green-600" />
            </div>
            <DialogTitle className="text-2xl">Venda concluída!</DialogTitle>
            <DialogDescription>Recibo #{data.receiptNumber}</DialogDescription>
          </div>
        </DialogHeader>

        {/* Receipt Content */}
        <div className="space-y-4">
          {/* Transaction Details */}
          <div className="rounded-lg bg-muted p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Data:</span>
              <span className="font-medium">
                {formatDateTime(data.createdAt)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Pagamento:</span>
              <span className="font-medium">{paymentMethodLabel(data.paymentMethod)}</span>
            </div>
            {data.customerName && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Cliente:</span>
                <span className="font-medium">{data.customerName}</span>
              </div>
            )}
          </div>

          {/* Items */}
          <div className="space-y-2">
            <h4 className="font-semibold text-sm">Itens</h4>
            <div className="space-y-2">
              {data.items.map((item, index) => (
                <div key={index} className="flex justify-between text-sm">
                  <div className="flex-1">
                    <span className="font-medium">{item.name}</span>
                    <span className="text-muted-foreground ml-2">
                      × {formatQuantity(item.quantity, item.unit)}
                    </span>
                  </div>
                  <span className="font-medium">{formatCurrency(item.subtotal)}</span>
                </div>
              ))}
            </div>
          </div>

          <Separator />

          {/* Totals */}
          <div className="space-y-2">
            {data.subtotal !== undefined && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-medium">{formatCurrency(data.subtotal)}</span>
              </div>
            )}

            {data.discount !== undefined && data.discount > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Desconto</span>
                <span className="font-medium text-red-600">- {formatCurrency(data.discount)}</span>
              </div>
            )}

            {data.tax !== undefined && data.tax > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Acréscimo</span>
                <span className="font-medium">+ {formatCurrency(data.tax)}</span>
              </div>
            )}

            <div className="flex justify-between">
              <span className="font-semibold text-lg">Total</span>
              <span className="font-bold text-2xl text-green-600">
                {formatCurrency(data.total)}
              </span>
            </div>

            {data.change !== undefined && data.change > 0 && (
              <div className="flex justify-between text-sm bg-green-50 rounded-lg p-3">
                <span className="font-medium text-green-900">Troco:</span>
                <span className="font-bold text-green-600">
                  {formatCurrency(data.change)}
                </span>
              </div>
            )}
          </div>

          <Separator />

          {/* Actions */}
          <div className="flex gap-2 pt-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={handlePrint}
            >
              <Printer className="h-4 w-4 mr-2" />
              Imprimir recibo
            </Button>
            <Button
              className="flex-1"
              onClick={handleNewSale}
            >
              Nova venda
            </Button>
          </div>

          <p className="text-center text-xs text-muted-foreground pt-2">
            Obrigado pela preferência!
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
