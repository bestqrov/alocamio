'use client';

import Link from 'next/link';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { RequestMatch, TripMatch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { MatchReasons } from './EstimateCard';
import { dateTime } from './OfferCard';
import { cargoLine } from './MovingForm';
import { cityLabel } from './RequestsList';

/** Customer: free vehicles near the pickup and announced trips passing by. */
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
            <li key={x.id} className="stack">
              <strong>
                {x.isReturn && '↩ '}
                {x.carrier.name} {x.carrier.verified && <span className="badge verified">{t.offers.verifiedCarrier}</span>}
              </strong>
              <span className="muted">
                {x.kind === 'availability' ? (
                  <>
                    <span className="badge verified">{t.availability.now}</span> {cityLabel(x.origin, locale)} → {x.destination ? cityLabel(x.destination, locale) : t.availability.anywhere} · {t.availability.until} {dateTime(x.availableUntil, locale)}
                  </>
                ) : (
                  <>
                    {cityLabel(x.origin, locale)} → {cityLabel(x.destination, locale)} · 📅 {x.departureDate}
                  </>
                )}{' '}
                · {t.categories[x.vehicle.category]}
              </span>
              <MatchReasons t={t} reasons={x.reasons} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Carrier: open requests that fit one of its trips or free vehicles (`source` is its API path). */
export function CarrierMatches({ locale, t, source, empty }: { locale: Locale; t: Dictionary; source: string; empty: string }) {
  const { data, error } = useLoad<{ items: TripMatch[] }>(`${source}/matches`, locale);
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!data) return <p>{t.account.loading}</p>;
  if (!data.items.length) return <p className="muted">{empty}</p>;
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
            {q.moving && '~'}{q.totalWeightKg} {t.requests.kg} · {cargoLine(t, q)}
          </p>
          <MatchReasons t={t} reasons={reasons} />
        </li>
      ))}
    </ul>
  );
}
