'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Loader2, Plus, Repeat } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { ContractStatusBadge } from '@/components/recorrencia/contract-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { contractMonthly, useContracts, useRunDue } from '@/hooks/use-recurrence';
import { formatCurrency } from '@/lib/currency';
import { CONTRACT_STATUSES, contractStatusLabel, type ContractStatus } from '@/lib/labels';

const ALL = 'all';
const PAGE_SIZE = 20;

function RecorrenciaPage() {
  const router = useRouter();
  const { canManageServiceOrders } = usePermissions();
  const { hasRole } = useAuth();
  const runDue = useRunDue();
  const [status, setStatus] = useState<string>(ALL);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, isError, refetch } = useContracts({
    status: status === ALL ? undefined : (status as ContractStatus),
    search: search || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  const filtered = status !== ALL || search !== '';
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const newButton = canManageServiceOrders && (
    <Button asChild>
      <Link href="/recorrencia/nova">
        <Plus className="mr-2 h-4 w-4" />
        Novo contrato
      </Link>
    </Button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Recorrência</h1>
          <p className="text-muted-foreground">Contratos de cobrança mensal</p>
        </div>
        <div className="flex gap-2">
          {hasRole(['admin']) && (
            <Button variant="outline" disabled={runDue.isPending} onClick={() => runDue.mutate()}>
              {runDue.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Gerar cobranças agora
            </Button>
          )}
          {newButton}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Contratos</CardTitle>
          <CardDescription>Filtre por status ou busque por cliente e descrição.</CardDescription>
          <div className="flex flex-wrap gap-3 pt-2">
            <Input
              className="w-full sm:w-72"
              placeholder="Buscar por cliente ou descrição"
              aria-label="Buscar contratos"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
              <SelectTrigger className="w-44" aria-label="Filtrar por status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todos os status</SelectItem>
                {CONTRACT_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>{contractStatusLabel(s)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <PageLoading />
          ) : isError ? (
            <ErrorState title="Erro" message="Falha ao carregar contratos" retry={() => refetch()} />
          ) : !data || data.items.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={<Repeat className="h-12 w-12 text-muted-foreground mb-4" />}
                title="Nenhum contrato encontrado"
                description="Nenhum contrato corresponde aos filtros."
                action={
                  <Button variant="outline" onClick={() => { setStatus(ALL); setSearchInput(''); }}>
                    Limpar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={<Repeat className="h-12 w-12 text-muted-foreground mb-4" />}
                title="Nenhum contrato recorrente"
                description="Crie o primeiro contrato para gerar cobranças automaticamente."
                action={newButton || undefined}
              />
            )
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Descrição</TableHead>
                    <TableHead className="text-right">Valor mensal</TableHead>
                    <TableHead>Dia de cobrança</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((c) => (
                    <TableRow
                      key={c.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/recorrencia/detalhe?id=${c.id}`)}
                    >
                      <TableCell className="font-medium">
                        <Link href={`/recorrencia/detalhe?id=${c.id}`} onClick={(e) => e.stopPropagation()}>
                          {c.customer?.name ?? '-'}
                        </Link>
                      </TableCell>
                      <TableCell>{c.description}</TableCell>
                      <TableCell className="text-right">{formatCurrency(contractMonthly(c.items))}</TableCell>
                      <TableCell>Dia {c.billingDay}</TableCell>
                      <TableCell><ContractStatusBadge status={c.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="flex items-center justify-between pt-4">
                <p className="text-sm text-muted-foreground">
                  Página {data.page} de {totalPages} · {data.total} contratos
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    <ChevronLeft className="h-4 w-4" /> Anterior
                  </Button>
                  <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                    Próxima <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default withAuth(withModule(RecorrenciaPage, 'recorrencia'));
