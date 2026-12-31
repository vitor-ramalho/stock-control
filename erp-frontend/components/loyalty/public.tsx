'use client';

import { useSyncExternalStore } from 'react';
import { Check, Gift, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isStampCard, stampFilled, textOn } from '@/lib/loyalty';
import type { MinimalCard, PublicProgram } from '@/types/loyalty';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    /** API error code (COOLDOWN, TOO_FAR, …) and extras such as nextAt. */
    readonly body: { code?: string; nextAt?: string } = {},
  ) {
    super(String(status));
  }
}

// Bare fetch: lib/api.ts logs the user out on 401, and these pages have no session.
export async function publicFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}/public/loyalty/${path}`, {
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    // v1.3: the httpOnly card cookie is the customer's identity (scan, redeem, LGPD exclusion).
    credentials: 'include',
    ...init,
  });
  if (!res.ok) throw new HttpError(res.status, await res.json().catch(() => ({})));
  return res.json();
}

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-4 py-6">
      <div className="flex-1">{children}</div>
      <footer className="mt-8 text-center text-xs text-muted-foreground">Powered by softV</footer>
    </main>
  );
}

export function Notice({ title }: { title: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border p-8 text-center" role="status">
      <XCircle className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
      <p className="text-lg font-medium">{title}</p>
    </div>
  );
}

export function Spinner() {
  return (
    <div className="flex justify-center py-16" role="status" aria-label="Carregando">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
    </div>
  );
}

export const LIMIT_MESSAGE = 'Muitas tentativas. Tente de novo em 1 minuto.';

/** GAP: network / 5xx / 429 on load is not in the contract; same retry pattern as /pagar. */
export function LoadFailed({ error, retry }: { error: unknown; retry: () => void }) {
  const limited = error instanceof HttpError && error.status === 429;
  return (
    <>
      <Notice title={limited ? LIMIT_MESSAGE : 'Não foi possível carregar'} />
      <Button type="button" variant="outline" className="mt-4 h-11 w-full" onClick={retry}>
        Tentar novamente
      </Button>
    </>
  );
}

/** Program colour band (enrollment, scan and minimal views). */
export function ProgramHeader({ program, children }: { program: PublicProgram; children?: React.ReactNode }) {
  return (
    <header className="rounded-lg p-6 text-center" style={{ backgroundColor: program.color, color: textOn(program.color) }}>
      {program.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- tenant-hosted URL, static export
        <img src={program.logoUrl} alt="" referrerPolicy="no-referrer" className="mx-auto mb-3 h-20 w-20 rounded-full bg-white object-contain" />
      )}
      <h1 className="text-2xl font-bold break-words">{program.name}</h1>
      {children ?? (
        <>
          <p className="mt-2">A cada {program.goal} pontos, ganhe {program.rewardDescription}</p>
          <p className="mt-1 text-sm">{program.ruleText}</p>
        </>
      )}
    </header>
  );
}

/** Cartela de checks over the program color band; `color` is that band (grey while paused). */
export function StampGrid({ program, points, color }: { program: PublicProgram; points: number; color: string }) {
  const { goal, rewardDescription } = program;
  const filled = stampFilled(points, goal);
  const fg = textOn(color);
  const cols = goal <= 6 ? goal : Math.ceil(goal / 2);
  return (
    <div className="mt-2 space-y-2">
      <div role="img" aria-label={`${filled} de ${goal} visitas`} className="flex flex-wrap justify-center gap-2" style={{ maxWidth: `${cols * 3.5}rem`, marginInline: 'auto' }}>
        {Array.from({ length: goal }, (_, i) => (
          <span key={i} className="flex h-12 w-12 items-center justify-center rounded-xl border-2" style={{ borderColor: fg, backgroundColor: i < filled ? fg : undefined }}>
            {i < filled ? (
              <Check className="h-8 w-8" strokeWidth={4} style={{ color }} aria-hidden="true" />
            ) : (
              i === goal - 1 && <Gift className="h-7 w-7" aria-hidden="true" />
            )}
          </span>
        ))}
      </div>
      <p className="text-lg font-semibold break-words">
        {filled < goal ? `Faltam ${goal - filled} para ganhar: ` : 'Prêmio liberado: '}
        {rewardDescription}
      </p>
    </div>
  );
}

const noop = () => () => {};

/**
 * Google Wallet only in this version (Apple deferred). Without it (iPhone, desktop) the web card is the
 * card: suggest adding it to the home screen.
 */
export function GoogleWalletButton({ href }: { href: string | null }) {
  const android = useSyncExternalStore(noop, () => /android/i.test(navigator.userAgent), () => false);
  if (href && android) {
    return (
      // Official Google badge (brand guidelines: no custom text, black only, 8 px clear space).
      <a href={href} className="mx-auto block w-full max-w-[372px] p-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- static export, SVG as-is */}
        <img src="/wallet/add-to-google-wallet-br.svg" alt="Adicionar à Carteira do Google" width={372} height={50} className="h-auto w-full" />
      </a>
    );
  }
  return (
    <p className="text-center text-sm text-muted-foreground">
      Dica: adicione esta página à tela inicial (no Safari: Compartilhar → Adicionar à Tela de Início) para abrir seu cartão com um toque.
    </p>
  );
}

/** Ômega: a card reached without its cookie shows only the initial and the points. */
export function MinimalCardView({ program, card, wallet }: { program: PublicProgram; card: MinimalCard; wallet: string | null }) {
  return (
    <div className="space-y-4">
      <ProgramHeader program={program}>
        <p className="mt-2 text-lg">Cartão de {card.initial}</p>
        {isStampCard(program) ? (
          <StampGrid program={program} points={card.points} color={program.color} />
        ) : (
          <p className="mt-1 text-xl font-semibold">{card.progressText}</p>
        )}
      </ProgramHeader>
      <GoogleWalletButton href={wallet} />
      <p className="text-center text-sm text-muted-foreground">
        Para ver o cartão completo e resgatar o prêmio, use o celular onde você criou o cartão.
      </p>
    </div>
  );
}
