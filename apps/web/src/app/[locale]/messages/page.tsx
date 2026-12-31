import { pageLocale } from '@/i18n/page';
import { ConversationsView } from '@/components/ConversationsView';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.chat.title}</h1>
      <ConversationsView locale={locale} t={t} />
    </>
  );
}
