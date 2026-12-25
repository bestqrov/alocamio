import { pageLocale } from '@/i18n/page';
import { VehiclesList } from '@/components/VehiclesList';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.vehicles.title}</h1>
      <VehiclesList locale={locale} t={t} />
    </>
  );
}
