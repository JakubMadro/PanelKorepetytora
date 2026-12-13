import type { ReportData } from '@panel/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export function useReport(year: number) {
  return useQuery({
    // pod „finance”, żeby zmiany rozliczeń i statusów zajęć odświeżały raport
    queryKey: ['finance', 'report', year],
    placeholderData: keepPreviousData,
    queryFn: () => api<ReportData>('GET', `reports?year=${year}`),
  });
}
