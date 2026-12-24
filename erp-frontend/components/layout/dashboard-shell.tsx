'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Menu } from 'lucide-react';
import { useAuth, useLogout } from '@/hooks/use-auth';
import { Sidebar } from '@/components/layout/sidebar';
import { SubscriptionBanner } from '@/components/subscription-banner';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

const noop = () => () => {};
const ADMIN_URL = 'https://admin.softv.cloud';

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, user } = useAuth();
  const logout = useLogout();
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

  // The old in-app backoffice is gone; superadmins work in softv-admin now.
  if (user?.role === 'superadmin') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
        <div className="w-full max-w-md space-y-4 rounded-lg border bg-white p-6 text-center shadow-sm">
          <h1 className="text-xl font-semibold">O backoffice agora fica em admin.softv.cloud</h1>
          <p className="text-sm text-muted-foreground">
            A gestão de empresas, planos e módulos saiu do softV Caixa e passou para o painel da softV.
          </p>
          <a
            href={ADMIN_URL}
            className="inline-flex h-12 w-full items-center justify-center rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90"
          >
            Ir para admin.softv.cloud
          </a>
          <button
            type="button"
            onClick={logout}
            className="inline-flex h-12 w-full items-center justify-center rounded-md border px-4 font-medium hover:bg-gray-100"
          >
            Sair
          </button>
        </div>
      </main>
    );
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
