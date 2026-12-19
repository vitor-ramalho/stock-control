import Link from 'next/link';
import { PRODUCT_NAME } from '@/lib/contact';

export function LandingBrand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-slate-900 no-underline">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 font-bold text-white">E</span>
      <span className="text-lg font-bold">{PRODUCT_NAME}</span>
    </Link>
  );
}
