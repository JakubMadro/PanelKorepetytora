import type { DataExport, DemoStatus, WipeDataRequest } from '@panel/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const DEMO_KEY = ['data', 'demo'] as const;

export const fetchExport = () => api<DataExport>('GET', 'data/export');

export function useDemoStatus() {
  return useQuery({
    queryKey: DEMO_KEY,
    queryFn: async () => (await api<{ status: DemoStatus }>('GET', 'data/demo')).status,
  });
}

/** Po zmianie danych hurtem odświeżamy wszystko (uczniowie, kalendarz, finanse). */
function useBulkMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => qc.invalidateQueries(),
  });
}

export const useLoadDemo = () =>
  useBulkMutation(() => api<{ status: DemoStatus }>('POST', 'data/demo'));

export const useRemoveDemo = () =>
  useBulkMutation(() => api<{ status: DemoStatus }>('POST', 'data/demo/remove'));

export const useWipeData = () =>
  useBulkMutation((body: WipeDataRequest) => api<{ ok: true }>('POST', 'data/wipe', body));
