import { pageLocale } from '@/i18n/page';
import { Chat } from '@/components/Chat';

export default async function Page({ params }: { params: Promise<{ locale: string; offerId: string }> }) {
  const { locale, t } = await pageLocale(params);
  const { offerId } = await params;
  return <Chat locale={locale} t={t} offerId={offerId} />;
}
