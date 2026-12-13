import {
  createLessonRequestSchema,
  createPaymentRequestSchema,
  studentInputSchema,
  type PaymentMethod,
} from '@panel/contracts';
import { addDays, isoWeekday, todayLocal } from '@panel/domain';
import type { CalendarService } from '../calendar/service';
import type { FinanceService } from '../finance/service';
import type { StudentsService } from '../students/service';

/**
 * Dane demonstracyjne (docs/ETAP1, 9): kilku uczniów z zajęciami z ostatnich 10 tygodni
 * i na przyszłość, z płatnościami, przedpłatą, zaległością i odwołaniami. Wszystko powstaje
 * przez zwykłe serwisy, więc należności i rozliczenia są takie same jak przy prawdziwych danych.
 */

interface DemoStudent {
  firstName: string;
  lastName: string;
  phone: string | null;
  rates: { subject: string; rateZl: number; minutes: 45 | 60 | 90 }[];
  /** Zajęcia cotygodniowe: dni ISO (1 = poniedziałek). */
  weekly?: { subject: string; weekdays: number[]; time: string };
  /** Pojedyncze zajęcia: przesunięcie w dniach od dziś. */
  single?: { subject: string; days: number; time: string }[];
  /** monthly: za każdy miesiąc; late: ostatni miesiąc w połowie; prepaid: także z góry. */
  payment: 'monthly' | 'late' | 'prepaid';
  method: PaymentMethod;
}

const SUBJECTS = [
  { name: 'Chemia', color: '#2563EB' },
  { name: 'Biologia', color: '#16A34A' },
  { name: 'Matematyka', color: '#D97706' },
];

const STUDENTS: DemoStudent[] = [
  {
    firstName: 'Ola',
    lastName: 'Nowak',
    phone: '600 100 200',
    rates: [
      { subject: 'Chemia', rateZl: 200, minutes: 60 },
      { subject: 'Biologia', rateZl: 180, minutes: 60 },
    ],
    weekly: { subject: 'Chemia', weekdays: [2], time: '16:00' },
    payment: 'prepaid',
    method: 'blik',
  },
  {
    firstName: 'Kacper',
    lastName: 'Wiśniewski',
    phone: null,
    rates: [{ subject: 'Matematyka', rateZl: 150, minutes: 90 }],
    weekly: { subject: 'Matematyka', weekdays: [1, 4], time: '17:30' },
    payment: 'late',
    method: 'cash',
  },
  {
    firstName: 'Zuzanna',
    lastName: 'Kamińska',
    phone: '501 222 333',
    rates: [{ subject: 'Biologia', rateZl: 180, minutes: 60 }],
    weekly: { subject: 'Biologia', weekdays: [3], time: '15:00' },
    payment: 'monthly',
    method: 'transfer',
  },
  {
    firstName: 'Michał',
    lastName: 'Lewandowski',
    phone: null,
    rates: [{ subject: 'Chemia', rateZl: 220, minutes: 90 }],
    weekly: { subject: 'Chemia', weekdays: [5], time: '16:30' },
    payment: 'monthly',
    method: 'blik',
  },
  {
    firstName: 'Julia',
    lastName: 'Zielińska',
    phone: null,
    rates: [{ subject: 'Matematyka', rateZl: 160, minutes: 60 }],
    single: [
      { subject: 'Matematyka', days: -40, time: '18:00' },
      { subject: 'Matematyka', days: -19, time: '18:00' },
      { subject: 'Matematyka', days: 6, time: '18:00' },
    ],
    payment: 'monthly',
    method: 'cash',
  },
];

/** Ile dni wstecz zaczynają się zajęcia demo. */
const WEEKS_BACK = 10;
/** Ostatnie zajęcia z tylu dni zostają nieoznaczone (widać je na pulpicie „do oznaczenia”). */
const LEAVE_UNMARKED_DAYS = 3;
const PREPAYMENT_LESSONS = 4;

export interface DemoDeps {
  students: StudentsService;
  calendar: CalendarService;
  finance: FinanceService;
  now: () => Date;
}

function firstOnOrAfter(date: string, weekdays: number[]): string {
  let d = date;
  while (!weekdays.includes(isoWeekday(d))) d = addDays(d, 1);
  return d;
}

