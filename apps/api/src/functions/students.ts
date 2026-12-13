import {
  anonymizeStudentRequestSchema,
  idSchema,
  studentInputSchema,
  studentListFilterSchema,
  subjectInputSchema,
  updateStudentRequestSchema,
  updateSubjectRequestSchema,
} from '@panel/contracts';
import { json } from '../http/respond';
import { parseWith, readBody, type RouteContext, type RouteOptions } from '../http/route';
import { getStudentsService } from '../services';
import { toStudent, toSubject } from '../students/service';

/** Najemca zawsze z sesji, nigdy z żądania. */
const tenant = (ctx: RouteContext) => ctx.auth!.user.tenantId!;
const idParam = (ctx: RouteContext) => parseWith(idSchema, ctx.req.params.id);

export const studentRoutes: RouteOptions[] = [
  {
    name: 'subjects-list',
    route: 'subjects',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const subjects = await getStudentsService().listSubjects(tenant(ctx));
      return json(200, { subjects: subjects.map(toSubject) });
    },
  },
  {
    name: 'subjects-create',
    route: 'subjects',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, subjectInputSchema);
      const subject = await getStudentsService().createSubject(tenant(ctx), body);
      return json(201, { subject: toSubject(subject) });
    },
  },
  {
    name: 'subjects-update',
    route: 'subjects/{id}',
    methods: ['PUT'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, updateSubjectRequestSchema);
      const subject = await getStudentsService().updateSubject(
        tenant(ctx),
        id,
        body.version,
        body.subject,
      );
      return json(200, { subject: toSubject(subject) });
    },
  },
  {
    name: 'students-list',
    route: 'students',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const { view } = parseWith(studentListFilterSchema, {
        view: ctx.req.query.get('view') ?? undefined,
      });
      const students = await getStudentsService().listStudents(tenant(ctx), view);
      return json(200, { students: students.map(toStudent) });
    },
  },
  {
    name: 'students-create',
    route: 'students',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, studentInputSchema);
      const student = await getStudentsService().createStudent(tenant(ctx), body);
      return json(201, { student: toStudent(student) });
    },
  },
  {
    name: 'students-get',
    route: 'students/{id}',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const student = await getStudentsService().getStudent(tenant(ctx), idParam(ctx));
      return json(200, { student: toStudent(student) });
    },
  },
  {
    name: 'students-update',
    route: 'students/{id}',
    methods: ['PUT'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, updateStudentRequestSchema);
      const student = await getStudentsService().updateStudent(
        tenant(ctx),
        id,
        body.version,
        body.student,
      );
      return json(200, { student: toStudent(student) });
    },
  },
  {
    name: 'students-archive',
    route: 'students/{id}/archive',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const student = await getStudentsService().setArchived(tenant(ctx), idParam(ctx), true);
      return json(200, { student: toStudent(student) });
    },
  },
  {
    name: 'students-restore',
    route: 'students/{id}/restore',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const student = await getStudentsService().setArchived(tenant(ctx), idParam(ctx), false);
      return json(200, { student: toStudent(student) });
    },
  },
  {
    name: 'students-anonymize',
    route: 'students/{id}/anonymize',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, anonymizeStudentRequestSchema);
      const student = await getStudentsService().anonymize(tenant(ctx), id, body.confirmFirstName);
      return json(200, { student: toStudent(student) });
    },
  },
];
