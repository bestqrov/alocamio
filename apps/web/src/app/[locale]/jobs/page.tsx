import { pageLocale } from '@/i18n/page';
import { JobsFeed } from '@/components/JobsFeed';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.jobs.title}</h1>
      <JobsFeed locale={locale} t={t} />
    </>
  );
}
