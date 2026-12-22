'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { ReactNode, useEffect, useState } from 'react';
import { MODULE_DISABLED_EVENT } from '@/lib/api';
import { MODULES_QUERY_KEY } from '@/hooks/use-modules';
import { Toaster } from 'sonner';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            retry: 1,
            refetchOnWindowFocus: false,
          },
          mutations: {
            retry: false,
          },
        },
      })
  );

  useEffect(() => {
    const onDisabled = () => queryClient.invalidateQueries({ queryKey: MODULES_QUERY_KEY });
    window.addEventListener(MODULE_DISABLED_EVENT, onDisabled);
    return () => window.removeEventListener(MODULE_DISABLED_EVENT, onDisabled);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster />
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
