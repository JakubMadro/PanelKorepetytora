import type {
  CheckLessonRequest,
  CreateLessonRequest,
  EditScope,
  Lesson,
  LessonCheckResult,
  Series,
  SetLessonStatusRequest,
  UpdateLessonRequest,
} from '@panel/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const keys = {
  all: ['lessons'] as const,
  range: (from: string, to: string, studentId?: string) =>
    ['lessons', from, to, studentId ?? null] as const,
  series: (id: string) => ['series', id] as const,
};

export function useLessons(from: string | null, to: string | null, studentId?: string) {
  return useQuery({
    queryKey: keys.range(from ?? '', to ?? '', studentId),
    enabled: Boolean(from && to),
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const params = new URLSearchParams({ from: from!, to: to! });
      if (studentId) params.set('studentId', studentId);
      return (await api<{ lessons: Lesson[] }>('GET', `lessons?${params}`)).lessons;
    },
  });
}

export function useSeries(id: string | null) {
  return useQuery({
    queryKey: keys.series(id ?? ''),
    enabled: Boolean(id),
    queryFn: async () => (await api<{ series: Series }>('GET', `series/${id}`)).series,
  });
}

export function checkLesson(req: CheckLessonRequest) {
  return api<LessonCheckResult>('POST', 'lessons/check', req);
}

/** Każda zmiana zajęć odświeża wszystkie widoki kalendarza (zakresy się nakładają). */
function useLessonMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: keys.all });
      await qc.invalidateQueries({ queryKey: ['series'] });
      // status zajęć tworzy albo unieważnia należność
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
  });
}

export function useCreateLesson() {
  return useLessonMutation((req: CreateLessonRequest) =>
    api<{ lessons: Lesson[]; series: Series | null }>('POST', 'lessons', req),
  );
}

export function useUpdateLesson() {
  return useLessonMutation(
    async ({ id, req }: { id: string; req: UpdateLessonRequest }) =>
      (await api<{ lesson: Lesson }>('PUT', `lessons/${id}`, req)).lesson,
  );
}

export function useSetLessonStatus() {
  return useLessonMutation(
    async ({ id, req }: { id: string; req: SetLessonStatusRequest }) =>
      (await api<{ lesson: Lesson }>('POST', `lessons/${id}/status`, req)).lesson,
  );
}

export function useDeleteLesson() {
  return useLessonMutation(
    ({ id, version, scope }: { id: string; version: string; scope: EditScope }) =>
      api<{ deleted: number }>('POST', `lessons/${id}/delete`, { version, scope }),
  );
}
