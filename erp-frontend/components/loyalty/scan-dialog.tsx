'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { UUID_RE } from '@/lib/loyalty';

interface Detector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
}
type DetectorCtor = new (options: { formats: string[] }) => Detector;

function Camera({ onRead, onFail }: { onRead: (serial: string) => void; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onRead, onFail });
  useEffect(() => {
    callbacks.current = { onRead, onFail };
  });

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const start = async () => {
      try {
        const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
        if (!Ctor) throw new Error('unsupported');
        const detector = new Ctor({ formats: ['qr_code'] });
        const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const el = video.current;
        if (stopped || !el) return media.getTracks().forEach((t) => t.stop());
        stream = media;
        el.srcObject = media;
        await el.play();
        const scan = async () => {
          // A frame that cannot be decoded yet rejects; keep scanning.
          const codes = await detector.detect(el).catch(() => []);
          if (stopped) return;
          const serial = codes.map((c) => c.rawValue.trim()).find((v) => UUID_RE.test(v));
          if (serial) callbacks.current.onRead(serial);
          else timer = setTimeout(scan, 200);
        };
        scan();
      } catch {
        if (!stopped) callbacks.current.onFail();
      }
    };
    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return <video ref={video} muted playsInline aria-label="Imagem da câmera" className="aspect-square w-full rounded-lg bg-black object-cover" />;
}

export function ScanDialog({
  open,
  onOpenChange,
  onRead,
  fallbackFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRead: (serial: string) => void;
  fallbackFocus: RefObject<HTMLInputElement | null>;
}) {
  const failed = useRef(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={(e) => {
          if (!failed.current) return;
          failed.current = false;
          e.preventDefault();
          fallbackFocus.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Ler QR</DialogTitle>
          <DialogDescription>Aponte para o QR do cartão do cliente.</DialogDescription>
        </DialogHeader>
        <Camera
          onRead={(serial) => {
            onOpenChange(false);
            onRead(serial);
          }}
          onFail={() => {
            failed.current = true;
            toast.error('Câmera indisponível neste aparelho, busque pelo celular.', { id: 'camera' });
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
