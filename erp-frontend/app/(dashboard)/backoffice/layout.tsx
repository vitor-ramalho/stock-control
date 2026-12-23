'use client';

import { useAuth } from '@/hooks/use-auth';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useEffect } from 'react';

export default function BackofficeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated, hasRole } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }

    // Check if user is superadmin
    if (!hasRole(['superadmin'])) {
      router.push('/dashboard');
    }
  }, [hasRole, isAuthenticated, router]);

  if (!isAuthenticated || !hasRole(['superadmin'])) {
    return null;
  }

  return (
    <>
      <nav className="mb-6 flex gap-1 border-b" aria-label="Backoffice">
        {([['/backoffice', 'Empresas'], ['/backoffice/planos', 'Planos']] as const).map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm',
              pathname === href ? 'border-primary font-medium' : 'border-transparent text-muted-foreground',
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}
