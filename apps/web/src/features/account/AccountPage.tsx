import { Monitor } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { ChangePasswordForm } from '@/features/auth/ChangePasswordForm';
import { useMe, useRevokeOtherSessions, useSessions } from '@/features/auth/api';
import { describeUserAgent, formatInstant } from '@/lib/format';

export function AccountPage() {
  const { t } = useTranslation();
  const me = useMe();
  const sessions = useSessions();
  const revoke = useRevokeOtherSessions();
  const [revoked, setRevoked] = useState<number | null>(null);
  const user = me.data;
  if (!user) return null;
  const others = (sessions.data ?? []).filter((s) => !s.current).length;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('account.title')}</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t('account.profile')}</CardTitle>
          <dl className="m-0 grid grid-cols-[120px_1fr] gap-y-2 text-sm">
            <dt className="text-muted">{t('account.login')}</dt>
            <dd className="m-0 font-medium">{user.login}</dd>
            <dt className="text-muted">{t('account.role')}</dt>
            <dd className="m-0">{t(`account.roles.${user.role}`)}</dd>
          </dl>
          <CardTitle className="mt-2">{t('account.password')}</CardTitle>
          <ChangePasswordForm />
        </Card>
        <Card>
          <CardTitle>{t('account.sessions')}</CardTitle>
          <p className="m-0 text-sm text-muted">{t('account.sessionsInfo')}</p>
          {revoked !== null && <Alert tone="ok">{t('account.revoked', { count: revoked })}</Alert>}
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {(sessions.data ?? []).map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-3 rounded-lg border border-border p-3"
              >
                <Monitor size={18} className="shrink-0 text-muted" aria-hidden />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    {describeUserAgent(s.userAgent) ?? t('account.unknownDevice')}
                  </span>
                  <span className="text-xs text-muted">
                    {t('account.lastSeen')}: {formatInstant(s.lastSeenAt)}
                  </span>
                </div>
                {s.current && <Badge tone="accent">{t('account.thisDevice')}</Badge>}
              </li>
            ))}
          </ul>
          {others > 0 ? (
            <Button
              variant="danger"
              className="self-start"
              disabled={revoke.isPending}
              onClick={async () => setRevoked((await revoke.mutateAsync()).revoked)}
            >
              {t('account.revokeOthers')}
            </Button>
          ) : (
            sessions.isSuccess && (
              <p className="m-0 text-sm text-muted">{t('account.noOtherSessions')}</p>
            )
          )}
        </Card>
      </div>
    </div>
  );
}
