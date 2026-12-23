'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToggleTenantStatus } from '@/hooks/use-backoffice';
import { useBackofficePlans } from '@/hooks/use-backoffice-plans';

interface Tenant {
  id: string;
  name: string;
  isActive: boolean;
}

interface ToggleTenantStatusDialogProps {
  tenant: Tenant;
  action: 'activate' | 'deactivate';
  open: boolean;
  onClose: () => void;
}

export function ToggleTenantStatusDialog({
  tenant,
  action,
  open,
  onClose,
}: ToggleTenantStatusDialogProps) {
  const mutation = useToggleTenantStatus();
  const activating = action === 'activate';
  const { data: plans = [] } = useBackofficePlans();
  const activePlans = plans.filter((p) => p.isActive);
  const [planChoice, setPlanChoice] = useState<string>('');
  const [trialDays, setTrialDays] = useState('14');
  // Default to the lowest sortOrder active plan until the operator picks one.
  const planId = planChoice || activePlans[0]?.id || '';
  const days = Number(trialDays);
  const daysValid = Number.isInteger(days) && days >= 1 && days <= 90;
  const canConfirm = !activating || activePlans.length === 0 || (!!planId && daysValid);

  const handleConfirm = () => {
    mutation.mutate(
      { id: tenant.id, isActive: activating, ...(activating && planId ? { planId, trialDays: days } : {}) },
      { onSuccess: onClose }
    );
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {action === 'activate' ? 'Ativar' : 'Desativar'} Empresa
          </DialogTitle>
          <DialogDescription>
            Tem certeza que deseja{' '}
            {action === 'activate' ? 'ativar' : 'desativar'} a empresa{' '}
            <span className="font-semibold">{tenant.name}</span>?
            {action === 'deactivate' && (
              <span className="block mt-2 text-destructive">
                Os usuários desta empresa não poderão acessar o sistema enquanto estiver inativa.
              </span>
            )}
          </DialogDescription>
        </DialogHeader>
        {activating && activePlans.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="activate-plan">Plano</Label>
              <Select value={planId} onValueChange={setPlanChoice}>
                <SelectTrigger id="activate-plan"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {activePlans.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="activate-days">Dias de teste (1–90)</Label>
              <Input id="activate-days" type="number" min={1} max={90} value={trialDays} onChange={(e) => setTrialDays(e.target.value)} aria-invalid={!daysValid} />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button
            variant={action === 'deactivate' ? 'destructive' : 'default'}
            onClick={handleConfirm}
            disabled={mutation.isPending || !canConfirm}
          >
            {mutation.isPending ? (
              <>
                <LoadingSpinner size="sm" className="mr-2" />
                Processando...
              </>
            ) : action === 'activate' ? (
              'Ativar'
            ) : (
              'Desativar'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
