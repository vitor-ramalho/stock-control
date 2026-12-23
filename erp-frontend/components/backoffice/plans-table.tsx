'use client';

import { Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Plan } from '@/hooks/use-plan';
import { moduleLabel } from '@/lib/labels';
import { backofficePriceLabel } from '@/lib/plan-format';

const limit = (v: number | null) => (v == null ? '∞' : String(v));

export function PlansTable({
  plans,
  onEdit,
  onToggleActive,
}: {
  plans: Plan[];
  onEdit: (p: Plan) => void;
  onToggleActive: (p: Plan) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Plano</TableHead>
          <TableHead>Preços</TableHead>
          <TableHead>Módulos</TableHead>
          <TableHead>Limites (usuários / caixas)</TableHead>
          <TableHead>Empresas</TableHead>
          <TableHead>Ativo</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {plans.map((p) => (
          <TableRow key={p.id} data-testid={`plan-row-${p.slug}`}>
            <TableCell>
              <div className="font-medium">{p.name}</div>
              <div className="font-mono text-xs text-muted-foreground">{p.slug}</div>
            </TableCell>
            <TableCell className="text-sm">
              <div>{backofficePriceLabel(p.monthlyPriceCents)}/mês</div>
              {p.annualPriceCents != null && (
                <div className="text-xs text-muted-foreground">{backofficePriceLabel(p.annualPriceCents)}/ano</div>
              )}
            </TableCell>
            <TableCell>
              <div className="flex max-w-xs flex-wrap gap-1">
                {p.modules.length === 0 && <span className="text-xs text-muted-foreground">nenhum</span>}
                {p.modules.map((m) => (
                  <Badge key={m} variant="secondary">{moduleLabel(m)}</Badge>
                ))}
              </div>
            </TableCell>
            <TableCell>{limit(p.limits.maxUsers)} / {limit(p.limits.maxOpenCashRegisters)}</TableCell>
            <TableCell>{p.tenantsCount}</TableCell>
            <TableCell>
              <button
                type="button"
                role="switch"
                aria-checked={p.isActive}
                aria-label={`${p.isActive ? 'Desativar' : 'Ativar'} ${p.name}`}
                onClick={() => onToggleActive(p)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${p.isActive ? 'bg-primary' : 'bg-gray-300'}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${p.isActive ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </TableCell>
            <TableCell>
              <Button variant="ghost" size="sm" aria-label={`Editar ${p.name}`} onClick={() => onEdit(p)}>
                <Pencil className="h-4 w-4" />
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
