import type { Dashboard } from '@panel/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Range } from './period';

export function useDashboard(current: Range, previous: Range) {
  const params = new URLSearchParams({
    from: current.from,
    to: current.to,
    prevFrom: previous.from,
    prevTo: previous.to,
  });
  return useQuery({
    // pod kluczem „finance”, żeby każda zmiana rozliczeń i zajęć odświeżała pulpit
    queryKey: ['finance', 'dashboard', params.toString()],
    placeholderData: keepPreviousData,
    queryFn: () => api<Dashboard>('GET', `dashboard?${params}`),
  });
}
