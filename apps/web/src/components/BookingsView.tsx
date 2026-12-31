'use client';

import Link from 'next/link';
import { formatMad } from '@alocamio/shared/rules';
import { whatsappLink } from '@alocamio/shared/voice';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { BookingSummary, BookingView, Page, RequestItem, Unread } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { ChatLink } from './ChatLink';
import { Cargo } from './RequestDetail';
import { cityLabel } from './RequestsList';
import { ReturnSuggestionCard } from './ReturnTrip';
import { BookingActions, DisputeCard, ReviewPanel, Timeline } from './BookingActions';

export function BookingsList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { data, error } = useLoad<Page<BookingSummary>>('/bookings/mine?pageSize=50', locale);
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!data) return <p>{t.account.loading}</p>;
  if (!data.items.length) return <p className="muted">{t.bookings.empty}</p>;
  return (
    <ul className="list">
      {data.items.map((b) => (
        <li key={b.id} className="card">
          <Link className="row" href={`/${locale}/bookings/${b.id}`}>
            <strong>
              {cityLabel(b.pickupCity, locale)} → {cityLabel(b.dropoffCity, locale)}
            </strong>
            <span className={`badge ${b.status.toLowerCase()}`}>{t.requestStatus[b.status]}</span>
          </Link>
          <p className="muted">
            📅 {b.pickupDate} · {formatMad(b.agreedPriceCentimes, locale)} · {b.counterpart}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Opens the exact place in the phone's own maps app. */
function MapLink({ t, label, lat, lng }: { t: Dictionary; label: string; lat: number | null; lng: number | null }) {
  if (lat == null || lng == null) return null;
  return (
    <a className="button small" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}>
      🗺️ {label}: {t.map.open}
    </a>
  );
}

/** After booking, both parties see each other's contact and the exact addresses. */
export function BookingDetail({ locale, t, id }: { locale: Locale; t: Dictionary; id: string }) {
  const b = t.bookings;
  const { data, error, reload } = useLoad<BookingView>(`/bookings/${id}`, locale);
  const { data: chats } = useLoad<Unread>('/conversations/unread', locale);
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!data) return <p>{t.account.loading}</p>;
  const r = data.request;
  const o = data.offer;
  const includes = [o.includesLoading && t.offers.includesLoading, o.includesUnloading && t.offers.includesUnloading, o.includesTolls && t.offers.includesTolls].filter(Boolean);
  const other = data.as === 'carrier' || data.as === 'driver' ? { label: b.customer, ...data.customer } : { label: b.carrier, name: data.carrier.name, phone: data.carrier.phone };

  return (
    <div className="stack">
      <section className="card">
        <p className="big">
          {cityLabel(r.pickupCity, locale)} → {cityLabel(r.dropoffCity, locale)}
        </p>
        <span className={`badge ${r.status.toLowerCase()}`}>{t.requestStatus[r.status]}</span>
        <p>
          📅 {r.pickupDate}
          {r.pickupTimeFrom && ` · ${r.pickupTimeFrom}–${r.pickupTimeTo ?? ''}`}
        </p>
        <p>📍 {[r.pickupAddress, r.dropoffAddress].filter(Boolean).join(' → ') || '—'}</p>
        <div className="row-actions">
          <MapLink t={t} label={t.requests.pickup} lat={r.pickupLat} lng={r.pickupLng} />
          <MapLink t={t} label={t.requests.dropoff} lat={r.dropoffLat} lng={r.dropoffLng} />
        </div>
        {r.notes && <p className="muted">{r.notes}</p>}
      </section>
      <section className="card">
        <p>
          {b.price}: <strong className="price">{formatMad(data.agreedPriceCentimes, locale)}</strong>
        </p>
        <p>
          {b.payment}: {b.paymentStatus[data.paymentStatus]}
        </p>
        {includes.length > 0 && (
          <p>
            {t.offers.includes}: {includes.join(' · ')}
          </p>
        )}
        {data.offer.extraServices && <p>+ {data.offer.extraServices}</p>}
        <p className="muted">{b.paymentNote}</p>
      </section>
      <section className="card">
        <h2>{other.label}</h2>
        <p>
          {other.name}
          {data.as !== 'carrier' && data.carrier.verified && <span className="badge verified"> {t.offers.verifiedCarrier}</span>}
        </p>
        {data.as !== 'staff' && <ChatLink locale={locale} t={t} offerId={data.offerId} unread={chats?.byOffer[data.offerId]} />}
        {other.phone && (
          <a className="button primary" href={`tel:${other.phone}`} dir="ltr">
            📞 {b.call} {other.phone}
          </a>
        )}
        {other.phone && (
          <a
            className="button"
            target="_blank"
            rel="noopener noreferrer"
            href={whatsappLink(
              other.phone,
              t.share.bookingText.replace('{from}', cityLabel(r.pickupCity, locale)).replace('{to}', cityLabel(r.dropoffCity, locale)).replace('{date}', r.pickupDate ?? ''),
            )}
          >
            💬 {t.share.whatsappContact}
          </a>
        )}
        <p className="muted">
          {b.vehicle}: {t.categories[data.vehicle.category]} · {data.vehicle.plateNumber}
          {data.vehicle.make && ` · ${data.vehicle.make} ${data.vehicle.model ?? ''}`}
        </p>
      </section>
      {data.as !== 'staff' && <BookingActions locale={locale} t={t} b={data} onChange={() => void reload()} />}
      {data.as === 'carrier' && <ReturnSuggestionCard locale={locale} t={t} bookingId={data.id} />}
      {data.disputes.map((d) => (
        <DisputeCard key={d.id} locale={locale} t={t} id={d.id} canAdd={data.as !== 'staff'} />
      ))}
      <ReviewPanel t={t} b={data} onChange={() => void reload()} />
      <Timeline locale={locale} t={t} b={data} />
      <h2>{t.requests.items}</h2>
      <Cargo t={t} items={r.items as RequestItem[]} moving={r.moving} />
    </div>
  );
}
