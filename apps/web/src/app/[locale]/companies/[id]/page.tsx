import { pageLocale } from '@/i18n/page';
import { CompanyDetail } from '@/components/CompanyDetail';

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, t } = await pageLocale(params);
  const { id } = await params;
  return (
    <>
      <h1>{t.companies.title}</h1>
      <CompanyDetail locale={locale} t={t} id={id} />
    </>
  );
}
