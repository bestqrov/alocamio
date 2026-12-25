import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { dir, isLocale, LOCALES } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';
import '../globals.css';

type Params = Promise<{ locale: string }>;

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return { title: t.meta.title, description: t.meta.description, manifest: '/manifest.webmanifest' };
}

export const viewport: Viewport = { themeColor: '#0b5d3b', width: 'device-width', initialScale: 1 };

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Params }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const other = locale === 'ar' ? 'fr' : 'ar';

  return (
    <html lang={locale} dir={dir(locale)}>
      <body>
        <header className="topbar">
          <Link href={`/${locale}`} className="brand">
            ALO CAMIO
          </Link>
          <nav>
            <Link href={`/${locale}/account`}>{t.nav.account}</Link>
            <Link href={`/${other}`} hrefLang={other} lang={other}>
              {t.nav.otherLocale}
            </Link>
          </nav>
        </header>
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
