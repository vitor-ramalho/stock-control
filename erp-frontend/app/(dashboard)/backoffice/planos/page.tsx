'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { PlanDrawer } from '@/components/backoffice/plan-drawer';
import { PlansTable } from '@/components/backoffice/plans-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useBackofficePlans, useSetPlanActive } from '@/hooks/use-backoffice-plans';
import type { Plan } from '@/hooks/use-plan';

function PlanosPage() {
  const { data, isLoading, isError, refetch } = useBackofficePlans();
  const setActive = useSetPlanActive();
  // 'new' = create drawer; a Plan = edit drawer.
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [deactivating, setDeactivating] = useState<Plan | null>(null);

  const onToggle = (p: Plan) => (p.isActive ? setDeactivating(p) : setActive.mutate({ id: p.id, isActive: true }));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Planos</h1>
          <p className="text-muted-foreground">Pacotes de módulos, limites e preços oferecidos às empresas</p>
        </div>
        <Button onClick={() => setEditing('new')}>
          <Plus className="mr-2 h-4 w-4" />
          Novo plano
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Todos os planos</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <PageLoading />
          ) : isError || !data ? (
            <ErrorState message="Falha ao carregar planos" retry={() => refetch()} />
          ) : data.length === 0 ? (
            <EmptyState title="Nenhum plano cadastrado" description="Crie o primeiro plano para oferecer às empresas." />
          ) : (
            <PlansTable plans={data} onEdit={setEditing} onToggleActive={onToggle} />
          )}
        </CardContent>
      </Card>

      {editing && (
        <PlanDrawer
          key={editing === 'new' ? 'new' : editing.id}
          plan={editing === 'new' ? undefined : editing}
          open
          onClose={() => setEditing(null)}
        />
      )}

      <ConfirmDialog
        open={!!deactivating}
        onOpenChange={(o) => !o && setDeactivating(null)}
        onConfirm={() => deactivating && setActive.mutate({ id: deactivating.id, isActive: false })}
        title={`Desativar ${deactivating?.name ?? 'plano'}?`}
        description={`As ${deactivating?.tenantsCount ?? 0} empresas neste plano continuam funcionando sem mudança. O plano some do seletor de atribuição e das sugestões de upgrade.`}
        confirmText="Desativar"
        variant="destructive"
      />
    </div>
  );
}

export default withAuth(PlanosPage, ['superadmin']);
