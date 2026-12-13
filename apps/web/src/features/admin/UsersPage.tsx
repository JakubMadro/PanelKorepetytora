import { zodResolver } from '@hookform/resolvers/zod';
import {
  createUserRequestSchema,
  newPasswordSchema,
  type CreateUserRequest,
  type PublicUser,
} from '@panel/contracts';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SidePanel } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useMe } from '@/features/auth/api';
import { ApiRequestError } from '@/lib/api';
import { applyApiErrors } from '@/lib/forms';
import { formatInstant } from '@/lib/format';
import {
  generateTemporaryPassword,
  useCreateUser,
  useDeleteUser,
  useResetPassword,
  useSetUserStatus,
  useUsers,
} from './api';

export function UsersPage() {
  const { t } = useTranslation();
  const users = useUsers();
  const me = useMe();
  const setStatus = useSetUserStatus();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<PublicUser | null>(null);
  const [deleting, setDeleting] = useState<PublicUser | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('users.title')}</h1>
        <Button variant="primary" onClick={() => setCreating(true)}>
          {t('users.add')}
        </Button>
      </div>
      <p className="m-0 max-w-2xl text-sm text-muted">{t('users.info')}</p>
      {notice && <Alert tone="ok">{notice}</Alert>}
      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th
                  scope="col"
                  className="border-b border-border bg-surface-2 px-4 py-2.5 font-medium"
                >
                  {t('users.login')}
                </th>
                <th
                  scope="col"
                  className="border-b border-border bg-surface-2 px-4 py-2.5 font-medium"
                >
                  {t('users.role')}
                </th>
                <th
                  scope="col"
                  className="border-b border-border bg-surface-2 px-4 py-2.5 font-medium"
                >
                  {t('users.status')}
                </th>
                <th
                  scope="col"
                  className="border-b border-border bg-surface-2 px-4 py-2.5 font-medium"
                >
                  {t('users.lastLogin')}
                </th>
                <th
                  scope="col"
                  className="border-b border-border bg-surface-2 px-4 py-2.5 font-medium text-right"
                >
                  {t('users.actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {(users.data ?? []).map((u) => (
                <tr key={u.login}>
                  <th
                    scope="row"
                    className="border-b border-border px-4 py-3 text-left font-medium"
                  >
                    <div className="flex flex-col">
                      <span>{u.displayName}</span>
                      <span className="text-xs font-normal text-muted">{u.login}</span>
                    </div>
                  </th>
                  <td className="border-b border-border px-4 py-3">
                    {t(`account.roles.${u.role}`)}
                  </td>
                  <td className="border-b border-border px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={u.status === 'active' ? 'ok' : 'danger'}>
                        {t(`users.statuses.${u.status}`)}
                      </Badge>
                      {u.mustChangePassword && <Badge tone="warn">{t('users.mustChange')}</Badge>}
                    </div>
                  </td>
                  <td className="border-b border-border px-4 py-3 tabular">
                    {formatInstant(u.lastLoginAt, t('users.never'))}
                  </td>
                  <td className="border-b border-border px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" onClick={() => setResetting(u)}>
                        {t('users.resetPassword')}
                      </Button>
                      {u.login !== me.data?.login && (
                        <Button
                          size="sm"
                          variant={u.status === 'active' ? 'danger' : 'secondary'}
                          disabled={setStatus.isPending}
                          onClick={() =>
                            setStatus.mutate({
                              login: u.login,
                              status: u.status === 'active' ? 'disabled' : 'active',
                            })
                          }
                        >
                          {u.status === 'active' ? t('users.disable') : t('users.enable')}
                        </Button>
                      )}
                      {u.login !== me.data?.login && u.status === 'disabled' && (
                        <Button size="sm" variant="danger" onClick={() => setDeleting(u)}>
                          {t('users.delete')}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <SidePanel open={creating} onOpenChange={setCreating} title={t('users.add')}>
        <CreateUserForm
          onDone={(login) => {
            setCreating(false);
            setNotice(t('users.created', { login }));
          }}
        />
      </SidePanel>
      <SidePanel
        open={resetting !== null}
        onOpenChange={(o) => !o && setResetting(null)}
        title={`${t('users.resetPassword')}: ${resetting?.login ?? ''}`}
      >
        {resetting && (
          <ResetPasswordForm
            login={resetting.login}
            onDone={() => {
              setNotice(t('users.resetDone', { login: resetting.login }));
              setResetting(null);
            }}
          />
        )}
      </SidePanel>
      <SidePanel
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`${t('users.delete')}: ${deleting?.login ?? ''}`}
      >
        {deleting && (
          <DeleteUserForm
            user={deleting}
            onDone={() => {
              setNotice(t('users.deleted', { login: deleting.login }));
              setDeleting(null);
            }}
          />
        )}
      </SidePanel>
    </div>
  );
}

function DeleteUserForm({ user, onDone }: { user: PublicUser; onDone: () => void }) {
  const { t } = useTranslation();
  const del = useDeleteUser();
  const [confirmLogin, setConfirmLogin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await del.mutateAsync({ login: user.login, confirmLogin: confirmLogin.trim() });
      onDone();
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? (Object.values(err.fields)[0] ?? err.message)
          : t('errors.generic'),
      );
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
      <Alert tone="danger">
        {t(user.role === 'owner' ? 'users.deleteOwnerInfo' : 'users.deleteInfo')}
      </Alert>
      <Field label={t('users.deleteConfirm', { login: user.login })} error={error ?? undefined}>
        <Input
          value={confirmLogin}
          onChange={(e) => setConfirmLogin(e.target.value)}
          autoComplete="off"
          autoFocus
        />
      </Field>
      <Button
        type="submit"
        variant="danger"
        disabled={del.isPending || confirmLogin.trim() !== user.login}
        className="self-start"
      >
        {t('users.deleteSubmit')}
      </Button>
    </form>
  );
}

