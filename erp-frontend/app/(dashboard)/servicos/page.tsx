'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Plus, Wrench } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { useRestrictedProps } from '@/hooks/use-plan';
import { OrderOriginBadge, OrderStatusBadge } from '@/components/servicos/order-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePermissions } from '@/hooks/use-permissions';
import { useServiceOrders } from '@/hooks/use-service-orders';
import { formatCurrency } from '@/lib/currency';
import {
  formatDateTime,
  SERVICE_ORDER_ORIGINS,
  SERVICE_ORDER_STATUSES,
  serviceOrderNumber,
  serviceOrderOriginLabel,
  serviceOrderStatusLabel,
  type ServiceOrderOrigin,
  type ServiceOrderStatus,
} from '@/lib/labels';

const ALL = 'all';
const PAGE_SIZE = 20;

function ServicosPage() {
  const restrictedProps = useRestrictedProps();
  const router = useRouter();
  const { canManageServiceOrders } = usePermissions();
  const [status, setStatus] = useState<string>(ALL);
  const [origin, setOrigin] = useState<string>(ALL);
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

  const { data, isLoading, isError, refetch } = useServiceOrders({
    status: status === ALL ? undefined : (status as ServiceOrderStatus),
    origin: origin === ALL ? undefined : (origin as ServiceOrderOrigin),
    search: search || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  const filtered = status !== ALL || origin !== ALL || search !== '';
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const newButton = canManageServiceOrders && (
    restrictedProps.disabled ? (
      <Button {...restrictedProps}>
        <Plus className="mr-2 h-4 w-4" />
        Nova OS
      </Button>
    ) : (
      <Button asChild>
        <Link href="/servicos/nova">
          <Plus className="mr-2 h-4 w-4" />
          Nova OS
        </Link>
      </Button>
    )
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Serviços</h1>
          <p className="text-muted-foreground">Ordens de serviço</p>
        </div>
        {newButton}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ordens de serviço</CardTitle>
          <CardDescription>Filtre por status, origem ou busque por número e cliente.</CardDescription>
          <div className="flex flex-wrap gap-3 pt-2">
            <Input
              className="w-full sm:w-72"
              placeholder="Buscar por número ou cliente"
              aria-label="Buscar ordens de serviço"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
              <SelectTrigger className="w-44" aria-label="Filtrar por status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todos os status</SelectItem>
                {SERVICE_ORDER_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>{serviceOrderStatusLabel(s)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={origin} onValueChange={(v) => { setOrigin(v); setPage(1); }}>
              <SelectTrigger className="w-44" aria-label="Filtrar por origem">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todas as origens</SelectItem>
                {SERVICE_ORDER_ORIGINS.map((o) => (
                  <SelectItem key={o} value={o}>{serviceOrderOriginLabel(o)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <PageLoading />
          ) : isError ? (
            <ErrorState title="Erro" message="Falha ao carregar ordens de serviço" retry={() => refetch()} />
          ) : !data || data.items.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={<Wrench className="h-12 w-12 text-muted-foreground mb-4" />}
                title="Nenhuma ordem encontrada"
                description="Nenhuma ordem de serviço corresponde aos filtros."
                action={
                  <Button
                    variant="outline"
                    onClick={() => { setStatus(ALL); setOrigin(ALL); setSearchInput(''); }}
                  >
                    Limpar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={<Wrench className="h-12 w-12 text-muted-foreground mb-4" />}
                title="Nenhuma ordem de serviço"
                description="Crie a primeira ordem de serviço para começar."
                action={newButton || undefined}
              />
            )
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Origem</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Data</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((o) => (
                    <TableRow
                      key={o.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/servicos/detalhe?id=${o.id}`)}
                    >
                      <TableCell className="font-medium">
                        <Link href={`/servicos/detalhe?id=${o.id}`} onClick={(e) => e.stopPropagation()}>
                          {serviceOrderNumber(o.number)}
                        </Link>
                      </TableCell>
                      <TableCell>{o.customer?.name ?? '-'}</TableCell>
                      <TableCell><OrderStatusBadge status={o.status} /></TableCell>
                      <TableCell><OrderOriginBadge origin={o.origin} /></TableCell>
                      <TableCell className="text-right">{formatCurrency(o.total)}</TableCell>
                      <TableCell>{formatDateTime(o.createdAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="flex items-center justify-between pt-4">
                <p className="text-sm text-muted-foreground">
                  Página {data.page} de {totalPages} · {data.total} ordens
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

export default withAuth(withModule(ServicosPage, 'servicos'));
