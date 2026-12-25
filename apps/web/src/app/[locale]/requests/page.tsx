import { pageLocale } from '@/i18n/page';
import { RequestsList } from '@/components/RequestsList';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.requests.title}</h1>
      <RequestsList locale={locale} t={t} />
    </>
  );
}
