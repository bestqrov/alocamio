'use client';

import Link from 'next/link';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { OfferView, Page } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { OfferCard } from './OfferCard';
import { cityLabel } from './RequestsList';

/** All offers made by the carrier (or the companies they manage), newest activity first. */
export function MyOffers({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { data, error } = useLoad<Page<OfferView>>('/offers/mine?pageSize=50', locale);
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!data) return <p>{t.account.loading}</p>;
  if (!data.items.length) return <p className="muted">{t.offers.empty}</p>;
  return (
    <ul className="list">
      {data.items.map((o) => (
        <li key={o.id}>
          <OfferCard locale={locale} t={t} offer={o}>
            {o.request && (
              <Link href={o.status === 'ACCEPTED' ? `/${locale}/bookings` : `/${locale}/requests/${o.request.id}`}>
                {cityLabel(o.request.pickupCity, locale)} → {cityLabel(o.request.dropoffCity, locale)} · 📅 {o.request.pickupDate} · {o.request.totalWeightKg} {t.requests.kg}
              </Link>
            )}
          </OfferCard>
        </li>
      ))}
    </ul>
  );
}
