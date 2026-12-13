import type { CalendarFeedStatus } from '@panel/contracts';
import { freshImport } from '@/lib/freshImport';
import { Check, Copy, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { ApiRequestError } from '@/lib/api';
import { formatInstant } from '@/lib/format';
import {
  feedUrls,
  useCalendarFeed,
  useDisableFeed,
  useFeedOptions,
  useGenerateFeed,
} from './calendarFeedApi';

const errorText = (err: unknown, fallback: string) =>
  err instanceof ApiRequestError ? err.message : fallback;

type Confirm = 'regenerate' | 'disable' | null;

export function CalendarFeedSection() {
  const { t } = useTranslation();
  const feed = useCalendarFeed();
  const generate = useGenerateFeed();
  const disable = useDisableFeed();
  // adres jest znany tylko zaraz po wygenerowaniu (w bazie zostaje skrót)
  const [token, setToken] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [error, setError] = useState<string | null>(null);
  const status = feed.data;

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorText(err, t('errors.generic')));
    } finally {
      setConfirm(null);
    }
  };

  const onGenerate = () =>
    run(async () => {
      const r = await generate.mutateAsync(undefined);
      setToken(r.token);
    });
  const onDisable = () =>
    run(async () => {
      await disable.mutateAsync(undefined);
      setToken(null);
    });
  const busy = generate.isPending || disable.isPending;

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <CardTitle>{t('feed.title')}</CardTitle>
        {status && (
          <Badge tone={status.active ? 'ok' : 'neutral'}>
            {status.active ? t('feed.active') : t('feed.inactive')}
          </Badge>
        )}
      </div>
      <p className="m-0 max-w-2xl text-sm text-muted">{t('feed.info')}</p>
      {feed.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}

      {status && !status.active && (
        <div>
          <Button variant="primary" onClick={() => void onGenerate()} disabled={busy}>
            <Smartphone className="size-4" aria-hidden />
            {t('feed.connect')}
          </Button>
        </div>
      )}

      {status?.active && token && <FeedAddress token={token} />}

      {status?.active && !token && (
        <p className="m-0 text-sm">
          {t('feed.activeSince', { date: formatInstant(status.createdAt) })}{' '}
          <span className="text-muted">{t('feed.addressHidden')}</span>
        </p>
      )}

      {status?.active && (
        <>
          <PrivacyOptions status={status} onError={setError} />
          {confirm ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <p className="m-0 text-sm">
                {confirm === 'regenerate' ? t('feed.confirmRegenerate') : t('feed.confirmDisable')}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={confirm === 'disable' ? 'danger' : 'primary'}
                  disabled={busy}
                  onClick={() => void (confirm === 'regenerate' ? onGenerate() : onDisable())}
                >
                  {confirm === 'regenerate' ? t('feed.regenerate') : t('feed.disable')}
                </Button>
                <Button onClick={() => setConfirm(null)}>{t('settings.cancel')}</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setConfirm('regenerate')}>{t('feed.regenerate')}</Button>
              <Button variant="danger" onClick={() => setConfirm('disable')}>
                {t('feed.disable')}
              </Button>
            </div>
          )}
        </>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{t('feed.howTo')}</summary>
        <ol className="mt-2 mb-0 flex max-w-2xl flex-col gap-1 pl-5 text-muted">
          <li>{t('feed.step1')}</li>
          <li>{t('feed.step2')}</li>
          <li>{t('feed.step3')}</li>
        </ol>
        <p className="mt-2 mb-0 max-w-2xl text-muted">{t('feed.manual')}</p>
        <p className="mt-2 mb-0 max-w-2xl text-muted">{t('feed.refresh')}</p>
      </details>
    </Card>
  );
}

function FeedAddress({ token }: { token: string }) {
  const { t } = useTranslation();
  const urls = feedUrls(token);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    // biblioteka QR ładowana dopiero tutaj, żeby nie powiększać głównego pakietu
    void freshImport(() => import('qrcode'))
      .then((m) => m.toDataURL(urls.webcal, { margin: 1, width: 360 }))
      .then((src) => alive && setQr(src))
      .catch(() => alive && setQr(null));
    return () => {
      alive = false;
    };
  }, [urls.webcal]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(urls.https);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Alert tone="warn">{t('feed.secret')}</Alert>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        {qr && (
          <img
            src={qr}
            alt={t('feed.qrAlt')}
            className="size-44 shrink-0 rounded-lg border border-border bg-white p-1"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <a
            href={urls.webcal}
            className="inline-flex w-fit items-center gap-2 rounded-lg border border-accent bg-accent px-3.5 py-2 text-sm font-medium text-accent-fg no-underline hover:bg-accent-hover"
          >
            <Smartphone className="size-4" aria-hidden />
            {t('feed.openOnIphone')}
          </a>
          <p className="m-0 text-sm text-muted">{t('feed.qrInfo')}</p>
          <label className="text-sm font-medium" htmlFor="feed-url">
            {t('feed.address')}
          </label>
          <div className="flex gap-2">
            <input
              id="feed-url"
              readOnly
              value={urls.https}
              onFocus={(e) => e.target.select()}
              className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-3 font-mono text-xs"
            />
            <Button onClick={() => void copy()} aria-label={t('feed.copy')}>
              {copied ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
              <span className="hidden sm:inline">{copied ? t('feed.copied') : t('feed.copy')}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PrivacyOptions({
  status,
  onError,
}: {
  status: CalendarFeedStatus;
  onError: (msg: string | null) => void;
}) {
  const { t } = useTranslation();
  const options = useFeedOptions();
  const change = async (patch: Partial<Pick<CalendarFeedStatus, 'fullName' | 'notes'>>) => {
    onError(null);
    try {
      await options.mutateAsync({
        version: status.version!,
        fullName: status.fullName,
        notes: status.notes,
        ...patch,
      });
    } catch (err) {
      onError(errorText(err, t('errors.generic')));
    }
  };
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-medium">{t('feed.privacy')}</legend>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={status.fullName}
          disabled={options.isPending}
          onChange={(e) => void change({ fullName: e.target.checked })}
        />
        <span>
          {t('feed.fullName')}
          <span className="block text-muted">{t('feed.fullNameHint')}</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={status.notes}
          disabled={options.isPending}
          onChange={(e) => void change({ notes: e.target.checked })}
        />
        <span>
          {t('feed.notes')}
          <span className="block text-muted">{t('feed.notesHint')}</span>
        </span>
      </label>
    </fieldset>
  );
}
