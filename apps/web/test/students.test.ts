import type { Student } from '@panel/contracts';
import { describe, expect, it } from 'vitest';
import { groszeToInput, studentFormSchema, toFormValues } from '@/features/students/form';
import { matchesSearch } from '@/features/students/StudentsPage';
import { nextSubjectColor } from '@/features/students/SubjectQuickAdd';

const BIO = '0190a5e8-0000-7000-8000-000000000001';
const CHEM = '0190a5e8-0000-7000-8000-000000000002';

const student: Student = {
  id: 'x',
  firstName: 'Zośka',
  lastName: 'Łukasiewicz',
  phone: '+48 600 100 200',
  email: 'zosia@example.pl',
  subjectRates: [{ subjectId: BIO, hourlyRateGr: 18050, defaultLessonMinutes: 90 }],
  defaultSubjectId: BIO,
  preferredSlots: [{ weekday: 2, from: '16:00', to: '17:30' }],
  startDate: '2026-09-01',
  status: 'active',
  notes: null,
  rateHistory: [],
  archivedAt: null,
  anonymizedAt: null,
  createdAt: '',
  updatedAt: '',
  version: '"1"',
};

describe('formularz ucznia', () => {
  it('zamienia tekst z pól na dane API (stawka w groszach, minuty i dzień jako liczby)', () => {
    const values = toFormValues(student);
    expect(values.subjectRates[0]!.hourlyRateGr).toBe('180,50');
    const parsed = studentFormSchema.parse(values);
    expect(parsed.subjectRates).toEqual(student.subjectRates);
    expect(parsed.preferredSlots).toEqual(student.preferredSlots);
    expect(parsed.notes).toBeNull();
  });

  it('pokazuje błędy przy polach, w tym błędną stawkę', () => {
    const values = toFormValues();
    values.subjectRates = [{ subjectId: '', hourlyRateGr: '18o', defaultLessonMinutes: '60' }];
    const r = studentFormSchema.safeParse(values);
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path.join('.'));
    expect(paths).not.toContain('defaultSubjectId');
    expect(paths).toEqual(
      expect.arrayContaining([
        'firstName',
        'subjectRates.0.subjectId',
        'subjectRates.0.hourlyRateGr',
      ]),
    );
  });

  it('usunięty przedmiot przestaje być domyślnym', () => {
    const values = toFormValues(student);
    values.subjectRates = [{ subjectId: CHEM, hourlyRateGr: '220', defaultLessonMinutes: '60' }];
    expect(studentFormSchema.parse(values).defaultSubjectId).toBeNull();
  });

  it('formatuje grosze do pola', () => {
    expect(groszeToInput(18000)).toBe('180');
    expect(groszeToInput(18005)).toBe('180,05');
  });
});

describe('wyszukiwanie uczniów', () => {
  it('ignoruje wielkość liter i polskie znaki, szuka po telefonie', () => {
    expect(matchesSearch(student, 'zoska')).toBe(true);
    expect(matchesSearch(student, 'lukas zo')).toBe(true);
    expect(matchesSearch(student, '600100')).toBe(true);
    expect(matchesSearch(student, 'example.pl')).toBe(true);
    expect(matchesSearch(student, 'kasia')).toBe(false);
    expect(matchesSearch(student, '')).toBe(true);
  });
});

describe('kolory przedmiotów', () => {
  it('wybiera pierwszy nieużywany kolor z palety', () => {
    expect(nextSubjectColor([])).toBe('#4F46E5');
    expect(nextSubjectColor([{ color: '#4f46e5' } as never])).toBe('#0D9488');
  });
});
