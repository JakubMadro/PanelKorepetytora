import { zodResolver } from '@hookform/resolvers/zod';
import { loginRequestSchema, type LoginRequest } from '@panel/contracts';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { applyApiErrors } from '@/lib/forms';
import { useLogin } from './api';

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const login = useLogin();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<LoginRequest>({ resolver: zodResolver(loginRequestSchema) });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const { user } = await login.mutateAsync(values);
      await navigate({ to: user.mustChangePassword ? '/zmiana-hasla' : '/' });
    } catch (err) {
      form.resetField('password');
      setError(applyApiErrors(err, form.setError, t('errors.generic')));
    }
  });

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-4">
      <form
        onSubmit={onSubmit}
        noValidate
        className="flex w-full max-w-sm flex-col gap-5 rounded-2xl border border-border bg-surface p-7"
      >
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-accent text-base font-bold text-accent-fg">
            K
          </div>
          <div>
            <h1 className="m-0 text-xl font-semibold">{t('login.title')}</h1>
            <p className="m-0 text-sm text-muted">{t('login.subtitle')}</p>
          </div>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label={t('login.login')} error={form.formState.errors.login && t('errors.required')}>
          <Input
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            {...form.register('login')}
          />
        </Field>
        <Field
          label={t('login.password')}
          error={form.formState.errors.password && t('errors.required')}
        >
          <Input type="password" autoComplete="current-password" {...form.register('password')} />
        </Field>
        <Button type="submit" variant="primary" disabled={login.isPending}>
          {login.isPending ? t('login.submitting') : t('login.submit')}
        </Button>
        <p className="m-0 text-xs text-muted">{t('login.forgot')}</p>
      </form>
    </main>
  );
}
