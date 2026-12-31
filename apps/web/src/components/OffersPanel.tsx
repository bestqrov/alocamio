'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { madToCentimes } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { OfferList, OfferView, Unread } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { ChatLink } from './ChatLink';
import { OfferCard } from './OfferCard';

const OPEN = ['PUBLISHED', 'OFFERS_RECEIVED', 'NEGOTIATING'];

/** Customer side: compare offers, negotiate, accept exactly one (with an explicit confirmation). */
export function OffersPanel({ locale, t, requestId, status, onChanged }: { locale: Locale; t: Dictionary; requestId: string; status: string; onChanged: () => void }) {
  const o = t.offers;
  const { data, reload } = useLoad<OfferList>(`/requests/${requestId}/offers`, locale);
  const { data: chats } = useLoad<Unread>('/conversations/unread', locale);
  const [mode, setMode] = useState<{ id: string; kind: 'accept' | 'counter' | 'reject' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const open = OPEN.includes(status);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setMode(null);
      await reload();
      onChanged();
    } catch (err) {
      setError(errorMessage(t, err));
      // The offer may have changed under the customer: show its current terms and ask again.
      setMode(null);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const accept = (offer: OfferView) =>
    run(async () => {
      const res = await api.post<{ bookingId: string }>(`/offers/${offer.id}/accept`, { confirmed: true, seenUpdatedAt: offer.updatedAt });
      setBookingId(res.bookingId);
    });

  function counter(e: FormEvent<HTMLFormElement>, offer: OfferView) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const priceCentimes = madToCentimes(String(f.get('price') ?? ''));
    if (priceCentimes === null) return setError(o.invalidPrice);
    void run(() => api.post(`/offers/${offer.id}/counter`, { priceCentimes, message: String(f.get('message') ?? '') }));
  }

  function reject(e: FormEvent<HTMLFormElement>, offer: OfferView) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '');
    void run(() => api.post(`/offers/${offer.id}/reject`, { reason }));
  }

  const offers = data?.items ?? [];
  const sorted = [...offers].sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || a.priceCentimes - b.priceCentimes);

  return (
    <section className="stack">
      <h2>{o.received}</h2>
      {(bookingId || !open) && offers.some((x) => x.status === 'ACCEPTED') && <BookingLink locale={locale} t={t} requestId={requestId} bookingId={bookingId} />}
      {data && offers.length === 0 && <p className="muted">{o.noneYet}</p>}
      {sorted.map((offer) => (
        <OfferCard key={offer.id} locale={locale} t={t} offer={offer}>
          {(offer.status === 'PENDING' || offer.status === 'EXPIRED' || offer.status === 'ACCEPTED') && <ChatLink locale={locale} t={t} offerId={offer.id} unread={chats?.byOffer[offer.id]} />}
          {open && offer.status === 'PENDING' && (
            <div className="stack">
              {mode?.id !== offer.id && (
                <div className="row-actions">
                  <button className="button primary small" type="button" onClick={() => setMode({ id: offer.id, kind: 'accept' })}>
                    {o.accept}
                  </button>
                  <button className="button small" type="button" onClick={() => setMode({ id: offer.id, kind: 'counter' })}>
                    {o.counter}
                  </button>
                  <button className="button small danger" type="button" onClick={() => setMode({ id: offer.id, kind: 'reject' })}>
                    {o.reject}
                  </button>
                </div>
              )}
              {mode?.id === offer.id && mode.kind === 'accept' && (
                <div className="stack">
                  <p>{o.acceptConfirm}</p>
                  <div className="row-actions">
                    <button className="button primary" type="button" disabled={busy} onClick={() => accept(offer)}>
                      {busy ? t.form.working : o.accept}
                    </button>
                    <button className="button" type="button" onClick={() => setMode(null)}>
                      {t.common.back}
                    </button>
                  </div>
                </div>
              )}
              {mode?.id === offer.id && mode.kind === 'counter' && (
                <form className="form" onSubmit={(e) => counter(e, offer)}>
                  <label>
                    {o.price}
                    <input name="price" inputMode="decimal" required placeholder={o.priceHint} />
                  </label>
                  <label>
                    {o.message} <small>{t.common.optional}</small>
                    <input name="message" maxLength={500} />
                  </label>
                  <div className="row-actions">
                    <button className="button primary" type="submit" disabled={busy}>
                      {o.counterSend}
                    </button>
                    <button className="button" type="button" onClick={() => setMode(null)}>
                      {t.common.back}
                    </button>
                  </div>
                </form>
              )}
              {mode?.id === offer.id && mode.kind === 'reject' && (
                <form className="form" onSubmit={(e) => reject(e, offer)}>
                  <label>
                    {o.rejectReason}
                    <input name="reason" maxLength={500} />
                  </label>
                  <div className="row-actions">
                    <button className="button danger" type="submit" disabled={busy}>
                      {o.reject}
                    </button>
                    <button className="button" type="button" onClick={() => setMode(null)}>
                      {t.common.back}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </OfferCard>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function BookingLink({ locale, t, requestId, bookingId }: { locale: Locale; t: Dictionary; requestId: string; bookingId: string | null }) {
  const { data } = useLoad<{ id: string }>(bookingId ? null : `/requests/${requestId}/booking`, locale);
  const id = bookingId ?? data?.id;
  if (!id) return null;
  return (
    <Link className="button primary" href={`/${locale}/bookings/${id}`}>
      {t.offers.viewBooking}
    </Link>
  );
}
