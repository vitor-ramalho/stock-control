'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { HttpError, LIMIT_MESSAGE, LoadFailed, Notice, publicFetch, PublicShell, Spinner } from '@/components/loyalty/public';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { phoneInputMask, textOn } from '@/lib/loyalty';
import type { PublicProgram, PublicProgramResponse } from '@/types/loyalty';

const UNAVAILABLE = 'Programa indisponível no momento.';

function EnrollForm({ slug, tenantName, program }: { slug: string; tenantName: string; program: PublicProgram }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const enroll = useMutation({
    mutationFn: () =>
      publicFetch<{ token: string }>(`${encodeURIComponent(slug)}/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), phone, consent }),
      }),
    onSuccess: ({ token }) => router.push(`/f/cartao?e=${encodeURIComponent(slug)}&t=${encodeURIComponent(token)}`),
    onError: (e) => {
      const status = e instanceof HttpError ? e.status : 0;
      // GAP: network / 5xx on submit is not in the contract.
      if (![400, 403, 429].includes(status)) toast.error('Não foi possível enviar. Tente novamente.');
    },
  });
  const status = enroll.error instanceof HttpError ? enroll.error.status : 0;
  if (status === 403) return <Notice title={UNAVAILABLE} />;

  return (
    <div className="space-y-6">
      <header className="rounded-lg p-6 text-center" style={{ backgroundColor: program.color, color: textOn(program.color) }}>
        {program.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- tenant-hosted URL, static export
          <img src={program.logoUrl} alt="" referrerPolicy="no-referrer" className="mx-auto mb-3 h-20 w-20 rounded-full bg-white object-contain" />
        )}
        <h1 className="text-2xl font-bold break-words">{program.name}</h1>
        <p className="mt-2">A cada {program.goal} pontos, ganhe {program.rewardDescription}</p>
        <p className="mt-1 text-sm">{program.ruleText}</p>
      </header>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          enroll.mutate();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="name">Nome</Label>
          <Input id="name" required minLength={2} maxLength={80} autoComplete="name" className="h-11" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">Celular</Label>
          <Input
            id="phone"
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="(31) 99999-0000"
            className="h-11"
            aria-invalid={status === 400}
            aria-describedby={status === 400 ? 'phone-error' : undefined}
            value={phone}
            onChange={(e) => {
              setPhone(phoneInputMask(e.target.value));
              if (enroll.isError) enroll.reset();
            }}
          />
          {status === 400 && <p id="phone-error" role="alert" className="text-sm text-destructive">Informe um celular válido com DDD</p>}
        </div>
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" required className="mt-0.5 h-5 w-5 shrink-0" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          Concordo que {tenantName} guarde meu nome e celular para o programa de pontos. Posso pedir a exclusão a qualquer momento.
        </label>
        {status === 429 && <p role="alert" className="text-sm text-destructive">{LIMIT_MESSAGE}</p>}
        <Button type="submit" className="h-12 w-full" disabled={enroll.isPending || enroll.isSuccess}>Quero meu cartão</Button>
      </form>
    </div>
  );
}

function Enrollment() {
  const slug = useSearchParams().get('e');
  const q = useQuery({
    queryKey: ['loyalty-public', slug],
    queryFn: () => publicFetch<PublicProgramResponse>(encodeURIComponent(slug as string)),
    enabled: !!slug,
    retry: false,
  });
  const status = q.error instanceof HttpError ? q.error.status : 0;

  const body = () => {
    if (!slug || status === 404) return <Notice title="Programa não encontrado" />;
    if (status === 403) return <Notice title={UNAVAILABLE} />;
    if (q.data) {
      if (!q.data.available) return <Notice title={UNAVAILABLE} />;
      return <EnrollForm slug={slug} tenantName={q.data.tenantName} program={q.data.program} />;
    }
    if (q.isError) return <LoadFailed error={q.error} retry={() => q.refetch()} />;
    return <Spinner />;
  };

  return <PublicShell>{body()}</PublicShell>;
}

export default function EnrollmentPage() {
  return (
    <Suspense>
      <Enrollment />
    </Suspense>
  );
}
