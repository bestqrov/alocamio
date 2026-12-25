import { pageLocale } from '@/i18n/page';
import { RequestWizard } from '@/components/RequestWizard';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.requests.new}</h1>
      <RequestWizard locale={locale} t={t} />
    </>
  );
}
