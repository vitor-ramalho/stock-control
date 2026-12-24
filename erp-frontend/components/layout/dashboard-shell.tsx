'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Menu } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { Sidebar } from '@/components/layout/sidebar';
import { SubscriptionBanner } from '@/components/subscription-banner';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

const noop = () => () => {};

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  // false on the server and during hydration, so the first client render matches the static HTML.
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  const [menuOpen, setMenuOpen] = useState(false);
  const authed = isClient && isAuthenticated;

  useEffect(() => {
    if (isClient && !isAuthenticated) {
      router.push('/login');
    }
  }, [isClient, isAuthenticated, router]);

  if (!authed) {
    return <PageLoading />;
  }

  return (
    <div className="flex h-screen flex-col bg-gray-50 md:flex-row">
      <Sidebar className="hidden md:flex" />

      <header className="flex items-center gap-2 bg-gray-900 px-2 text-white md:hidden">
        <button
          type="button"
          className="inline-flex h-12 w-12 items-center justify-center rounded-lg hover:bg-gray-800"
          aria-label="Abrir menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <Menu className="h-6 w-6" aria-hidden="true" />
        </button>
        <span className="text-lg font-bold">softV Caixa</span>
      </header>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-72 gap-0 overflow-y-auto border-gray-800 bg-gray-900 p-0 text-white">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Sidebar className="w-full min-h-full" onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>

      <main className="min-w-0 flex-1 overflow-auto">
        <SubscriptionBanner />
        <div className="container mx-auto p-4 md:p-8">{children}</div>
      </main>
    </div>
  );
}
