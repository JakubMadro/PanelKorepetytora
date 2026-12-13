import { useTranslation } from 'react-i18next';
import { SubjectsSection } from './SubjectsSection';

/** Kolejne sekcje (kalendarz iPhone, eksport, dane demo) dojdą w module „Ustawienia”. */
export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('settings.title')}</h1>
      <SubjectsSection />
    </div>
  );
}
