import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Ładowanie całej strony; po 1,5 s informuje o „zimnym starcie” serwera (docs/ETAP2, sekcja 7). */
export function FullPageLoader() {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(id);
  }, []);
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-bg"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-3 text-sm text-muted">
        <div
          className="size-8 animate-spin rounded-full border-2 border-border border-t-accent"
          aria-hidden
        />
        <span>{slow ? 'Uruchamiam serwer…' : t('common.loading')}</span>
      </div>
    </div>
  );
}
