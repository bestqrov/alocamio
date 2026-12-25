import { DEFAULT_LOCALE, LOCALES, type Locale } from '@alocamio/shared/roles';

export { DEFAULT_LOCALE, LOCALES, type Locale };

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

export function dir(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
