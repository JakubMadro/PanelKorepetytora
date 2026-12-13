import {
  createUserRequestSchema,
  deleteUserRequestSchema,
  loginSchema,
  resetPasswordRequestSchema,
  setUserStatusRequestSchema,
} from '@panel/contracts';
import { toPublicUser } from '../auth/service';
import { json } from '../http/respond';
import { parseWith, readBody, type RouteOptions } from '../http/route';
import { getAuthService, getTenantDataService } from '../services';

export const adminRoutes: RouteOptions[] = [
  {
    name: 'admin-users-list',
    route: 'admin/users',
    methods: ['GET'],
    access: 'admin',
    handler: async () => {
      const users = await getAuthService().listUsers();
      return json(200, { users: users.map(toPublicUser) });
    },
  },
  {
    name: 'admin-users-create',
    route: 'admin/users',
    methods: ['POST'],
    access: 'admin',
    handler: async ({ req }) => {
      const body = await readBody(req, createUserRequestSchema);
      const user = await getAuthService().createUser(body);
      return json(201, { user: toPublicUser(user) });
    },
  },
  {
    name: 'admin-users-reset-password',
    route: 'admin/users/{login}/reset-password',
    methods: ['POST'],
    access: 'admin',
    handler: async ({ req }) => {
      const login = parseWith(loginSchema, req.params.login);
      const body = await readBody(req, resetPasswordRequestSchema);
      const user = await getAuthService().resetPassword(login, body.temporaryPassword);
      return json(200, { user: toPublicUser(user) });
    },
  },
  {
    name: 'admin-users-status',
    route: 'admin/users/{login}/status',
    methods: ['POST'],
    access: 'admin',
    handler: async ({ req, auth }) => {
      const login = parseWith(loginSchema, req.params.login);
      const body = await readBody(req, setUserStatusRequestSchema);
      const user = await getAuthService().setStatus(auth!.user, login, body.status);
      return json(200, { user: toPublicUser(user) });
    },
  },
  {
    // Trwałe usunięcie konta wraz ze wszystkimi danymi korepetytora (RODO).
    name: 'admin-users-delete',
    route: 'admin/users/{login}/delete',
    methods: ['POST'],
    access: 'admin',
    handler: async ({ req, auth }) => {
      const login = parseWith(loginSchema, req.params.login);
      const body = await readBody(req, deleteUserRequestSchema);
      const service = getAuthService();
      const user = await service.assertDeletable(auth!.user, login, body.confirmLogin);
      if (user.tenantId) await getTenantDataService().wipe(user.tenantId);
      await service.deleteUser(login);
      return json(200, { ok: true });
    },
  },
];
