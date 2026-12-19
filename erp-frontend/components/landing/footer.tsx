import Link from 'next/link';
import { COMPANY_CNPJ, PRODUCT_NAME } from '@/lib/contact';

export function LandingFooter() {
  return (
    <footer className="border-t border-slate-200 px-6 py-8">
      <div className="mx-auto flex max-w-[1120px] flex-wrap justify-between gap-4 text-sm text-slate-600">
        <span>© {new Date().getFullYear()} {PRODUCT_NAME} · CNPJ {COMPANY_CNPJ}</span>
        <span className="flex gap-5">
          <Link href="/termos" className="text-blue-700 hover:text-blue-900">Termos de uso</Link>
          <Link href="/privacidade" className="text-blue-700 hover:text-blue-900">Política de privacidade</Link>
        </span>
      </div>
    </footer>
  );
}
