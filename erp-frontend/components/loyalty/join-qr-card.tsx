'use client';

import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Copy, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LoadingSpinner } from '@/components/ui/loading-spinner';

export function JoinQrCard({ slug, name, reward }: { slug: string; name: string; reward: string }) {
  const url = `${window.location.origin}/f?e=${encodeURIComponent(slug)}`;
  const qr = useQuery({
    queryKey: ['loyalty-join-qr', url],
    queryFn: () => QRCode.toDataURL(url, { margin: 1, width: 240 }),
    staleTime: Infinity,
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copiado');
    } catch {
      toast.error('Não foi possível copiar. Selecione o link e copie manualmente.');
    }
  };
  const image = qr.data ? (
    // eslint-disable-next-line @next/next/no-img-element -- data URL, nothing to optimize
    <img src={qr.data} alt="QR de adesão" width={240} height={240} className="mx-auto" />
  ) : (
    <LoadingSpinner />
  );

  return (
    <Card id="qr">
      <CardHeader>
        <CardTitle>QR de adesão</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {image}
        <p className="text-center text-sm break-all">{url}</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="h-11 flex-1" onClick={copy}>
            <Copy aria-hidden="true" />
            Copiar
          </Button>
          <Button type="button" className="h-11 flex-1" disabled={!qr.data} onClick={() => window.print()}>
            <Printer aria-hidden="true" />
            Imprimir
          </Button>
        </div>
      </CardContent>
      {/* The poster lives outside the app tree so print can hide everything else. */}
      {createPortal(
        <div id="loyalty-poster" className="hidden space-y-6 p-8 text-center print:block">
          <style>{'@media print { body > :not(#loyalty-poster) { display: none !important; } }'}</style>
          <h1 className="text-4xl font-bold">{name}</h1>
          <p className="text-2xl">Junte pontos e ganhe {reward}</p>
          {image}
          <p className="text-xl">Aponte a câmera do celular</p>
        </div>,
        document.body,
      )}
    </Card>
  );
}
