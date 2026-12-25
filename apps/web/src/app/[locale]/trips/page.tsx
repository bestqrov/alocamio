import { pageLocale } from '@/i18n/page';
import { TripsView } from '@/components/TripsView';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.trips.title}</h1>
      <TripsView locale={locale} t={t} />
    </>
  );
}
