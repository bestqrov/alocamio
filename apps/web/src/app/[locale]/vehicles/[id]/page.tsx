import { pageLocale } from '@/i18n/page';
import { VehicleDetail } from '@/components/VehicleDetail';

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, t } = await pageLocale(params);
  const { id } = await params;
  return (
    <>
      <h1>{t.vehicles.title}</h1>
      <VehicleDetail locale={locale} t={t} id={id} />
    </>
  );
}
