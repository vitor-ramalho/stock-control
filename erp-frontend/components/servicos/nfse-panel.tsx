'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Copy, Download, FileText, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { useModules } from '@/hooks/use-modules';
import {
  fetchNfseFile,
  useCancelNfse,
  useEmitNfse,
  useNfseReadiness,
  useOrderNfse,
  type NfseView,
} from '@/hooks/use-nfse';
import { usePermissions } from '@/hooks/use-permissions';
import { apiErrorMessage } from '@/hooks/use-service-orders';
import { formatDateTime, NFSE_CANCEL_MOTIVOS, nfseEnvironmentLabel } from '@/lib/labels';

function CancelDialog({ doc, orderId, open, onOpenChange }: { doc: NfseView; orderId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const cancel = useCancelNfse(orderId, doc.id);
  const [motivo, setMotivo] = useState<1 | 2 | 9>(1);
  const [justificativa, setJustificativa] = useState('');
  const [error, setError] = useState<string | null>(null);
  const valid = justificativa.trim().length >= 15;

  const submit = () =>
    cancel.mutate(
      { motivo, justificativa: justificativa.trim() },
      {
        onSuccess: () => onOpenChange(false),
        onError: (e) => {
          const data = (e as { response?: { data?: { errors?: unknown[] } } }).response?.data;
          const detail = data?.errors?.length ? `: ${data.errors.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ')}` : '';
          setError(apiErrorMessage(e, 'Falha ao cancelar NFS-e') + detail);
        },
      },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar NFS-e {doc.nfseNumber}</DialogTitle>
          <DialogDescription>O cancelamento é enviado ao emissor nacional e não pode ser desfeito.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>Motivo</Label>
            <Select value={String(motivo)} onValueChange={(v) => setMotivo(Number(v) as 1 | 2 | 9)}>
              <SelectTrigger aria-label="Motivo"><SelectValue /></SelectTrigger>
              <SelectContent>
                {NFSE_CANCEL_MOTIVOS.map((m) => (
                  <SelectItem key={m.value} value={String(m.value)}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="nfse-justificativa">Justificativa</Label>
            <Input
              id="nfse-justificativa"
              value={justificativa}
              maxLength={255}
              onChange={(e) => setJustificativa(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Mínimo de 15 caracteres ({justificativa.trim().length}/15).</p>
          </div>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>Cancelamento rejeitado</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Voltar</Button>
          <Button variant="destructive" disabled={!valid || cancel.isPending} onClick={submit}>
            Cancelar NFS-e
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <p><span className="text-muted-foreground">{label}:</span> {children}</p>;
}

export function NfsePanel({ orderId }: { orderId: string }) {
  const { isEnabled } = useModules();
  const { canManageServiceOrders } = usePermissions();
  const active = isEnabled('nfse') && canManageServiceOrders;
  const docQuery = useOrderNfse(orderId, active);
  const doc = docQuery.data;
  // Readiness also carries the transmission mode (STUB vs national) used for the environment badge.
  const readiness = useNfseReadiness(undefined, active);
  const emit = useEmitNfse(orderId);
  const [cancelling, setCancelling] = useState(false);

  const download = async (kind: 'xml' | 'pdf') => {
    if (!doc) return;
    // Open the tab synchronously (popup blockers) for the PDF; XML downloads via an anchor.
    const win = kind === 'pdf' ? window.open('', '_blank') : null;
    try {
      const { blob, name } = await fetchNfseFile(doc.id, kind);
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url;
      else {
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      win?.close();
      toast.error(kind === 'pdf' ? 'Falha ao abrir o DANFSe' : 'Falha ao baixar o XML');
    }
  };

  const body = () => {
    if (!isEnabled('nfse')) return <p className="text-sm text-muted-foreground">Disponível com o módulo NFS-e</p>;
    if (!canManageServiceOrders) return <p className="text-sm text-muted-foreground">Apenas administradores e gerentes gerenciam a NFS-e.</p>;
    if (docQuery.isLoading) return <PageLoading />;
    if (docQuery.isError) return <ErrorState title="Erro" message="Falha ao carregar a NFS-e" retry={() => docQuery.refetch()} />;

    const envBadge = doc && (
      <Badge variant={readiness.data?.transmissionMode === 'STUB' ? 'secondary' : 'outline'}>
        {nfseEnvironmentLabel(readiness.data?.transmissionMode, doc.environment)}
      </Badge>
    );

    if (!doc || doc.state === 'CANCELED' || doc.state === 'REJECTED') {
      const r = readiness.data;
      const blocking = r?.checks.filter((c) => !c.ok && c.blocking) ?? [];
      return (
        <div className="space-y-3 text-sm">
          {doc?.state === 'REJECTED' && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>NFS-e rejeitada{doc.rejectionCode ? ` (${doc.rejectionCode})` : ''}</AlertTitle>
              <AlertDescription>{doc.rejectionReason ?? 'Rejeitada pelo emissor.'}</AlertDescription>
            </Alert>
          )}
          {doc?.state === 'CANCELED' && (
            <div className="space-y-1">
              <Badge variant="secondary">NFS-e cancelada</Badge>
              {doc.nfseNumber && <Row label="Número">{doc.nfseNumber}</Row>}
              {doc.cancel && (
                <>
                  <Row label="Motivo">{NFSE_CANCEL_MOTIVOS.find((m) => m.value === doc.cancel?.motivo)?.label}</Row>
                  <Row label="Justificativa">{doc.cancel.justificativa}</Row>
                </>
              )}
            </div>
          )}
          {readiness.isError ? (
            <p className="text-muted-foreground">Não foi possível verificar a prontidão fiscal.</p>
          ) : r && !r.ready ? (
            <Alert role="alert">
              <AlertTitle>Pendências para emitir</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-5">
                  {blocking.map((c) => <li key={c.key}>{c.label}{c.detail ? `: ${c.detail}` : ''}</li>)}
                </ul>
                <Link href="/fiscal" className="mt-2 inline-block underline underline-offset-4">Configurar NFS-e</Link>
              </AlertDescription>
            </Alert>
          ) : r ? (
            <p className="text-muted-foreground">Pronta para emitir ({nfseEnvironmentLabel(r.transmissionMode, r.environment)}).</p>
          ) : null}
          <Button disabled={emit.isPending || !r?.ready} onClick={() => emit.mutate()}>
            {doc ? 'Emitir nova NFS-e' : 'Emitir NFS-e'}
          </Button>
        </div>
      );
    }

    if (doc.state === 'AUTHORIZED') {
      return (
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-2"><Badge>Autorizada</Badge>{envBadge}</div>
          <Row label="Número">{doc.nfseNumber}</Row>
          <p className="flex flex-wrap items-center gap-2 break-all">
            <span className="text-muted-foreground">Chave de acesso:</span> {doc.chaveAcesso}
            {doc.chaveAcesso && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Copiar chave de acesso"
                onClick={() => navigator.clipboard.writeText(doc.chaveAcesso as string).then(() => toast.success('Chave copiada'))}
              >
                <Copy className="h-4 w-4" />
              </Button>
            )}
          </p>
          {doc.authorizedAt && <Row label="Autorizada em">{formatDateTime(doc.authorizedAt)}</Row>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => download('xml')}><Download className="mr-2 h-4 w-4" />Baixar XML</Button>
            <Button variant="outline" onClick={() => download('pdf')}><FileText className="mr-2 h-4 w-4" />Ver DANFSe (PDF)</Button>
            <Button variant="destructive" onClick={() => setCancelling(true)}>Cancelar NFS-e</Button>
          </div>
          <CancelDialog doc={doc} orderId={orderId} open={cancelling} onOpenChange={setCancelling} />
        </div>
      );
    }

    // TRANSMITTING | UNKNOWN_RESULT | CANCEL_REQUESTED
    return (
      <p className="flex items-center gap-2 text-sm" role="status">
        <Loader2 className="h-4 w-4 animate-spin" />
        {doc.state === 'CANCEL_REQUESTED' ? 'Cancelamento em processamento...' : 'Emissão em processamento...'}
        {envBadge}
      </p>
    );
  };

  return (
    <Card>
      <CardHeader><CardTitle>NFS-e</CardTitle></CardHeader>
      <CardContent>{body()}</CardContent>
    </Card>
  );
}
