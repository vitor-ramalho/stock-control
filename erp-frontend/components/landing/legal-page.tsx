import Link from 'next/link';
import { LandingBrand } from '@/components/landing/brand';
import { LandingFooter } from '@/components/landing/footer';

export type LegalSection = { id: string; title: string; text: string };

export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  return (
    <div className="bg-white text-slate-900">
      <header className="border-b border-slate-200">
        <nav className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-4 px-6">
          <LandingBrand />
          <Link href="/" className="text-sm font-medium text-blue-700 hover:text-blue-900">Voltar ao início</Link>
        </nav>
      </header>
      <main className="mx-auto max-w-[720px] px-6 pb-24 pt-16">
        <p className="text-sm text-slate-600">Última atualização: dezembro de 2026</p>
        <h1 className="mt-2 text-[40px] font-bold tracking-tight">{title}</h1>
        <p className="mt-4 text-[17px] leading-[1.7] text-slate-700">{intro}</p>
        <nav aria-label="Nesta página" className="my-8 rounded-xl border border-slate-200 px-6 py-5">
          <p className="mb-2 text-sm font-semibold">Nesta página</p>
          <ol className="list-decimal pl-5 text-[15px] leading-[1.9]">
            {sections.map((s) => (
              <li key={s.id}><a href={`#${s.id}`} className="text-blue-700 hover:text-blue-900">{s.title}</a></li>
            ))}
          </ol>
        </nav>
        {sections.map((s) => (
          <section key={s.id} id={s.id} className="mt-8">
            <h2 className="text-[22px] font-semibold">{s.title}</h2>
            <p className="mt-2.5 text-base leading-[1.7] text-slate-700">{s.text}</p>
          </section>
        ))}
      </main>
      <LandingFooter />
    </div>
  );
}
