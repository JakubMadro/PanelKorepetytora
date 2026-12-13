import { WIPE_CONFIRMATION, wipeDataRequestSchema } from '@panel/contracts';
import { todayLocal } from '@panel/domain';
import { Download, FileJson } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiRequestError } from '@/lib/api';
import { download } from '@/lib/download';
import { fetchExport, useDemoStatus, useLoadDemo, useRemoveDemo, useWipeData } from './dataApi';
import { CSV_KINDS, csvFileName, exportCsv, type CsvKind } from './exportCsv';

const errorText = (err: unknown, fallback: string) =>
  err instanceof ApiRequestError ? err.message : fallback;

export function DataSection() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardTitle>{t('dataExport.title')}</CardTitle>
      <ExportPart />
      <hr className="m-0 border-border" />
      <DemoPart />
    </Card>
  );
}

function ExportPart() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (what: 'json' | CsvKind) => {
    setBusy(what);
    setError(null);
    try {
      const data = await fetchExport();
      const today = todayLocal();
      if (what === 'json') {
        download(
          `panel-korepetytora-kopia-${today}.json`,
          JSON.stringify(data, null, 2),
          'application/json',
        );
      } else {
        download(csvFileName(what, today), exportCsv(data, what, t));
      }
    } catch (err) {
      setError(errorText(err, t('errors.generic')));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <h3 className="m-0 text-sm font-semibold">{t('dataExport.backup')}</h3>
      <p className="m-0 max-w-2xl text-sm text-muted">{t('dataExport.backupInfo')}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <div>
        <Button variant="primary" disabled={busy !== null} onClick={() => void run('json')}>
          <FileJson className="size-4" aria-hidden />
          {busy === 'json' ? t('dataExport.preparing') : t('dataExport.json')}
        </Button>
      </div>
      <p className="m-0 max-w-2xl text-sm text-muted">{t('dataExport.csvInfo')}</p>
      <div className="flex flex-wrap gap-2">
        {CSV_KINDS.map((kind) => (
          <Button key={kind} disabled={busy !== null} onClick={() => void run(kind)}>
            <Download className="size-4" aria-hidden />
            {t(`dataExport.csv.${kind}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}

function DemoPart() {
  const { t } = useTranslation();
  const status = useDemoStatus();
  const load = useLoadDemo();
  const remove = useRemoveDemo();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setError(null);
    setDone(null);
    try {
      await action();
      setDone(message);
    } catch (err) {
      setError(errorText(err, t('errors.generic')));
    } finally {
      setConfirm(false);
    }
  };
  const s = status.data;

  return (
    <div className="flex flex-col gap-3">
      <h3 className="m-0 text-sm font-semibold">{t('demo.title')}</h3>
      <p className="m-0 max-w-2xl text-sm text-muted">{t('demo.info')}</p>
      {status.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="ok">{done}</Alert>}
      {s?.canLoad && (
        <div>
          <Button
            variant="primary"
            disabled={load.isPending}
            onClick={() => void run(() => load.mutateAsync(undefined), t('demo.loaded'))}
          >
            {load.isPending ? t('demo.loading') : t('demo.load')}
          </Button>
        </div>
      )}
      {s?.hasDemo &&
        (confirm ? (
          <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <p className="m-0 text-sm">{t('demo.confirmRemove')}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                disabled={remove.isPending}
                onClick={() => void run(() => remove.mutateAsync(undefined), t('demo.removed'))}
              >
                {t('demo.remove')}
              </Button>
              <Button onClick={() => setConfirm(false)}>{t('settings.cancel')}</Button>
            </div>
          </div>
        ) : (
          <div>
            <Button variant="danger" onClick={() => setConfirm(true)}>
              {t('demo.remove')}
            </Button>
          </div>
        ))}
      {s && !s.canLoad && !s.hasDemo && (
        <p className="m-0 text-sm text-muted">{t('demo.notEmpty')}</p>
      )}
    </div>
  );
}

/** Strefa nieodwracalna: usunięcie wszystkich danych po wpisaniu słowa i hasła. */
export function WipeSection() {
  const { t } = useTranslation();
  const wipe = useWipeData();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);

  const reset = () => {
    setOpen(false);
    setConfirmText('');
    setPassword('');
    setErrors({});
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = wipeDataRequestSchema.safeParse({ password, confirm: confirmText.trim() });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    try {
      await wipe.mutateAsync(parsed.data);
      reset();
      setDone(true);
    } catch (err) {
      setErrors(
        err instanceof ApiRequestError && Object.keys(err.fields).length
          ? err.fields
          : { form: errorText(err, t('errors.generic')) },
      );
    }
  };

  return (
    <Card className="border-danger-fg/30">
      <CardTitle>{t('wipe.title')}</CardTitle>
      <p className="m-0 max-w-2xl text-sm text-muted">{t('wipe.info')}</p>
      {done && <Alert tone="ok">{t('wipe.done')}</Alert>}
      {open ? (
        <form noValidate onSubmit={(e) => void submit(e)} className="flex max-w-sm flex-col gap-3">
          {errors.form && <Alert tone="danger">{errors.form}</Alert>}
          <Field
            label={t('wipe.typeToConfirm', { word: WIPE_CONFIRMATION })}
            error={errors.confirm}
          >
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
              autoFocus
            />
          </Field>
          <Field label={t('wipe.password')} error={errors.password}>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" disabled={wipe.isPending}>
              {wipe.isPending ? t('wipe.deleting') : t('wipe.submit')}
            </Button>
            <Button onClick={reset}>{t('settings.cancel')}</Button>
          </div>
        </form>
      ) : (
        <div>
          <Button
            variant="danger"
            onClick={() => {
              setDone(false);
              setOpen(true);
            }}
          >
            {t('wipe.open')}
          </Button>
        </div>
      )}
    </Card>
  );
}
