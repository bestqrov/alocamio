import { pageLocale } from '@/i18n/page';
import { TripsView } from '@/components/TripsView';

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ empty?: string; free?: string }> }) {
  const { locale, t } = await pageLocale(params);
  const { empty, free } = await searchParams;
  return (
    <>
      <h1>{t.trips.title}</h1>
      <TripsView locale={locale} t={t} startReturn={empty === '1'} startFree={free === '1'} />
    </>
  );
}
