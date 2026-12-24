import Link from 'next/link';
import { PRODUCT_NAME } from '@/lib/contact';

export function LandingBrand() {
  return (
    <Link href="/" className="flex min-h-12 items-center gap-2.5 text-slate-900 no-underline">
      <img src="/icons/icon-192.png" alt="" width={32} height={32} className="h-8 w-8 rounded-lg" />
      <span className="text-lg font-bold">{PRODUCT_NAME}</span>
    </Link>
  );
}
