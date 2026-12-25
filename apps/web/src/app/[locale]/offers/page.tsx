import { pageLocale } from '@/i18n/page';
import { MyOffers } from '@/components/MyOffers';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.offers.title}</h1>
      <MyOffers locale={locale} t={t} />
    </>
  );
}
