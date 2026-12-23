import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Entrar',
  description: 'Acesse o softV Caixa com o e-mail e a senha da sua empresa.',
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
