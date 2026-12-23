import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Criar conta',
  description: 'Cadastre sua empresa no softV Caixa. Conferimos os dados e liberamos o acesso.',
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
