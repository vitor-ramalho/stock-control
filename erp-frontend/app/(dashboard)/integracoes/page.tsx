'use client';

import { useState } from 'react';
import { Copy, Plug, Plus } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { IntegrationKeysTable } from '@/components/integrations/integration-keys-table';
import { copyText, NewKeyDialog } from '@/components/integrations/new-key-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useIntegrationKeys, useRevokeIntegrationKey, type IntegrationKey } from '@/hooks/use-integration-keys';
import { usePermissions } from '@/hooks/use-permissions';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';

function IntegracoesPage() {
  const { canManageUsers: isAdmin } = usePermissions();
  const [newOpen, setNewOpen] = useState(false);
  const [toRevoke, setToRevoke] = useState<IntegrationKey | null>(null);
  const { data, isLoading, isError, refetch } = useIntegrationKeys(isAdmin);
  const revoke = useRevokeIntegrationKey();

  const newButton = (
    <Button onClick={() => setNewOpen(true)}>
      <Plus className="mr-2 h-4 w-4" />
      Nova chave
    </Button>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Integrações</h1>
          <p className="text-muted-foreground">Conecte o Agendador ao softV Caixa</p>
        </div>
        {isAdmin && newButton}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Como conectar o Agendador</CardTitle>
          <CardDescription>
            No Agendador, abra <strong>Integração softV Caixa</strong>, cole o endereço do Caixa abaixo e a chave
            gerada nesta página. Atendimentos realizados passam a gerar ordens de serviço aqui automaticamente.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-2">
          <code className="flex-1 truncate rounded border bg-muted px-3 py-2 text-sm" aria-label="Endereço do Caixa">
            {API_URL}
          </code>
          <Button type="button" variant="outline" onClick={() => copyText(API_URL)}>
            <Copy className="mr-2 h-4 w-4" />
            Copiar
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Chaves de integração</CardTitle>
        </CardHeader>
        <CardContent>
          {!isAdmin ? (
            <Alert>
              <AlertDescription>Peça a um administrador para gerenciar as chaves de integração.</AlertDescription>
            </Alert>
          ) : isLoading ? (
            <PageLoading />
          ) : isError || !data ? (
            <ErrorState title="Erro" message="Falha ao carregar chaves" retry={() => refetch()} />
          ) : data.length === 0 ? (
            <EmptyState
              icon={<Plug className="h-12 w-12 text-muted-foreground mb-4" />}
              title="Nenhuma chave criada"
              description="Crie uma chave para conectar o Agendador."
              action={newButton}
            />
          ) : (
            <IntegrationKeysTable keys={data} onRevoke={setToRevoke} />
          )}
        </CardContent>
      </Card>

      <NewKeyDialog open={newOpen} onOpenChange={setNewOpen} />
      <ConfirmDialog
        open={!!toRevoke}
        onOpenChange={(o) => !o && setToRevoke(null)}
        onConfirm={() => toRevoke && revoke.mutate(toRevoke.id)}
        title="Revogar chave"
        description={`A chave "${toRevoke?.name ?? ''}" deixará de funcionar imediatamente. O Agendador que a usa será desconectado.`}
        confirmText="Revogar"
        variant="destructive"
      />
    </div>
  );
}

export default withAuth(withModule(IntegracoesPage, ['integracao_agendador', 'fidelidade']));