function CreateUserForm({ onDone }: { onDone: (login: string) => void }) {
  const { t } = useTranslation();
  const create = useCreateUser();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof createUserRequestSchema>, unknown, CreateUserRequest>({
    resolver: zodResolver(createUserRequestSchema),
    defaultValues: { role: 'owner', temporaryPassword: generateTemporaryPassword() },
  });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const { user } = await create.mutateAsync(values);
      onDone(user.login);
    } catch (err) {
      setError(applyApiErrors(err, form.setError, t('errors.generic')));
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label={t('users.login')} error={e.login?.message}>
        <Input autoCapitalize="none" spellCheck={false} {...form.register('login')} />
      </Field>
      <Field label={t('users.displayName')} error={e.displayName?.message}>
        <Input {...form.register('displayName')} />
      </Field>
      <Field label={t('users.role')} error={e.role?.message}>
        <select
          className="min-h-10 rounded-lg border border-border bg-surface px-3 text-[15px]"
          {...form.register('role')}
        >
          <option value="owner">{t('account.roles.owner')}</option>
          <option value="admin">{t('account.roles.admin')}</option>
        </select>
      </Field>
      <TempPasswordField form={form} error={e.temporaryPassword?.message} />
      <Button type="submit" variant="primary" disabled={create.isPending} className="self-start">
        {t('users.create')}
      </Button>
    </form>
  );
}

function ResetPasswordForm({ login, onDone }: { login: string; onDone: () => void }) {
  const { t } = useTranslation();
  const reset = useResetPassword();
  const [error, setError] = useState<string | null>(null);
  const schema = z.object({ temporaryPassword: newPasswordSchema });
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { temporaryPassword: generateTemporaryPassword() },
  });
  const onSubmit = form.handleSubmit(async ({ temporaryPassword }) => {
    setError(null);
    try {
      await reset.mutateAsync({ login, temporaryPassword });
      onDone();
    } catch (err) {
      setError(applyApiErrors(err, form.setError, t('errors.generic')));
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <TempPasswordField form={form} error={form.formState.errors.temporaryPassword?.message} />
      <Button type="submit" variant="primary" disabled={reset.isPending} className="self-start">
        {t('users.resetPassword')}
      </Button>
    </form>
  );
}

function TempPasswordField({
  form,
  error,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  form: { register: any; setValue: any };
  error: string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <Field label={t('users.tempPassword')} error={error} hint={t('users.tempPasswordHint')}>
          <Input
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
            {...form.register('temporaryPassword')}
          />
        </Field>
      </div>
      <Button
        className="mb-[22px]"
        onClick={() =>
          form.setValue('temporaryPassword', generateTemporaryPassword(), { shouldValidate: true })
        }
      >
        {t('users.generate')}
      </Button>
    </div>
  );
}
