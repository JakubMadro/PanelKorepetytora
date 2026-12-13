import { useTranslation } from 'react-i18next';
import { CalendarFeedSection } from './CalendarFeedSection';
import { DataSection, WipeSection } from './DataSection';
import { SubjectsSection } from './SubjectsSection';

export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('settings.title')}</h1>
      <SubjectsSection />
      <CalendarFeedSection />
      <DataSection />
      <WipeSection />
    </div>
  );
}
