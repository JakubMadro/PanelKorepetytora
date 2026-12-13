import { changePasswordRequestSchema, loginRequestSchema } from '@panel/contracts';
import { getConfig } from '../config';
import { toPublicUser } from '../auth/service';
import { clearSessionCookie, sessionCookie } from '../auth/tokens';
import { json, noContent } from '../http/respond';
import { readBody, type RouteOptions } from '../http/route';
import { getAuthService } from '../services';

export const authRoutes: RouteOptions[] = [
  {
    name: 'auth-login',
    route: 'auth/login',
    methods: ['POST'],
    access: 'public',
    handler: async ({ req, ip, userAgent }) => {
      const body = await readBody(req, loginRequestSchema);
      const { token, user } = await getAuthService().login(body.login, body.password, {
        ip,
        userAgent,
      });
      return json(
        200,
        { user: toPublicUser(user) },
        { cookies: [sessionCookie(token, getConfig())] },
      );
    },
  },
  {
    name: 'auth-logout',
    route: 'auth/logout',
    methods: ['POST'],
    access: 'user',
    allowPendingPasswordChange: true,
    handler: async ({ auth }) => {
      await getAuthService().logout(auth!.tokenHash);
      return noContent({ cookies: [clearSessionCookie(getConfig())] });
    },
  },
  {
    name: 'auth-me',
    route: 'auth/me',
    methods: ['GET'],
    access: 'user',
    allowPendingPasswordChange: true,
    handler: async ({ auth }) => json(200, { user: toPublicUser(auth!.user) }),
  },
  {
    name: 'auth-change-password',
    route: 'auth/change-password',
    methods: ['POST'],
    access: 'user',
    allowPendingPasswordChange: true,
    handler: async ({ req, auth }) => {
      const body = await readBody(req, changePasswordRequestSchema);
      const token = await getAuthService().changePassword(
        auth!,
        body.currentPassword,
        body.newPassword,
      );
      return noContent({ cookies: [sessionCookie(token, getConfig())] });
    },
  },
  {
    name: 'auth-sessions',
    route: 'auth/sessions',
    methods: ['GET'],
    access: 'user',
    handler: async ({ auth }) =>
      json(200, { sessions: await getAuthService().listSessions(auth!) }),
  },
  {
    name: 'auth-sessions-revoke-others',
    route: 'auth/sessions/revoke-others',
    methods: ['POST'],
    access: 'user',
    handler: async ({ auth }) =>
      json(200, { revoked: await getAuthService().revokeOtherSessions(auth!) }),
  },
];