export async function seedDemo(tenantId: string, deps: DemoDeps): Promise<void> {
  const now = deps.now();
  const today = todayLocal(now);
  const start = addDays(today, -WEEKS_BACK * 7);

  const subjectId = new Map<string, string>();
  for (const s of SUBJECTS) {
    const doc = await deps.students.createSubject(tenantId, s);
    subjectId.set(s.name, doc.id);
  }
  const sid = (name: string) => subjectId.get(name)!;

  const created: { def: DemoStudent; id: string }[] = [];
  for (const def of STUDENTS) {
    const input = studentInputSchema.parse({
      firstName: def.firstName,
      lastName: def.lastName,
      phone: def.phone,
      subjectRates: def.rates.map((r) => ({
        subjectId: sid(r.subject),
        hourlyRateGr: r.rateZl * 100,
        defaultLessonMinutes: r.minutes,
      })),
      startDate: start,
    });
    const doc = await deps.students.createStudent(tenantId, input);
    created.push({ def, id: doc.id });

    const minutesFor = (subject: string) => def.rates.find((r) => r.subject === subject)!.minutes;
    if (def.weekly) {
      const w = def.weekly;
      await deps.calendar.create(
        tenantId,
        createLessonRequestSchema.parse({
          studentId: doc.id,
          subjectId: sid(w.subject),
          date: firstOnOrAfter(start, w.weekdays),
          startTime: w.time,
          durationMinutes: minutesFor(w.subject),
          repeat: { interval: 1, weekdays: w.weekdays, end: { type: 'none' } },
          ignoreConflicts: true,
        }),
      );
    }
    for (const one of def.single ?? []) {
      await deps.calendar.create(
        tenantId,
        createLessonRequestSchema.parse({
          studentId: doc.id,
          subjectId: sid(one.subject),
          date: addDays(today, one.days),
          startTime: one.time,
          durationMinutes: minutesFor(one.subject),
          ignoreConflicts: true,
        }),
      );
    }
  }

  // Statusy minionych zajęć: większość przeprowadzona, czasem odwołanie lub nieobecność.
  const markUntil = addDays(today, -LEAVE_UNMARKED_DAYS);
  const past = await deps.calendar.listLessons(tenantId, start, markUntil);
  let i = 0;
  for (const lesson of past) {
    if (lesson.startsAt > now.toISOString()) continue;
    i++;
    const req =
      i % 11 === 0
        ? {
            status: 'cancelled' as const,
            billing: { billable: false as const },
            cancelledBy: 'student' as const,
            statusNote: 'Choroba',
          }
        : i % 17 === 0
          ? {
              status: 'no_show' as const,
              billing: { billable: true as const, amountGr: lesson.priceGr },
              cancelledBy: null,
              statusNote: 'Nie przyszedł, bez uprzedzenia',
            }
          : { status: 'completed' as const, billing: null, cancelledBy: null, statusNote: null };
    await deps.calendar.setStatus(tenantId, lesson.id, { version: lesson._etag!, ...req });
  }

  // Płatności: za każdy zakończony miesiąc, 5. dnia następnego (FIFO jak w aplikacji).
  const currentMonth = today.slice(0, 7);
  for (const { def, id } of created) {
    const charges = await deps.finance.listCharges(tenantId, { studentId: id });
    const byMonth = new Map<string, number>();
    for (const c of charges) {
      if (c.voidedAt) continue;
      const m = c.accrualDate.slice(0, 7);
      byMonth.set(m, (byMonth.get(m) ?? 0) + c.amountGr);
    }
    const months = [...byMonth.keys()].filter((m) => m < currentMonth).sort();
    for (const [idx, m] of months.entries()) {
      // „late”: ostatni zakończony miesiąc zapłacony tylko w połowie (zaległość, częściowa wpłata)
      const partial = def.payment === 'late' && idx === months.length - 1;
      const full = byMonth.get(m)!;
      const receivedOn = addDays(`${m}-01`, 35).slice(0, 8) + '05';
      await deps.finance.createPayment(
        tenantId,
        createPaymentRequestSchema.parse({
          studentId: id,
          amountGr: partial ? Math.round(full / 2 / 10_000) * 10_000 : full,
          receivedOn: receivedOn > today ? today : receivedOn,
          method: def.method,
        }),
      );
    }
    if (def.payment === 'prepaid') {
      const thisMonth = byMonth.get(currentMonth) ?? 0;
      const rate = def.rates[0]!;
      await deps.finance.createPayment(
        tenantId,
        createPaymentRequestSchema.parse({
          studentId: id,
          amountGr: thisMonth + PREPAYMENT_LESSONS * rate.rateZl * 100,
          receivedOn: addDays(today, -LEAVE_UNMARKED_DAYS - 1),
          method: def.method,
          note: `Z góry za ${PREPAYMENT_LESSONS} zajęcia`,
        }),
      );
    }
  }
}
