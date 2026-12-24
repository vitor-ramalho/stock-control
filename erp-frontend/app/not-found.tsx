import type { Metadata } from 'next';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { LandingNavbar } from '@/components/landing/navbar';
import { LandingFooter } from '@/components/landing/footer';
import { WHATSAPP_URL } from '@/lib/contact';

export const metadata: Metadata = {
  title: 'Página não encontrada',
  robots: { index: false },
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900">
      <LandingNavbar />
      <main className="flex flex-1 items-center px-6 py-16">
        <div className="mx-auto max-w-xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-blue-700">Erro 404</p>
          <h1 className="mt-3 text-3xl font-bold sm:text-4xl">Página não encontrada</h1>
          <p className="mt-4 text-slate-600">
            O endereço pode ter mudado ou foi digitado errado. Volte ao início ou fale com a gente.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/"
              className="inline-flex min-h-12 items-center justify-center rounded-lg bg-blue-600 px-5 font-medium text-white hover:bg-blue-700"
            >
              Voltar ao início
            </Link>
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 px-5 font-medium text-slate-800 hover:bg-slate-50"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Falar no WhatsApp
            </a>
          </div>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
