import { notFound } from 'next/navigation';
import { isLocale, type Locale } from './config';
import { getDictionary, type Dictionary } from './dictionaries';

/** Resolves `[locale]` for a page, or renders 404 for an unknown locale. */
export async function pageLocale(params: Promise<{ locale: string }>): Promise<{ locale: Locale; t: Dictionary }> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return { locale, t: getDictionary(locale) };
}
