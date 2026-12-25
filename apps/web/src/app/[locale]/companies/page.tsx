import { pageLocale } from '@/i18n/page';
import { CompaniesView } from '@/components/CompaniesView';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.companies.title}</h1>
      <CompaniesView locale={locale} t={t} />
    </>
  );
}
