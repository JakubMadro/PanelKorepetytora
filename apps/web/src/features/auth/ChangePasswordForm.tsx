import { zodResolver } from '@hookform/resolvers/zod';
import { newPasswordSchema, PASSWORD_MAX } from '@panel/contracts';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { applyApiErrors } from '@/lib/forms';
import { useChangePassword } from './api';

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { t } = useTranslation();
  const change = useChangePassword();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const schema = z
    .object({
      currentPassword: z.string().min(1, t('errors.required')).max(PASSWORD_MAX),
      newPassword: newPasswordSchema,
      repeat: z.string(),
    })
    .refine((v) => v.newPassword === v.repeat, {
      path: ['repeat'],
      message: t('changePassword.mismatch'),
    });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({ resolver: zodResolver(schema) });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    setError(null);
    setSaved(false);
    try {
      await change.mutateAsync({ currentPassword, newPassword });
      form.reset();
      setSaved(true);
      onDone?.();
    } catch (err) {
      setError(applyApiErrors(err, form.setError, t('errors.generic')));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      {saved && <Alert tone="ok">{t('changePassword.saved')}</Alert>}
      <Field label={t('changePassword.current')} error={errors.currentPassword?.message}>
        <Input
          type="password"
          autoComplete="current-password"
          {...form.register('currentPassword')}
        />
      </Field>
      <Field
        label={t('changePassword.new')}
        error={errors.newPassword?.message}
        hint={t('changePassword.hint')}
      >
        <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
      </Field>
      <Field label={t('changePassword.repeat')} error={errors.repeat?.message}>
        <Input type="password" autoComplete="new-password" {...form.register('repeat')} />
      </Field>
      <Button type="submit" variant="primary" disabled={change.isPending} className="self-start">
        {t('changePassword.submit')}
      </Button>
    </form>
  );
}
