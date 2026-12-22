'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCreateIntegrationKey } from '@/hooks/use-integration-keys';

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Copiado');
    return true;
  } catch {
    toast.error('Não foi possível copiar');
    return false;
  }
}

export function NewKeyDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const create = useCreateIntegrationKey();

  const close = () => {
    setName('');
    setSecret(null);
    setCopied(false);
    onOpenChange(false);
  };

  const submit = async () => {
    const created = await create.mutateAsync(name.trim()).catch(() => null);
    if (created) setSecret(created.key);
  };

  // While the secret is shown, only the "Já copiei" button may close the dialog.
  const revealing = secret !== null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !revealing) close(); }}>
      <DialogContent
        showCloseButton={!revealing}
        onEscapeKeyDown={(e) => revealing && e.preventDefault()}
        onInteractOutside={(e) => revealing && e.preventDefault()}
      >
        {revealing ? (
          <>
            <DialogHeader>
              <DialogTitle>Chave criada</DialogTitle>
              <DialogDescription>Copie agora: esta chave não será exibida novamente.</DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input readOnly value={secret} aria-label="Chave de integração" className="font-mono text-xs" />
              <Button type="button" variant="outline" onClick={async () => { await copyText(secret); setCopied(true); }}>
                {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                Copiar
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={close} disabled={!copied}>Já copiei a chave</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Nova chave</DialogTitle>
              <DialogDescription>Dê um nome para identificar onde a chave será usada.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="key-name">Nome</Label>
              <Input
                id="key-name"
                value={name}
                maxLength={100}
                placeholder="Ex.: Agendador - unidade centro"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={close}>Cancelar</Button>
              <Button onClick={submit} disabled={!name.trim() || create.isPending}>
                {create.isPending ? 'Criando...' : 'Criar chave'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
