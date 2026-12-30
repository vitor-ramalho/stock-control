'use client';

import { Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}

// Bare fetch: lib/api.ts logs the user out on 401, and these pages have no session.
export async function publicFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}/public/loyalty/${path}`, {
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    ...init,
  });
  if (!res.ok) throw new HttpError(res.status);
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
