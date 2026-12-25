'use client';

import Link from 'next/link';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { RequestMatch, TripMatch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { MatchReasons } from './EstimateCard';
import { cityLabel } from './RequestsList';

/** Customer: announced trips passing by this request. */
export function RequestMatches({ locale, t, requestId }: { locale: Locale; t: Dictionary; requestId: string }) {
  const m = t.matching;
  const { data } = useLoad<{ items: RequestMatch[] }>(`/requests/${requestId}/matches`, locale);
  if (!data) return null;
  return (
    <section className="card stack">
      <h2>{m.forRequest}</h2>
      <p className="muted">{m.forRequestHint}</p>
      {data.items.length === 0 ? (
        <p className="muted">{m.noneForRequest}</p>
      ) : (
        <ul className="list">
          {data.items.map((x) => (
            <li key={x.tripId} className="stack">
              <strong>
                {x.isReturn && '↩ '}
                {x.carrier.name} {x.carrier.verified && <span className="badge verified">{t.offers.verifiedCarrier}</span>}
              </strong>
              <span className="muted">
                {cityLabel(x.origin, locale)} → {cityLabel(x.destination, locale)} · 📅 {x.departureDate} · {t.categories[x.vehicle.category]}
              </span>
              <MatchReasons t={t} reasons={x.reasons} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Carrier: open requests that fit one of its trips. */
export function TripMatches({ locale, t, tripId }: { locale: Locale; t: Dictionary; tripId: string }) {
  const { data } = useLoad<{ items: TripMatch[] }>(`/trips/${tripId}/matches`, locale);
  if (!data) return <p>{t.account.loading}</p>;
  if (!data.items.length) return <p className="muted">{t.matching.noneForTrip}</p>;
  return (
    <ul className="list">
      {data.items.map(({ request: q, reasons }) => (
        <li key={q.id} className="card">
          <Link className="row" href={`/${locale}/requests/${q.id}`}>
            <strong>
              {cityLabel(q.pickupCity, locale)} → {cityLabel(q.dropoffCity, locale)}
            </strong>
            <span>📅 {q.pickupDate}</span>
          </Link>
          <p className="muted">
            {q.totalWeightKg} {t.requests.kg} · {q.items.map((i) => t.cargoCategories[i.category]).join(', ')}
          </p>
          <MatchReasons t={t} reasons={reasons} />
        </li>
      ))}
    </ul>
  );
}
