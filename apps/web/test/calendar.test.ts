import type { Lesson } from '@panel/contracts';
import { describe, expect, it } from 'vitest';
import { visibleHours } from '@/features/calendar/CalendarPage';
import { emptyValues, toCreateRequest, validate } from '@/features/calendar/form';

const S = '0190a5e8-0000-7000-8000-000000000001';
const P = '0190a5e8-0000-7000-8000-000000000002';

describe('formularz zajęć', () => {
  it('buduje żądanie serii z formularza', () => {
    const v = {
      ...emptyValues('2026-12-15', '17:00'),
      studentId: S,
      subjectId: P,
      durationMinutes: '90',
      repeat: true,
      interval: '2' as const,
      endType: 'count' as const,
      count: '8',
    };
    expect(validate(v, 'create')).toEqual({});
    expect(toCreateRequest(v)).toMatchObject({
      date: '2026-12-15',
      durationMinutes: 90,
      priceOverrideGr: null,
      repeat: { interval: 2, weekdays: [2], end: { type: 'count', count: 8 } },
    });
  });

  it('pokazuje zrozumiałe błędy przy polach', () => {
    const v = {
      ...emptyValues('2026-12-15'),
      durationMinutes: 'abc',
      manualPrice: true,
      price: 'x',
      repeat: true,
      weekdays: [],
      endType: 'until' as const,
      until: '2026-12-01',
    };
    const e = validate(v, 'create');
    expect(e).toMatchObject({
      studentId: 'Wybierz ucznia.',
      durationMinutes: 'Podaj czas w minutach (15–480).',
      price: 'Podaj cenę, np. 150 albo 150,50.',
      weekdays: 'Wybierz co najmniej jeden dzień.',
      until: 'Data końcowa nie może być wcześniejsza niż pierwsze zajęcia.',
    });
  });

  it('cena ręczna 0 zł jest dozwolona', () => {
    const v = {
      ...emptyValues('2026-12-15'),
      studentId: S,
      subjectId: P,
      manualPrice: true,
      price: '0',
    };
    expect(validate(v, 'create')).toEqual({});
    expect(toCreateRequest(v).priceOverrideGr).toBe(0);
  });
});

describe('godziny w kalendarzu', () => {
  it('8–21, rozszerzane o zajęcia spoza tych godzin', () => {
    expect(visibleHours([])).toEqual({ min: '08:00', max: '21:00' });
    const l = (startTime: string, endTime: string) => ({ startTime, endTime }) as Lesson;
    expect(visibleHours([l('07:30', '08:30'), l('20:30', '21:45')])).toEqual({
      min: '07:00',
      max: '22:00',
    });
  });
});
