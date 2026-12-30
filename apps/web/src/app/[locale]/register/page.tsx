import { notFound } from 'next/navigation';
import { isLocale } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';
import { RegisterForm } from '@/components/RegisterForm';

export default async function RegisterPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ role?: string | string[] }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const { role } = await searchParams;
  return (
    <>
      <h1>{t.nav.register}</h1>
      <RegisterForm locale={locale} t={t} asCarrier={role === 'carrier'} />
    </>
  );
}
