import { useTranslation } from 'react-i18next';
import { CalendarFeedSection } from './CalendarFeedSection';
import { SubjectsSection } from './SubjectsSection';

/** Kolejne sekcje (eksport, dane demo, usuwanie konta) dojdą w drugiej części modułu. */
export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('settings.title')}</h1>
      <SubjectsSection />
      <CalendarFeedSection />
    </div>
  );
}
