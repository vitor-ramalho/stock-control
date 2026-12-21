'use client';

import { CashSummary } from '@/types';
import { formatCurrency } from '@/lib/currency';
import { paymentMethodLabel } from '@/lib/labels';
import { cn } from '@/lib/utils';

const METHOD_ORDER = ['cash', 'pix', 'credit_card', 'debit_card'];

/** Sales by payment method, cash first, then the known methods, then anything else. */
export function salesByMethodEntries(summary: CashSummary): [string, number][] {
  const rank = (m: string) => (METHOD_ORDER.includes(m) ? METHOD_ORDER.indexOf(m) : METHOD_ORDER.length);
  return Object.entries(summary.salesByMethod).sort(([a], [b]) => rank(a) - rank(b));
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn('flex justify-between text-sm', muted && 'text-muted-foreground')}>
      <span className={cn(strong && 'font-semibold')}>{label}</span>
      <span className={cn('font-medium', strong && 'font-bold')}>{value}</span>
    </div>
  );
}

/** Drawer cash (counted at close) apart from PIX/card, which never enter the drawer. */
export function CashSummaryBreakdown({ summary }: { summary: CashSummary }) {
  const nonCash = salesByMethodEntries(summary).filter(([method]) => method !== 'cash');

  return (
    <div className="space-y-2">
      <Row label="Abertura" value={formatCurrency(summary.initialBalance)} />
      <Row label="Vendas em dinheiro" value={formatCurrency(summary.salesByMethod.cash ?? 0)} />
      {summary.cashIn > 0 && <Row label="Entradas em dinheiro" value={`+ ${formatCurrency(summary.cashIn)}`} />}
      {summary.cashOut > 0 && <Row label="Saídas em dinheiro" value={`- ${formatCurrency(summary.cashOut)}`} />}
      <div className="border-t pt-2">
        <Row label="Dinheiro esperado na gaveta" value={formatCurrency(summary.expectedCash)} strong />
      </div>
      {nonCash.length > 0 && (
        <div className="space-y-1 border-t pt-2">
          <p className="text-xs text-muted-foreground">Fora da gaveta</p>
          {nonCash.map(([method, value]) => (
            <Row key={method} label={paymentMethodLabel(method)} value={formatCurrency(value)} muted />
          ))}
        </div>
      )}
      <div className="border-t pt-2">
        <Row
          label={`Total de vendas (${summary.salesCount} ${summary.salesCount === 1 ? 'venda' : 'vendas'})`}
          value={formatCurrency(summary.salesTotal)}
        />
      </div>
    </div>
  );
}
