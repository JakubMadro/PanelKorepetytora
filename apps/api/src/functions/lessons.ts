import {
  checkLessonRequestSchema,
  createLessonRequestSchema,
  deleteLessonRequestSchema,
  idSchema,
  lessonRangeSchema,
  MAX_RANGE_DAYS,
  setLessonStatusRequestSchema,
  updateLessonRequestSchema,
} from '@panel/contracts';
import { addDays } from '@panel/domain';
import { toLesson, toSeries } from '../calendar/service';
import { HttpError } from '../http/errors';
import { json } from '../http/respond';
import { parseWith, readBody, type RouteContext, type RouteOptions } from '../http/route';
import { getCalendarService } from '../services';

const tenant = (ctx: RouteContext) => ctx.auth!.user.tenantId!;
const idParam = (ctx: RouteContext) => parseWith(idSchema, ctx.req.params.id);

export const lessonRoutes: RouteOptions[] = [
  {
    name: 'lessons-list',
    route: 'lessons',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const q = ctx.req.query;
      const range = parseWith(lessonRangeSchema, {
        from: q.get('from') ?? undefined,
        to: q.get('to') ?? undefined,
        studentId: q.get('studentId') ?? undefined,
      });
      if (addDays(range.from, MAX_RANGE_DAYS) < range.to) {
        throw new HttpError('BAD_REQUEST', `Zakres może mieć najwyżej ${MAX_RANGE_DAYS} dni.`);
      }
      const lessons = await getCalendarService().listLessons(
        tenant(ctx),
        range.from,
        range.to,
        range.studentId,
      );
      return json(200, { lessons: lessons.map(toLesson) });
    },
  },
  {
    name: 'lessons-check',
    route: 'lessons/check',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, checkLessonRequestSchema);
      return json(200, await getCalendarService().check(tenant(ctx), body));
    },
  },
  {
    name: 'lessons-create',
    route: 'lessons',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, createLessonRequestSchema);
      const { lessons, series } = await getCalendarService().create(tenant(ctx), body);
      return json(201, {
        lessons: lessons.map(toLesson),
        series: series ? toSeries(series) : null,
      });
    },
  },
  {
    name: 'lessons-update',
    route: 'lessons/{id}',
    methods: ['PUT'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, updateLessonRequestSchema);
      const lesson = await getCalendarService().update(tenant(ctx), id, body);
      return json(200, { lesson: toLesson(lesson) });
    },
  },
  {
    name: 'lessons-status',
    route: 'lessons/{id}/status',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, setLessonStatusRequestSchema);
      const lesson = await getCalendarService().setStatus(tenant(ctx), id, body);
      return json(200, { lesson: toLesson(lesson) });
    },
  },
  {
    // POST zamiast DELETE: ciało z wersją i zakresem, tak samo chronione przed CSRF.
    name: 'lessons-delete',
    route: 'lessons/{id}/delete',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, deleteLessonRequestSchema);
      return json(
        200,
        await getCalendarService().remove(tenant(ctx), id, body.version, body.scope),
      );
    },
  },
  {
    name: 'series-get',
    route: 'series/{id}',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const series = await getCalendarService().getSeries(tenant(ctx), idParam(ctx));
      return json(200, { series: toSeries(series) });
    },
  },
];
