'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useBackofficeTenantAudit, type AuditEntry } from '@/hooks/use-backoffice';
import { formatDateTime, moduleLabel } from '@/lib/labels';

function actionLabel(action: string): string {
  return action === 'module.set' ? 'Módulo alterado' : action;
}

function summary(e: AuditEntry): string {
  const { module, enabled } = e.payload as { module?: string; enabled?: boolean };
  if (e.action === 'module.set' && module) {
    return `${moduleLabel(module)}: ${enabled ? 'ativado' : 'desativado'}`;
  }
  return Object.keys(e.payload).length ? JSON.stringify(e.payload) : '-';
}

export function TenantAuditTab({ tenantId }: { tenantId: string }) {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, refetch } = useBackofficeTenantAudit(tenantId, page);

  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState message="Falha ao carregar auditoria" retry={() => refetch()} />;
  if (data.total === 0) return <EmptyState title="Nenhum registro de auditoria" />;

  const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {data.items.map((e) => (
          <li key={e.id} className="rounded-lg border p-3 text-sm">
            <div className="flex justify-between gap-2">
              <span className="font-medium">{actionLabel(e.action)}</span>
              <span className="text-xs text-muted-foreground">{formatDateTime(e.createdAt)}</span>
            </div>
            <p>{summary(e)}</p>
            {/* API returns only the actor's user id (no name). */}
            <p className="text-xs text-muted-foreground">Por: {e.actorUserId.slice(0, 8)}</p>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Anterior
        </Button>
        <span className="text-xs text-muted-foreground">
          Página {data.page} de {lastPage}
        </span>
        <Button size="sm" variant="outline" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
          Próxima
        </Button>
      </div>
    </div>
  );
}
