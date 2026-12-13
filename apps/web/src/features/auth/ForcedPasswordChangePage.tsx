import { Navigate, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { FullPageLoader } from '@/app/FullPageLoader';
import { ChangePasswordForm } from './ChangePasswordForm';
import { useMe } from './api';

export function ForcedPasswordChangePage() {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  if (me.isPending) return <FullPageLoader />;
  if (!me.data) return <Navigate to="/logowanie" />;
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-4">
      <div className="flex w-full max-w-md flex-col gap-5 rounded-2xl border border-border bg-surface p-7">
        <h1 className="m-0 text-xl font-semibold">{t('changePassword.title')}</h1>
        {me.data.mustChangePassword && <Alert tone="info">{t('changePassword.forcedInfo')}</Alert>}
        <ChangePasswordForm onDone={() => void navigate({ to: '/' })} />
      </div>
    </main>
  );
}
