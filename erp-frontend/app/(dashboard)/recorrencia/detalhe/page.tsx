'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { ContractForm } from '@/components/recorrencia/contract-form';
import { ContractStatusBadge, RunStatusBadge } from '@/components/recorrencia/contract-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePermissions } from '@/hooks/use-permissions';
import {
  contractMonthly,
  useContract,
  useContractAction,
  useUpdateContract,
} from '@/hooks/use-recurrence';
import { formatCurrency } from '@/lib/currency';
import { formatCompetence, formatDateOnly, paymentMethodLabel } from '@/lib/labels';

function ContractDetail({ id }: { id: string }) {
  const { canManageServiceOrders } = usePermissions();
  const { data: contract, isLoading, isError, refetch } = useContract(id);
  const act = useContractAction(id);
  const update = useUpdateContract(id);
  const [editing, setEditing] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);

  if (isLoading) return <PageLoading />;
  if (isError || !contract) {
    return <ErrorState title="Erro" message="Falha ao carregar o contrato" retry={() => refetch()} />;
  }

  if (editing) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Editar contrato</h1>
        <ContractForm
          initial={contract}
          saving={update.isPending}
          onCancel={() => setEditing(false)}
          onSubmit={(data) => update.mutate(data, { onSuccess: () => setEditing(false) })}
        />
      </div>
    );
  }

  const { status } = contract;
  const busy = act.isPending;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/recorrencia"><ArrowLeft className="mr-2 h-4 w-4" />Voltar</Link>
          </Button>
          <h1 className="text-3xl font-bold">{contract.description}</h1>
          <ContractStatusBadge status={status} />
        </div>
        {canManageServiceOrders && status !== 'encerrado' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}>Editar</Button>
            {status === 'ativo' && <Button disabled={busy} onClick={() => act.mutate('pause')}>Pausar</Button>}
            {status === 'pausado' && <Button disabled={busy} onClick={() => act.mutate('resume')}>Retomar</Button>}
            <Button variant="destructive" disabled={busy} onClick={() => setConfirmEnd(true)}>Encerrar</Button>
          </div>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Cliente</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">{contract.customer?.name ?? '-'}</p>
            {contract.customer?.document && <p>{contract.customer.document}</p>}
            {contract.customer?.email && <p>{contract.customer.email}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Cobrança</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p><span className="text-muted-foreground">Valor mensal:</span> {formatCurrency(contractMonthly(contract.items))}</p>
            <p><span className="text-muted-foreground">Dia de cobrança:</span> {contract.billingDay}</p>
            <p><span className="text-muted-foreground">Início:</span> {formatDateOnly(contract.startDate)}</p>
            <p><span className="text-muted-foreground">Término:</span> {formatDateOnly(contract.endDate)}</p>
            <p>
              <span className="text-muted-foreground">Faturamento automático:</span>{' '}
              {contract.autoBill ? `Sim (${paymentMethodLabel(contract.paymentMethod)})` : 'Não'}
            </p>
            <p><span className="text-muted-foreground">NFS-e automática:</span> {contract.autoNfse ? 'Sim' : 'Não'}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Itens</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Descrição</TableHead>
                <TableHead className="text-right">Qtd</TableHead>
                <TableHead className="text-right">Valor unit.</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contract.items.map((i, idx) => (
                <TableRow key={idx}>
                  <TableCell>{i.description}</TableCell>
                  <TableCell className="text-right">{i.quantity}</TableCell>
                  <TableCell className="text-right">{formatCurrency(i.unitPrice)}</TableCell>
                  <TableCell className="text-right">{formatCurrency(i.quantity * i.unitPrice)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Últimas cobranças</CardTitle></CardHeader>
        <CardContent>
          {contract.runs?.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Competência</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Observação</TableHead>
                  <TableHead>OS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contract.runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{formatCompetence(r.competence)}</TableCell>
                    <TableCell><RunStatusBadge status={r.status} /></TableCell>
                    <TableCell>{r.note ?? '-'}</TableCell>
                    <TableCell>
                      {r.serviceOrderId ? (
                        <Link className="underline" href={`/servicos/detalhe?id=${r.serviceOrderId}`}>Ver OS</Link>
                      ) : '-'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhuma cobrança gerada ainda.</p>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmEnd}
        onOpenChange={setConfirmEnd}
        title="Encerrar contrato?"
        description="Nenhuma nova cobrança será gerada. Esta ação não pode ser desfeita."
        confirmText="Encerrar contrato"
        cancelText="Voltar"
        variant="destructive"
        onConfirm={() => act.mutate('end')}
      />
    </div>
  );
}

function DetailRoute() {
  const id = useSearchParams().get('id');
  const router = useRouter();
  if (!id) return <ErrorState title="Erro" message="Contrato não informado" retry={() => router.push('/recorrencia')} />;
  return <ContractDetail key={id} id={id} />;
}

function DetalhePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DetailRoute />
    </Suspense>
  );
}

export default withAuth(withModule(DetalhePage, 'recorrencia'));
