import { pageLocale } from '@/i18n/page';
import { BookingsList } from '@/components/BookingsView';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.bookings.title}</h1>
      <BookingsList locale={locale} t={t} />
    </>
  );
}
