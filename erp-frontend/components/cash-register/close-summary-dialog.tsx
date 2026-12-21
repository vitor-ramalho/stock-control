'use client';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ClosedCashRegister } from '@/types';
import { formatCurrency } from '@/lib/currency';
import { formatDateTime } from '@/lib/labels';
import { CashSummaryBreakdown } from './cash-summary-breakdown';

interface CloseSummaryDialogProps {
  closed: ClosedCashRegister | null;
  onClose: () => void;
}

/** Shown once, right after the register is closed. */
export function CloseSummaryDialog({ closed, onClose }: CloseSummaryDialogProps) {
  const difference = closed?.difference ?? 0;
  const diffClass = difference > 0 ? 'text-green-600' : difference < 0 ? 'text-red-600' : '';

  return (
    <Dialog open={!!closed} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[460px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Resumo do fechamento</DialogTitle>
          <DialogDescription>
            {closed?.closedAt ? `Caixa fechado em ${formatDateTime(closed.closedAt)}` : 'Caixa fechado'}
          </DialogDescription>
        </DialogHeader>

        {closed && (
          <div className="space-y-4">
            <div className="rounded-lg bg-muted p-4">
              <CashSummaryBreakdown summary={closed.summary} />
            </div>
            <div className="space-y-2 rounded-lg border p-4">
              <div className="flex justify-between text-sm">
                <span>Dinheiro contado</span>
                <span className="font-medium">{formatCurrency(Number(closed.finalBalance))}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="font-semibold">Diferença</span>
                <span className={`font-bold ${diffClass}`}>
                  {difference > 0 ? '+ ' : difference < 0 ? '- ' : ''}
                  {formatCurrency(Math.abs(difference))}
                </span>
              </div>
            </div>
            <Button className="w-full" onClick={onClose}>
              Concluir
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
