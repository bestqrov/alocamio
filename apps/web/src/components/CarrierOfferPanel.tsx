'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { DEFAULT_OFFER_VALIDITY_HOURS, OFFER_VALIDITY_HOURS } from '@alocamio/shared/constants';
import { formatMad, madToCentimes } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import type { Availability, Fit, OfferList, OfferView, Page, Trip, TripMatch, Unread } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { ChatLink } from './ChatLink';
import { OfferCard } from './OfferCard';

const validityLabel = (t: Dictionary, h: number) => (h % 24 === 0 && h > 24 ? t.offers.days.replace('{n}', String(h / 24)) : t.offers.hours.replace('{n}', String(h)));

/** Carrier side of a request: make one offer with a compatible vehicle, then revise or withdraw it. */
export function CarrierOfferPanel({ locale, t, requestId, fits }: { locale: Locale; t: Dictionary; requestId: string; fits: Fit[] }) {
  const o = t.offers;
  const [offers, setOffers] = useState<OfferView[] | null>(null);
  const { data: trips } = useLoad<Page<Trip>>('/trips/mine?status=OPEN&pageSize=100', locale);
  const { data: free } = useLoad<Page<Availability>>('/availabilities/mine?pageSize=100', locale);
  const { data: chats } = useLoad<Unread>('/conversations/unread', locale);
  // What the offer relies on: "trip:<id>" or "free:<id>".
  const [source, setSource] = useState('');
  const touched = useRef(false);
  const [vehicleId, setVehicleId] = useState(fits[0]?.vehicleId ?? '');
  const [revising, setRevising] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 404 here simply means "no offer from you yet".
  const refresh = useCallback(async () => {
    try {
      setOffers((await api.get<OfferList>(`/requests/${requestId}/offers`)).items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setOffers([]);
      else setError(errorMessage(t, err));
    }
  }, [requestId, t]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const live = offers?.find((x) => x.status === 'PENDING' || x.status === 'EXPIRED');
  const vehicleTrips = (trips?.items ?? []).filter((tr) => tr.vehicle.id === vehicleId && !tr.expired);
  const available = (free?.items ?? []).find((a) => a.vehicle.id === vehicleId && a.status === 'ACTIVE');

  // Start from the vehicle announced as free, only when this request really suits it, and never over the carrier's own choice.
  useEffect(() => {
    const active = (free?.items ?? []).filter((a) => a.status === 'ACTIVE' && fits.some((x) => x.vehicleId === a.vehicle.id));
    let current = true;
    void (async () => {
      for (const a of active) {
        const matches = await api.get<{ items: TripMatch[] }>(`/availabilities/${a.id}/matches`).catch(() => null);
        if (!current || touched.current) return;
        if (matches?.items.some((m) => m.request.id === requestId)) {
          setVehicleId(a.vehicle.id);
          setSource(`free:${a.id}`);
          return;
        }
      }
    })();
    return () => {
      current = false;
    };
  }, [free, fits, requestId]);

  function fields(f: FormData) {
    const priceCentimes = madToCentimes(String(f.get('price') ?? ''));
    return {
      priceCentimes,
      includesLoading: f.get('includesLoading') === 'on',
      includesUnloading: f.get('includesUnloading') === 'on',
      includesTolls: f.get('includesTolls') === 'on',
      extraServices: String(f.get('extraServices') ?? ''),
      notes: String(f.get('notes') ?? ''),
      validHours: Number(f.get('validHours') ?? DEFAULT_OFFER_VALIDITY_HOURS),
    };
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = fields(new FormData(e.currentTarget));
    if (body.priceCentimes === null) return setError(o.invalidPrice);
    const [kind, sourceId] = source.split(':');
    setBusy(true);
    setError(null);
    try {
      if (live && revising) {
        await api.patch(`/offers/${live.id}`, body);
        setRevising(false);
      } else {
        await api.post(`/requests/${requestId}/offers`, { ...body, vehicleId, tripId: kind === 'trip' ? sourceId : null, availabilityId: kind === 'free' ? sourceId : null });
      }
      await refresh();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(id: string) {
    setBusy(true);
    try {
      await api.post(`/offers/${id}/withdraw`);
      await refresh();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  const showForm = !live || revising;

  return (
    <section className="stack">
      <h2>{live ? o.yourOffer : o.make}</h2>
      {offers?.map((offer) => (
        <OfferCard key={offer.id} locale={locale} t={t} offer={offer}>
          {(offer.status === 'PENDING' || offer.status === 'EXPIRED' || offer.status === 'ACCEPTED') && <ChatLink locale={locale} t={t} offerId={offer.id} unread={chats?.byOffer[offer.id]} />}
          {(offer.status === 'PENDING' || offer.status === 'EXPIRED') && !revising && (
            <div className="row-actions">
              <button className="button small" type="button" onClick={() => setRevising(true)}>
                {o.revise}
              </button>
              <button className="button small danger" type="button" disabled={busy} onClick={() => withdraw(offer.id)}>
                {o.withdraw}
              </button>
            </div>
          )}
        </OfferCard>
      ))}
      {showForm && (
        <form className="card form" onSubmit={submit} key={live?.id ?? 'new'}>
          {!live && (
            <>
              <label>
                {o.vehicle}
                <select value={vehicleId}
                  required
                  onChange={(e) => {
                    touched.current = true;
                    setVehicleId(e.target.value);
                    setSource('');
                  }}
                >
                  {fits.map((f) => (
                    <option key={f.vehicleId} value={f.vehicleId}>
                      {t.categories[f.category]} · {f.plateNumber} · {f.loadPercent}%
                    </option>
                  ))}
                </select>
              </label>
              {(vehicleTrips.length > 0 || available) && (
                <label>
                  {t.source.label}
                  <select value={source}
                    onChange={(e) => {
                      touched.current = true;
                      setSource(e.target.value);
                    }}
                  >
                    <option value="">{t.source.none}</option>
                    {available && (
                      <option value={`free:${available.id}`}>
                        📍 {t.availability.now} · {locale === 'ar' ? available.city.nameAr : available.city.nameFr} · {available.availableKg} {t.requests.kg}
                      </option>
                    )}
                    {vehicleTrips.map((tr) => (
                      <option key={tr.id} value={`trip:${tr.id}`}>
                        {tr.isReturn ? '↩ ' : ''}
                        {locale === 'ar' ? tr.origin.nameAr : tr.origin.nameFr} → {locale === 'ar' ? tr.destination.nameAr : tr.destination.nameFr} · {tr.departureDate} · {tr.availableKg} {t.requests.kg}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          <label>
            {o.price}
            <input
              name="price"
              inputMode="decimal"
              required
              placeholder={o.priceHint}
              defaultValue={live ? String(live.priceCentimes / 100) : ''}
            />
            {live?.counterPriceCentimes != null && (
              <small className="muted">
                {o.counterPrice} ({o.by.customer}): {formatMad(live.counterPriceCentimes, locale)}
              </small>
            )}
          </label>
          <label className="choice">
            <input type="checkbox" name="includesLoading" defaultChecked={live?.includesLoading} />
            {o.includesLoading}
          </label>
          <label className="choice">
            <input type="checkbox" name="includesUnloading" defaultChecked={live?.includesUnloading} />
            {o.includesUnloading}
          </label>
          <label className="choice">
            <input type="checkbox" name="includesTolls" defaultChecked={live?.includesTolls} />
            {o.includesTolls}
          </label>
          <label>
            {o.extraServices} <small>{t.common.optional}</small>
            <input name="extraServices" maxLength={300} defaultValue={live?.extraServices ?? ''} />
          </label>
          <label>
            {o.notes} <small>{t.common.optional}</small>
            <textarea name="notes" maxLength={500} defaultValue={live?.notes ?? ''} />
            <small className="muted">{o.contactHint}</small>
          </label>
          <label>
            {o.validity}
            <select name="validHours" defaultValue={DEFAULT_OFFER_VALIDITY_HOURS}>
              {OFFER_VALIDITY_HOURS.map((h) => (
                <option key={h} value={h}>
                  {validityLabel(t, h)}
                </option>
              ))}
            </select>
          </label>
          <div className="row-actions">
            <button className="button primary" type="submit" disabled={busy || !vehicleId}>
              {busy ? t.form.working : live ? o.saveRevision : o.send}
            </button>
            {revising && (
              <button className="button" type="button" onClick={() => setRevising(false)}>
                {t.common.back}
              </button>
            )}
          </div>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
