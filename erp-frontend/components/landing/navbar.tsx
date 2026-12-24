'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { LandingBrand } from '@/components/landing/brand';

// next/link (not <a>) and /#hash (not #hash): Back from /login to /#contato re-renders the landing, and the 404 page reuses this navbar.
const links = [
  { href: '/#recursos', label: 'Recursos' },
  { href: '/#como-funciona', label: 'Como funciona' },
  { href: '/#contato', label: 'Contato' },
];

const linkClass = 'text-sm font-medium text-slate-700 hover:text-blue-900';
// Mobile menu rows: full-width, 48px tall touch targets.
const mobileLinkClass = 'flex min-h-12 items-center text-base font-medium text-slate-700 hover:text-blue-900';
const ctaClass =
  'inline-flex min-h-12 items-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700';

export function LandingNavbar() {
  const [open, setOpen] = useState(false);

  return (
    <header className="border-b border-slate-200 bg-white">
      <nav className="mx-auto flex min-h-16 max-w-[1120px] items-center justify-between gap-4 px-6">
        <LandingBrand />

        <div className="hidden items-center gap-6 md:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={linkClass}>{l.label}</Link>
          ))}
          <Link href="/login" className={linkClass}>Entrar</Link>
          <Link href="/register" className={ctaClass}>Criar conta</Link>
        </div>

        <button
          type="button"
          className="inline-flex h-12 w-12 items-center justify-center rounded-lg text-slate-700 md:hidden"
          aria-label={open ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={open}
          aria-controls="landing-mobile-menu"
          onClick={() => setOpen(!open)}
        >
          {open ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
        </button>
      </nav>

      {open && (
        <div id="landing-mobile-menu" className="border-t border-slate-200 md:hidden">
          <div className="mx-auto flex max-w-[1120px] flex-col gap-1 px-6 py-3">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className={mobileLinkClass} onClick={() => setOpen(false)}>{l.label}</Link>
            ))}
            <Link href="/login" className={mobileLinkClass}>Entrar</Link>
            <Link href="/register" className={`${ctaClass} justify-center`}>Criar conta</Link>
          </div>
        </div>
      )}
    </header>
  );
}
