import { pageLocale } from '@/i18n/page';
import { AdminConsole } from '@/components/AdminConsole';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  // The console renders its own header and full-width layout.
  return <AdminConsole locale={locale} t={t} />;
}
