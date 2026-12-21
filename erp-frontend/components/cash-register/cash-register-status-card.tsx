'use client';

import { CurrentCashRegister } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DollarSign, Clock, TrendingUp, Calendar, Receipt } from 'lucide-react';
import { formatCurrency } from '@/lib/currency';
import { formatDateTime, paymentMethodLabel } from '@/lib/labels';
import { salesByMethodEntries } from './cash-summary-breakdown';

interface CashRegisterStatusCardProps {
  cashRegister: CurrentCashRegister;
}

export function CashRegisterStatusCard({ cashRegister }: CashRegisterStatusCardProps) {
  const { summary } = cashRegister;
  const byMethod = salesByMethodEntries(summary);

  return (
    <Card className="border-2 border-green-200 bg-green-50">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5" />
            Status do Caixa
          </CardTitle>
          <Badge variant="default" className="bg-green-600">
            ABERTO
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Calendar className="h-4 w-4" />
              Saldo Inicial
            </div>
            <div className="text-2xl font-bold">{formatCurrency(summary.initialBalance)}</div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <TrendingUp className="h-4 w-4" />
              Dinheiro em Caixa
            </div>
            <div className="text-2xl font-bold text-green-600">{formatCurrency(summary.expectedCash)}</div>
            <div className="text-xs text-muted-foreground">Só dinheiro físico (sem PIX/cartão)</div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Receipt className="h-4 w-4" />
              Vendas
            </div>
            <div className="text-2xl font-bold">{formatCurrency(summary.salesTotal)}</div>
            <div className="text-xs text-muted-foreground">
              {summary.salesCount} {summary.salesCount === 1 ? 'venda' : 'vendas'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Clock className="h-4 w-4" />
              Aberto Em
            </div>
            <div className="text-lg font-semibold">{formatDateTime(cashRegister.openedAt)}</div>
          </div>
        </div>

        {byMethod.length > 0 && (
          <div className="flex flex-wrap gap-2 border-t pt-3">
            {byMethod.map(([method, value]) => (
              <Badge key={method} variant="outline" className="bg-white">
                {paymentMethodLabel(method)}: {formatCurrency(value)}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
