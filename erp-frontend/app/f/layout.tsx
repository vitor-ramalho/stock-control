import type { Metadata } from 'next';

// Token-bearing URL: keep it out of search indexes and never leak it via Referer.
export const metadata: Metadata = {
  title: 'Cartão fidelidade',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function LoyaltyPublicLayout({ children }: { children: React.ReactNode }) {
  return children;
}
