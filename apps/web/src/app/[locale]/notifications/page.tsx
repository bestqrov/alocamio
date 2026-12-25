import { pageLocale } from '@/i18n/page';
import { NotificationsView } from '@/components/NotificationsView';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.notifications.title}</h1>
      <NotificationsView locale={locale} t={t} />
    </>
  );
}
