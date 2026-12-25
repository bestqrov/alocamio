import { pageLocale } from '@/i18n/page';
import { VehicleForm } from '@/components/VehicleForm';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.vehicles.add}</h1>
      <VehicleForm locale={locale} t={t} />
    </>
  );
}
