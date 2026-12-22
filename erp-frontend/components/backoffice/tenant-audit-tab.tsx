'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useBackofficeTenantAudit, type AuditEntry } from '@/hooks/use-backoffice';
import { formatDateTime, moduleLabel } from '@/lib/labels';

const ACTION_LABELS: Record<string, string> = {
  'module.set': 'Módulo alterado',
  'tenant.status': 'Status da empresa',
  'user.create': 'Usuário criado',
  'user.update': 'Usuário alterado',
  'user.status': 'Status do usuário',
  'integration_key.create': 'Chave de integração criada',
  'integration_key.revoke': 'Chave de integração revogada',
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

function summary(e: AuditEntry): string {
  const { module, enabled } = e.payload as { module?: string; enabled?: boolean };
  if (e.action === 'module.set' && module) {
    return `${moduleLabel(module)}: ${enabled ? 'ativado' : 'desativado'}`;
  }
  const { name, prefix } = e.payload as { name?: string; prefix?: string };
  if (e.action.startsWith('integration_key.') && (name || prefix)) {
    return [name, prefix && `${prefix}…`].filter(Boolean).join(' · ');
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
            <p className="text-xs text-muted-foreground">Por: {e.actorName || e.actorUserId.slice(0, 8)}</p>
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
