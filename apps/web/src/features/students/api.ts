import type { Student, StudentInput, Subject, SubjectInput } from '@panel/contracts';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type StudentView = 'active' | 'inactive' | 'archived' | 'all';

const keys = {
  subjects: ['subjects'] as const,
  students: ['students'] as const,
  list: (view: StudentView) => ['students', 'list', view] as const,
  one: (id: string) => ['students', 'one', id] as const,
};

export function useSubjects() {
  return useQuery({
    queryKey: keys.subjects,
    queryFn: async () => (await api<{ subjects: Subject[] }>('GET', 'subjects')).subjects,
  });
}

export function useCreateSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SubjectInput) =>
      (await api<{ subject: Subject }>('POST', 'subjects', input)).subject,
    onSuccess: (subject) => {
      // od razu na liście (formularz ucznia wybiera nowy przedmiot), potem odświeżenie
      qc.setQueryData<Subject[]>(keys.subjects, (list) => (list ? [...list, subject] : [subject]));
      return qc.invalidateQueries({ queryKey: keys.subjects });
    },
  });
}

export function useUpdateSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (s: Subject) =>
      (
        await api<{ subject: Subject }>('PUT', `subjects/${s.id}`, {
          version: s.version,
          subject: { name: s.name, color: s.color, archived: s.archived },
        })
      ).subject,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.subjects }),
  });
}

export function useStudents(view: StudentView) {
  return useQuery({
    queryKey: keys.list(view),
    queryFn: async () =>
      (await api<{ students: Student[] }>('GET', `students?view=${view}`)).students,
  });
}

export function useStudent(id: string) {
  return useQuery({
    queryKey: keys.one(id),
    queryFn: async () => (await api<{ student: Student }>('GET', `students/${id}`)).student,
  });
}

/** Po zmianie ucznia: świeży wpis w pamięci podręcznej i odświeżenie list. */
function storeStudent(qc: QueryClient, student: Student) {
  qc.setQueryData(keys.one(student.id), student);
  return qc.invalidateQueries({ queryKey: [...keys.students, 'list'] });
}

export function useCreateStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: StudentInput) =>
      (await api<{ student: Student }>('POST', 'students', input)).student,
    onSuccess: (s) => storeStudent(qc, s),
  });
}

export function useUpdateStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      version,
      input,
    }: {
      id: string;
      version: string;
      input: StudentInput;
    }) =>
      (await api<{ student: Student }>('PUT', `students/${id}`, { version, student: input }))
        .student,
    onSuccess: (s) => storeStudent(qc, s),
  });
}

export function useSetArchived() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, archived }: { id: string; archived: boolean }) =>
      (
        await api<{ student: Student }>(
          'POST',
          `students/${id}/${archived ? 'archive' : 'restore'}`,
        )
      ).student,
    onSuccess: (s) => storeStudent(qc, s),
  });
}

export function useAnonymize() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, confirmFirstName }: { id: string; confirmFirstName: string }) =>
      (await api<{ student: Student }>('POST', `students/${id}/anonymize`, { confirmFirstName }))
        .student,
    onSuccess: (s) => storeStudent(qc, s),
  });
}
