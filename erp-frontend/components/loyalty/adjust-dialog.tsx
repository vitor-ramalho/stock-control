'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCardAction } from '@/hooks/use-loyalty';
import { newIdempotencyKey } from '@/lib/idempotency';

function AdjustForm({ cardId, onDone }: { cardId: string; onDone: () => void }) {
  const action = useCardAction(cardId);
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  // One key per opened form: a retry of the same adjustment counts once.
  const [requestId] = useState(newIdempotencyKey);
  const value = Number(points);
  const valid = Number.isInteger(value) && value !== 0 && Math.abs(value) <= 10_000 && reason.trim().length >= 3;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        action.mutate(
          { type: 'adjust', requestId, points: value, reason: reason.trim() },
          {
            onSuccess: () => {
              toast.success('Saldo ajustado');
              onDone();
            },
          },
        );
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="adjust-points">Pontos (use - para descontar)</Label>
        <Input id="adjust-points" type="number" step={1} className="h-11" value={points} onChange={(e) => setPoints(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="adjust-reason">Motivo (mínimo 3 caracteres)</Label>
        <Input id="adjust-reason" maxLength={200} className="h-11" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <DialogFooter>
        <Button type="submit" className="h-11" disabled={!valid || action.isPending}>Ajustar</Button>
      </DialogFooter>
    </form>
  );
}

export function AdjustDialog({ cardId, open, onOpenChange }: { cardId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ajustar pontos</DialogTitle>
          <DialogDescription>O motivo fica registrado no histórico.</DialogDescription>
        </DialogHeader>
        <AdjustForm cardId={cardId} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
