import { pageLocale } from '@/i18n/page';
import { AdminConsole } from '@/components/AdminConsole';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.admin.title}</h1>
      <AdminConsole locale={locale} t={t} />
    </>
  );
}
