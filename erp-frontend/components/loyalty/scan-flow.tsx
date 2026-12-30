'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, MapPinOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isStampCard, phoneInputMask, textOn } from '@/lib/loyalty';
import type { PublicProgram, ScanResponse } from '@/types/loyalty';
import { GoogleWalletButton, HttpError, LIMIT_MESSAGE, MinimalCardView, Notice, ProgramHeader, publicFetch, Spinner, StampGrid } from './public';

type Position = { lat: number; lng: number };

/** The browser gave no position (denied, unavailable, timeout or no geolocation API). */
class LocationError extends Error {}

/** Browser position only at scan time (CONTRACT v1.3: nothing tracked or stored). */
function locate(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new LocationError('unsupported'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new LocationError(e.message)),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Copy for each refusal (UI-CONTRACT §scan). */
type Refusal = { title: string; detail?: string; icon: 'clock' | 'map' | 'x'; retry?: boolean; locationHelp?: boolean };

const NEED_LOCATION: Refusal = {
  icon: 'map',
  title: 'Precisamos da sua localização',
  detail: 'Ela só confirma que você está na loja e não é guardada.',
  retry: true,
  locationHelp: true,
};

function refusal(e: unknown): Refusal {
  // Browser said no (permission denied, unavailable, timeout): same help as the API's LOCATION_REQUIRED.
  if (e instanceof LocationError) return NEED_LOCATION;
  const err = e instanceof HttpError ? e : new HttpError(0); // network error → generic retry
  switch (err.body.code) {
    case 'COOLDOWN':
      return { icon: 'clock', title: 'Você já pontuou agora há pouco', detail: err.body.nextAt ? `Próximo ponto a partir de ${fmt(err.body.nextAt)}.` : undefined };
    case 'DEVICE_LIMIT':
      return { icon: 'clock', title: 'Este celular já pontuou outro cartão agora há pouco', detail: err.body.nextAt ? `Tente de novo a partir de ${fmt(err.body.nextAt)}.` : undefined };
    case 'TOO_FAR':
      return { icon: 'map', title: 'Você parece longe da loja', detail: 'Os pontos valem na loja. Pontue quando estiver lá.', retry: true };
    case 'LOCATION_REQUIRED':
      return NEED_LOCATION;
    case 'QR_INVALID':
      return { icon: 'x', title: 'Este QR não vale mais', detail: 'Peça o QR atual no balcão.' };
    case 'MODULE_DISABLED':
    case 'TENANT_INACTIVE':
      return { icon: 'x', title: 'Programa indisponível no momento.' };
  }
  if (err.status === 429) return { icon: 'x', title: LIMIT_MESSAGE, retry: true };
  return { icon: 'x', title: 'Não foi possível pontuar', detail: 'Verifique a internet e tente de novo.', retry: true };
}

export function ScanFlow({ slug, qrKey, tenantName, program }: { slug: string; qrKey: string; tenantName: string; program: PublicProgram }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [step, setStep] = useState<'start' | 'phone' | 'enroll'>('start');
  // Plain state, not useMutation: the scan starts from an effect, and dev StrictMode's remount left the
  // mutation stuck "pending" after it had answered.
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const run = useCallback(
    async (body: { phone?: string; name?: string; consent?: boolean }) => {
      setBusy(true);
      setFailure(null);
      try {
        const pos = program.locationRequired ? await locate() : undefined;
        const r = await publicFetch<ScanResponse>(`${encodeURIComponent(slug)}/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ qrKey, ...body, ...pos }),
        });
        if (r.status === 'need_phone') setStep('phone');
        if (r.status === 'need_enroll') setStep('enroll');
        setResult(r);
      } catch (e) {
        setFailure(e ?? new Error('scan failed'));
      } finally {
        setBusy(false);
      }
    },
    [program.locationRequired, qrKey, slug],
  );
  // Scanning the printed QR is the whole gesture: start at once (once, even with the dev double effect).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run({});
  }, [run]);

  const r = result;
  if (r?.status === 'credited') {
    if (r.minimal) return <Credited program={program}><MinimalCardView program={program} card={r.minimal} wallet={r.wallet.google} /></Credited>;
    const card = r.card;
    return (
      <Credited program={program}>
        <ProgramHeader program={program}>
          <p className="mt-2 text-lg">{card?.firstName}</p>
          {card && isStampCard(program) ? (
            <StampGrid program={program} points={card.points} color={program.color} />
          ) : (
            <p className="mt-1 text-xl font-semibold">{card?.progressText}</p>
          )}
        </ProgramHeader>
        <GoogleWalletButton href={r.wallet.google} />
        <Button asChild variant="outline" className="h-12 w-full">
          <Link href={`/f/cartao?e=${encodeURIComponent(slug)}`}>Ver meu cartão</Link>
        </Button>
      </Credited>
    );
  }

  const invalidInput = failure instanceof HttpError && failure.status === 400 && step !== 'start';
  if (failure && !invalidInput) {
    const f = refusal(failure);
    const Icon = f.icon === 'clock' ? Clock : f.icon === 'map' ? MapPinOff : null;
    return (
      <div className="space-y-4">
        {Icon ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border p-8 text-center" role="alert">
            <Icon className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
            <p className="text-lg font-medium">{f.title}</p>
            {f.detail && <p className="text-sm text-muted-foreground">{f.detail}</p>}
          </div>
        ) : (
          <Notice title={f.title} />
        )}
        {f.locationHelp && <LocationHelp />}
        {f.retry && (
          <Button className="h-12 w-full" disabled={busy} onClick={() => void run(step === 'start' ? {} : { phone, name: name.trim() || undefined, consent: consent || undefined })}>
            Tentar de novo
          </Button>
        )}
        <Button asChild variant="ghost" className="h-11 w-full">
          <Link href={`/f/cartao?e=${encodeURIComponent(slug)}`}>Ver meu cartão</Link>
        </Button>
      </div>
    );
  }

  if (step === 'start') {
    return (
      <div className="space-y-4">
        <ProgramHeader program={program} />
        <Spinner />
        {program.locationRequired && <p className="text-center text-sm text-muted-foreground">Confirmando que você está na loja…</p>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ProgramHeader program={program} />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(step === 'phone' ? { phone } : { phone, name: name.trim(), consent });
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="scan-phone">Seu celular</Label>
          <Input
            id="scan-phone"
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="(31) 99999-0000"
            className="h-11"
            readOnly={step === 'enroll'}
            value={phone}
            aria-invalid={invalidInput}
            aria-describedby={invalidInput ? 'scan-phone-error' : undefined}
            onChange={(e) => setPhone(phoneInputMask(e.target.value))}
          />
          {invalidInput && (
            <p id="scan-phone-error" role="alert" className="text-sm text-destructive">
              Informe um celular válido com DDD
            </p>
          )}
        </div>
        {step === 'enroll' && (
          <>
            <p className="text-sm">Primeira vez aqui? Crie seu cartão e já ganhe o 1º ponto.</p>
            <div className="space-y-2">
              <Label htmlFor="scan-name">Nome</Label>
              <Input id="scan-name" required minLength={2} maxLength={80} autoComplete="name" className="h-11" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" required className="mt-0.5 h-5 w-5 shrink-0" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              Concordo que {tenantName} guarde meu nome e celular para o programa de pontos. Posso pedir a exclusão a qualquer momento.
            </label>
          </>
        )}
        <Button type="submit" className="h-12 w-full" disabled={busy}>
          {step === 'phone' ? 'Pontuar' : 'Criar cartão e pontuar'}
        </Button>
      </form>
    </div>
  );
}

/** How to allow location, per platform (pt-BR); then "Tentar de novo". */
function LocationHelp() {
  return (
    <section className="space-y-3 rounded-lg border p-4 text-sm" aria-labelledby="location-help">
      <h2 id="location-help" className="font-semibold">Como permitir a localização</h2>
      <div>
        <p className="font-medium">iPhone (Safari)</p>
        <ol className="ml-5 list-decimal space-y-1">
          <li>Toque em <b>aA</b> na barra de endereço → <b>Ajustes do Site</b> → <b>Localização</b> → <b>Permitir</b>.</li>
          <li>Se não aparecer: <b>Ajustes</b> do iPhone → <b>Privacidade e Segurança</b> → <b>Serviços de Localização</b> (ligado) → <b>Sites do Safari</b> → <b>Ao Usar o App</b>.</li>
        </ol>
      </div>
      <div>
        <p className="font-medium">Android (Chrome)</p>
        <ol className="ml-5 list-decimal space-y-1">
          <li>Toque no ícone à esquerda do endereço → <b>Permissões</b> → <b>Localização</b> → <b>Permitir</b>.</li>
          <li>Confira se a <b>Localização</b> do celular está ligada (puxe a barra de notificações).</li>
        </ol>
      </div>
      <p className="text-muted-foreground">Depois, toque em <b>Tentar de novo</b>.</p>
    </section>
  );
}

function Credited({ program, children }: { program: PublicProgram; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <div
        className="flex animate-in zoom-in-50 fade-in flex-col items-center gap-2 rounded-xl p-6 text-center duration-500"
        style={{ backgroundColor: program.color, color: textOn(program.color) }}
        role="status"
      >
        <CheckCircle2 className="h-14 w-14" aria-hidden="true" />
        <p className="text-3xl font-bold">+1 ponto!</p>
      </div>
      {children}
    </div>
  );
}
