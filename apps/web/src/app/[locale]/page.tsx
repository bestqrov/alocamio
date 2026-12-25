import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isLocale } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return (
    <section className="hero">
      <h1>{t.home.headline}</h1>
      <p>{t.home.sub}</p>
      <Link className="button primary" href={`/${locale}/register`}>
        {t.home.cta}
      </Link>
      <Link className="button" href={`/${locale}/login`}>
        {t.nav.login}
      </Link>
    </section>
  );
}
