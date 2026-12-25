import { pageLocale } from '@/i18n/page';
import { CarrierProfileForm } from '@/components/CarrierProfileForm';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.carrier.title}</h1>
      <CarrierProfileForm locale={locale} t={t} />
    </>
  );
}
