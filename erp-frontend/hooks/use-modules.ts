import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import type { ModuleKey } from '@/lib/labels';

export interface ModuleState {
  module: ModuleKey;
  enabled: boolean;
}

export const MODULES_QUERY_KEY = ['me-modules'];

export function useModules() {
  const query = useQuery<ModuleState[]>({
    queryKey: MODULES_QUERY_KEY,
    queryFn: async () => (await api.get('/me/modules')).data,
  });
  const isEnabled = (key: ModuleKey) => !!query.data?.find((m) => m.module === key)?.enabled;
  return { ...query, isEnabled };
}
