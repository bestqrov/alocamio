import { pageLocale } from '@/i18n/page';
import { RequestWizard } from '@/components/RequestWizard';

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, t } = await pageLocale(params);
  const { id } = await params;
  return (
    <>
      <h1>{t.requests.edit}</h1>
      <RequestWizard locale={locale} t={t} id={id} key={id} />
    </>
  );
}
