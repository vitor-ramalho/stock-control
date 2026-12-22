'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { TenantTable } from '@/components/backoffice/tenant-table';
import { TenantDetailsDrawer } from '@/components/backoffice/tenant-details-drawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Building2 } from 'lucide-react';
import { TENANTS_PAGE_SIZE, useBackofficeTenants } from '@/hooks/use-backoffice';
import { withAuth } from '@/components/auth/with-auth';

function BackofficePage() {
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  // Debounce the server-side search; reset to page 1 on a new term.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, error, refetch } = useBackofficeTenants(page, search);
  const tenants = data?.items ?? [];
  const lastPage = Math.max(1, Math.ceil((data?.total ?? 0) / TENANTS_PAGE_SIZE));

  const stats = {
    total: data?.total ?? 0,
    active: tenants.filter((t) => t.isActive).length,
    inactive: tenants.filter((t) => !t.isActive).length,
  };

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span>Backoffice</span>
        <span>/</span>
        <span className="font-medium text-foreground">Empresas</span>
      </div>

      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold">Gerenciamento de Empresas</h1>
        <p className="text-muted-foreground">
          Visualize e gerencie todas as empresas cadastradas no sistema
        </p>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total de Empresas</CardTitle>
            <Building2 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Ativas (nesta página)</CardTitle>
            <Building2 className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{stats.active}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Inativas (nesta página)</CardTitle>
            <Building2 className="h-4 w-4 text-red-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">{stats.inactive}</div>
          </CardContent>
        </Card>
      </div>

      {/* Tenants Table */}
      <Card>
        <CardHeader>
          <CardTitle>Todas as Empresas</CardTitle>
        </CardHeader>
        <CardContent>
          <Input
            className="mb-4 max-w-sm"
            placeholder="Buscar por nome ou slug"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          {isLoading ? (
            <PageLoading />
          ) : error ? (
            <ErrorState message="Falha ao carregar empresas" retry={() => refetch()} />
          ) : tenants.length === 0 ? (
            <EmptyState title="Nenhuma empresa encontrada" />
          ) : (
            <TenantTable tenants={tenants} onViewDetails={(id) => setSelectedTenantId(id)} />
          )}
          <div className="mt-4 flex items-center justify-between">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span className="text-sm text-muted-foreground">
              Página {page} de {lastPage}
            </span>
            <Button size="sm" variant="outline" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
              Próxima
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Details Drawer */}
      {selectedTenantId && (
        <TenantDetailsDrawer
          tenantId={selectedTenantId}
          open={!!selectedTenantId}
          onClose={() => setSelectedTenantId(null)}
        />
      )}
    </div>
  );
}

export default withAuth(BackofficePage, ['superadmin']);
