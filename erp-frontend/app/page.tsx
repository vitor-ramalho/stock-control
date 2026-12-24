import type { Metadata } from 'next';
import Link from 'next/link';
import { Mail, MessageCircle } from 'lucide-react';
import { LandingNavbar } from '@/components/landing/navbar';
import { LandingFooter } from '@/components/landing/footer';
import { CONTACT_EMAIL, MAILTO_URL, WHATSAPP_URL } from '@/lib/contact';

export const metadata: Metadata = {
  title: 'Estoque, PDV, caixa e NFC-e no mesmo sistema',
  description:
    'Sistema para o varejo: venda no caixa, emita a NFC-e na impressora térmica e acompanhe o estoque direto no navegador.',
  keywords: ['estoque', 'PDV', 'caixa', 'NFC-e', 'cupom fiscal', 'impressora térmica', 'varejo'],
};

const features = [
  { n: '01', t: 'Estoque', d: 'Produtos, categorias, entradas e saídas, com o saldo atualizado a cada venda.' },
  { n: '02', t: 'PDV', d: 'Venda rápida no caixa, com várias formas de pagamento e código de barras.' },
  { n: '03', t: 'NFC-e', d: 'Cupom fiscal emitido na venda e impresso na impressora térmica do caixa.' },
  { n: '04', t: 'Caixa e financeiro', d: 'Abertura e fechamento do caixa, sangrias e lançamentos.' },
  { n: '05', t: 'Clientes', d: 'Cadastro de clientes e histórico de compras.' },
  { n: '06', t: 'Relatórios e usuários', d: 'Vendas por período e acesso por perfil para cada funcionário.' },
];

const steps = [
  { n: '1', t: 'Fale com a gente', d: 'Pelo WhatsApp ou e-mail. Entendemos a sua loja e a sua NFC-e.' },
  { n: '2', t: 'Crie a conta', d: 'Cadastre a empresa. Nós conferimos e liberamos o acesso.' },
  { n: '3', t: 'Instale no navegador', d: 'Abra o sistema no Chrome ou Edge e clique em Instalar. Pronto para vender.' },
];

const btn = 'inline-flex items-center gap-2.5 rounded-[10px] px-7 py-4 text-[17px] font-semibold';

export default function Home() {
  return (
    <div className="bg-white text-slate-900">
      <LandingNavbar />

      <section className="bg-slate-50 px-6 pb-[88px] pt-24">
        <div className="mx-auto max-w-[880px] text-center">
          <p className="mb-4 text-sm font-semibold uppercase tracking-wider text-blue-700">ERP para o varejo</p>
          <h1 className="text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl md:text-[56px]">
            Estoque, PDV, caixa e NFC-e no mesmo sistema
          </h1>
          <p className="mx-auto mt-6 max-w-[640px] text-[19px] leading-[1.6] text-slate-600">
            Venda no caixa, emita o cupom fiscal na impressora térmica e acompanhe o estoque sem instalar nada: abre no navegador do seu computador.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <a href={WHATSAPP_URL} className={`${btn} bg-blue-600 text-white hover:bg-blue-700`}>
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
              Falar no WhatsApp
            </a>
            <a href={MAILTO_URL} className={`${btn} border border-slate-300 bg-white text-slate-900 hover:bg-slate-50`}>
              <Mail className="h-5 w-5" aria-hidden="true" />
              Enviar e-mail
            </a>
          </div>
          <p className="mt-5 text-[15px] text-slate-600">
            Já conversou com a gente?{' '}
            <Link href="/register" className="inline-block py-4 -my-4 text-blue-700 underline hover:text-blue-900">Crie sua conta</Link>{' '}
            e nós liberamos o acesso.
          </p>
        </div>
      </section>

      <section id="recursos" className="px-6 py-[88px]">
        <div className="mx-auto max-w-[1120px]">
          <h2 className="text-center text-4xl font-bold">O que o sistema faz</h2>
          <p className="mx-auto mb-12 mt-3 max-w-[560px] text-center text-[17px] text-slate-600">
            O dia a dia da loja, do cadastro do produto ao fechamento do caixa.
          </p>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.n} className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-blue-50 text-[15px] font-bold text-blue-700">{f.n}</div>
                <h3 className="mb-2 mt-4 text-[19px] font-semibold">{f.t}</h3>
                <p className="text-[15px] leading-[1.6] text-slate-600">{f.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="como-funciona" className="bg-slate-50 px-6 py-[88px]">
        <div className="mx-auto max-w-[1120px]">
          <h2 className="mb-12 text-center text-4xl font-bold">Como começar</h2>
          <div className="grid gap-5 md:grid-cols-3">
            {steps.map((s) => (
              <div key={s.n} className="rounded-xl border border-slate-200 bg-white p-6">
                <p className="text-sm font-semibold text-blue-700">Passo {s.n}</p>
                <h3 className="my-2 text-[19px] font-semibold">{s.t}</h3>
                <p className="text-[15px] leading-[1.6] text-slate-600">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="contato" className="bg-blue-900 px-6 py-[88px] text-white">
        <div className="mx-auto max-w-[760px] text-center">
          <h2 className="text-4xl font-bold">Quer ver funcionando na sua loja?</h2>
          <p className="mt-4 text-lg leading-[1.6] text-blue-100">
            Fale com a gente. Explicamos o sistema, a configuração da NFC-e e os valores.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href={WHATSAPP_URL} className="rounded-[10px] bg-white px-7 py-4 text-[17px] font-semibold text-blue-900 hover:bg-blue-50">
              Falar no WhatsApp
            </a>
            <a href={MAILTO_URL} className="rounded-[10px] border border-blue-300 px-7 py-4 text-[17px] font-semibold text-white hover:bg-blue-800">
              {CONTACT_EMAIL}
            </a>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
