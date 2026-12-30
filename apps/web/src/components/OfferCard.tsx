'use client';

import { formatMad } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { OfferView } from '@/lib/types';

export const dateTime = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-MA' : 'fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' /* Morocco, GMT all year since September 2026 */ }).format(new Date(iso));

/** One offer: price, what it includes, the carrier's public identity and the negotiation history. */
export function OfferCard({ locale, t, offer, children }: { locale: Locale; t: Dictionary; offer: OfferView; children?: React.ReactNode }) {
  const o = t.offers;
  const includes = [offer.includesLoading && o.includesLoading, offer.includesUnloading && o.includesUnloading, offer.includesTolls && o.includesTolls].filter(Boolean);
  return (
    <article className="card offer">
      <div className="row">
        <strong className="price">{formatMad(offer.priceCentimes, locale)}</strong>
        <span className={`badge ${offer.status.toLowerCase()}`}>{o.status[offer.status]}</span>
      </div>
      <p>
        {offer.carrier.kind === 'company' ? `${o.company} · ` : ''}
        {offer.carrier.name} {offer.carrier.verified && <span className="badge verified">{o.verifiedCarrier}</span>}
        {offer.rating && (
          <small className="muted">
            {' '}
            {offer.rating.average != null ? t.delivery.ratingSummary.replace('{avg}', String(offer.rating.average)).replace('{n}', String(offer.rating.count)) : t.delivery.noRating}
          </small>
        )}
      </p>
      <p className="muted">
        {t.categories[offer.vehicle.category]}
        {offer.vehicle.plateNumber && ` · ${offer.vehicle.plateNumber}`} · {offer.vehicle.maxWeightKg} {t.requests.kg}
        {offer.vehicle.refrigerated && ' · ❄'}
        {offer.trip?.isReturn && ` · ↩ ${o.returnTrip}`}
        {offer.availableNow && ` · ${t.availability.now}`}
      </p>
      {includes.length > 0 && (
        <p>
          {o.includes}: {includes.join(' · ')}
        </p>
      )}
      {offer.extraServices && <p>+ {offer.extraServices}</p>}
      {offer.notes && <p className="muted">“{offer.notes}”</p>}
      {offer.counterPriceCentimes != null && offer.status === 'PENDING' && (
        <p>
          {o.counterPrice}: <strong>{formatMad(offer.counterPriceCentimes, locale)}</strong>
        </p>
      )}
      {offer.status === 'PENDING' && (
        <p className="muted">
          {o.validUntil} {dateTime(offer.validUntil, locale)}
        </p>
      )}
      {offer.events.length > 1 && (
        <details>
          <summary>{o.history}</summary>
          <ol className="history">
            {offer.events.map((e, k) => (
              <li key={k}>
                <span className="muted">{dateTime(e.createdAt, locale)}</span> — {o.by[e.by]}: {o.events[e.type]}
                {e.priceCentimes != null && ` · ${formatMad(e.priceCentimes, locale)}`}
                {e.message && ` · “${e.message}”`}
              </li>
            ))}
          </ol>
        </details>
      )}
      {children}
    </article>
  );
}
