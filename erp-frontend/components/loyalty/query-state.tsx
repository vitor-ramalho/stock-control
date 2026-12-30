import { ModuleOff } from '@/components/loyalty/module-off';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { isModuleDisabled } from '@/hooks/use-loyalty';

/** Loading / error rows shared by every panel fetch. */
export function QueryState({ query }: { query: { isError: boolean; error: unknown; refetch: () => unknown } }) {
  if (!query.isError) return <PageLoading />;
  if (isModuleDisabled(query.error)) return <ModuleOff />;
  return <ErrorState message="Não foi possível carregar." retry={() => query.refetch()} />;
}
