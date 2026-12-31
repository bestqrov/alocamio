'use client';

import { useMemo } from 'react';
import type { Locale } from '@/i18n/config';
import type { CityOption } from './types';
import { useLoad } from './use-load';

/** The cities, in alphabetical order of the language on screen. */
export function useCities(locale: Locale): CityOption[] | null {
  const { data } = useLoad<CityOption[]>('/cities', locale);
  return useMemo(() => {
    const name = (c: CityOption) => (locale === 'ar' ? c.nameAr : c.nameFr);
    return data && [...data].sort((a, b) => name(a).localeCompare(name(b), locale));
  }, [data, locale]);
}
