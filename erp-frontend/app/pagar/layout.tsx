import type { Metadata } from 'next';

// Token-bearing URL: keep it out of search indexes and never leak it via Referer.
export const metadata: Metadata = {
  title: 'Pagamento via PIX',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function PagarLayout({ children }: { children: React.ReactNode }) {
  return children;
}
