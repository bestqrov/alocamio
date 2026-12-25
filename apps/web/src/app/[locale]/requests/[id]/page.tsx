import { pageLocale } from '@/i18n/page';
import { RequestDetail } from '@/components/RequestDetail';

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, t } = await pageLocale(params);
  const { id } = await params;
  return (
    <>
      <h1>{t.requests.title}</h1>
      <RequestDetail locale={locale} t={t} id={id} />
    </>
  );
}
