'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { IntegrationKey } from '@/hooks/use-integration-keys';
import { formatDateTime } from '@/lib/labels';

interface Props {
  keys: IntegrationKey[];
  onRevoke?: (key: IntegrationKey) => void; // omitted = read-only
}

export function IntegrationKeysTable({ keys, onRevoke }: Props) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Nome</TableHead>
          <TableHead>Prefixo</TableHead>
          <TableHead>Criada em</TableHead>
          <TableHead>Último uso</TableHead>
          <TableHead>Status</TableHead>
          {onRevoke && <TableHead />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {keys.map((k) => (
          <TableRow key={k.id}>
            <TableCell className="font-medium">{k.name}</TableCell>
            <TableCell className="font-mono text-xs">{k.prefix}…</TableCell>
            <TableCell>{formatDateTime(k.createdAt)}</TableCell>
            <TableCell>{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : 'Nunca'}</TableCell>
            <TableCell>
              <Badge variant={k.revokedAt ? 'secondary' : 'default'}>{k.revokedAt ? 'Revogada' : 'Ativa'}</Badge>
            </TableCell>
            {onRevoke && (
              <TableCell className="text-right">
                {!k.revokedAt && (
                  <Button size="sm" variant="outline" onClick={() => onRevoke(k)}>
                    Revogar
                  </Button>
                )}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
