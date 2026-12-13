import {
  createChargeRequestSchema,
  createPaymentRequestSchema,
  createRefundRequestSchema,
  financeRangeSchema,
  idSchema,
  isoDateSchema,
  setAllocationsRequestSchema,
  voidRequestSchema,
} from '@panel/contracts';
import { z } from 'zod';
import { toCharge, toPayment, toRefund } from '../finance/service';
import { json } from '../http/respond';
import { parseWith, readBody, type RouteContext, type RouteOptions } from '../http/route';
import { getFinanceService } from '../services';

const tenant = (ctx: RouteContext) => ctx.auth!.user.tenantId!;
const idParam = (ctx: RouteContext) => parseWith(idSchema, ctx.req.params.id);
const range = (ctx: RouteContext) =>
  parseWith(financeRangeSchema, {
    from: ctx.req.query.get('from') ?? undefined,
    to: ctx.req.query.get('to') ?? undefined,
    studentId: ctx.req.query.get('studentId') ?? undefined,
  });

const summaryQuery = z
  .object({ from: isoDateSchema, to: isoDateSchema })
  .refine((v) => v.from <= v.to, { message: 'Niepoprawny zakres dat.', path: ['to'] });

export const financeRoutes: RouteOptions[] = [
  {
    name: 'finance-summary',
    route: 'finance/summary',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const q = parseWith(summaryQuery, {
        from: ctx.req.query.get('from') ?? undefined,
        to: ctx.req.query.get('to') ?? undefined,
      });
      return json(200, await getFinanceService().summary(tenant(ctx), q.from, q.to));
    },
  },
  {
    name: 'finance-consistency',
    route: 'finance/consistency',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => json(200, await getFinanceService().consistency(tenant(ctx))),
  },
  {
    name: 'charges-list',
    route: 'charges',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const charges = await getFinanceService().listCharges(tenant(ctx), range(ctx));
      return json(200, { charges: charges.map(toCharge) });
    },
  },
  {
    name: 'charges-create',
    route: 'charges',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, createChargeRequestSchema);
      return json(201, {
        charge: toCharge(await getFinanceService().createCharge(tenant(ctx), body)),
      });
    },
  },
  {
    name: 'charges-void',
    route: 'charges/{id}/void',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, voidRequestSchema);
      const charge = await getFinanceService().voidCharge(
        tenant(ctx),
        id,
        body.version,
        body.reason,
      );
      return json(200, { charge: toCharge(charge) });
    },
  },
  {
    name: 'payments-list',
    route: 'payments',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const { payments, refunds } = await getFinanceService().listPayments(tenant(ctx), range(ctx));
      return json(200, { payments: payments.map(toPayment), refunds: refunds.map(toRefund) });
    },
  },
  {
    name: 'payments-create',
    route: 'payments',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, createPaymentRequestSchema);
      return json(201, {
        payment: toPayment(await getFinanceService().createPayment(tenant(ctx), body)),
      });
    },
  },
  {
    name: 'payments-allocations',
    route: 'payments/{id}/allocations',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, setAllocationsRequestSchema);
      const p = await getFinanceService().setAllocations(
        tenant(ctx),
        id,
        body.version,
        body.allocations,
      );
      return json(200, { payment: toPayment(p) });
    },
  },
  {
    name: 'payments-void',
    route: 'payments/{id}/void',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, voidRequestSchema);
      const p = await getFinanceService().voidPayment(tenant(ctx), id, body.version, body.reason);
      return json(200, { payment: toPayment(p) });
    },
  },
  {
    name: 'refunds-create',
    route: 'refunds',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, createRefundRequestSchema);
      return json(201, {
        refund: toRefund(await getFinanceService().createRefund(tenant(ctx), body)),
      });
    },
  },
  {
    name: 'refunds-void',
    route: 'refunds/{id}/void',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const id = idParam(ctx);
      const body = await readBody(ctx.req, voidRequestSchema);
      return json(200, {
        refund: toRefund(await getFinanceService().voidRefund(tenant(ctx), id, body.version)),
      });
    },
  },
];
