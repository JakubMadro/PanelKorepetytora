import type { CalendarFeedCreated, CalendarFeedStatus } from '@panel/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const KEY = ['calendar-feed'] as const;

export function useCalendarFeed() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await api<{ status: CalendarFeedStatus }>('GET', 'calendar-feed')).status,
  });
}

function useFeedMutation<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  statusOf: (r: TResult) => CalendarFeedStatus,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => qc.setQueryData(KEY, statusOf(r)),
  });
}

export const useGenerateFeed = () =>
  useFeedMutation(
    () => api<CalendarFeedCreated>('POST', 'calendar-feed'),
    (r) => r.status,
  );

/** Przełączniki zmieniają się od razu; przy błędzie wracają do poprzedniego stanu. */
export function useFeedOptions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { version: string; fullName: boolean; notes: boolean }) =>
      api<{ status: CalendarFeedStatus }>('POST', 'calendar-feed/options', body),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: KEY });
      const previous = qc.getQueryData<CalendarFeedStatus>(KEY);
      if (previous) {
        qc.setQueryData<CalendarFeedStatus>(KEY, {
          ...previous,
          fullName: body.fullName,
          notes: body.notes,
        });
      }
      return { previous };
    },
    onError: (_err, _body, context) => {
      if (context?.previous) qc.setQueryData(KEY, context.previous);
    },
    onSuccess: (r) => qc.setQueryData(KEY, r.status),
  });
}

export const useDisableFeed = () =>
  useFeedMutation(
    () => api<{ status: CalendarFeedStatus }>('POST', 'calendar-feed/disable', {}),
    (r) => r.status,
  );

/** Adresy kalendarza dla tokenu: webcal:// otwiera subskrypcję wprost na iPhonie. */
export function feedUrls(token: string, host = window.location.host) {
  const path = `${host}/api/calendar/${token}.ics`;
  return { https: `https://${path}`, webcal: `webcal://${path}` };
}
