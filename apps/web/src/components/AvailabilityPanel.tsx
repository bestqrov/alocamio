'use client';

import { useState, type FormEvent } from 'react';
import { AVAILABILITY_HOURS, CARGO_CATEGORIES, DEFAULT_AVAILABILITY_HOURS, DEFAULT_DETOUR_KM, DETOUR_CHOICES_KM } from '@alocamio/shared/constants';
import { nearestCity } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { Availability, CityOption, Vehicle } from '@/lib/types';
import { errorMessage } from './errors';
import { CarrierMatches } from './MatchesPanel';
import { dateTime } from './OfferCard';
import { cityLabel } from './RequestsList';

export function DetourSelect({ t }: { t: Dictionary }) {
  return (
    <label>
      {t.tripMore.detour}
      <select name="maxDetourKm" defaultValue={DEFAULT_DETOUR_KM}>
        {DETOUR_CHOICES_KM.map((n) => (
          <option key={n} value={n}>
            {t.tripMore.km.replace('{n}', String(n))}
          </option>
        ))}
      </select>
    </label>
  );
}

/** "I am available now": where, towards where (or anywhere), for how long. The rest is optional. */
export function AvailabilityForm({ locale, t, vehicles, cities, onCreated, onCancel }: { locale: Locale; t: Dictionary; vehicles: Vehicle[]; cities: CityOption[]; onCreated: (a: Availability) => void; onCancel: () => void }) {
  const x = t.availability;
  const [cityId, setCityId] = useState(0);
  const [position, setPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function locate() {
    const failed = () => {
      setLocating(false);
      setNote(x.locateFailed);
    };
    if (!navigator.geolocation) return failed();
    setLocating(true);
    setNote(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // About 1 km is all that leaves the phone.
        const here = { lat: Math.round(coords.latitude * 100) / 100, lng: Math.round(coords.longitude * 100) / 100 };
        const near = nearestCity(cities, here);
        if (!near || near.km > 100) return failed();
        setLocating(false);
        setCityId(near.city.id);
        setPosition(here);
        setNote(x.located.replace('{city}', cityLabel(near.city, locale)));
      },
      failed,
      { timeout: 15_000, maximumAge: 300_000 },
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const from = String(f.get('availableFrom') ?? '');
    setBusy(true);
    setError(null);
    try {
      onCreated(
        await api.post<Availability>('/availabilities', {
          vehicleId: String(f.get('vehicleId')),
          cityId,
          ...(position ?? {}),
          destinationCityId: Number(f.get('destinationCityId')) || null,
          hours: Number(f.get('hours')),
          maxDetourKm: Number(f.get('maxDetourKm')),
          ...(f.get('capacityKg') ? { capacityKg: Number(f.get('capacityKg')) } : {}),
          acceptedCategories: f.getAll('acceptedCategories').map(String),
          // Typed as Moroccan time, which is GMT all year.
          availableFrom: from ? new Date(`${from}Z`).toISOString() : null,
        }),
      );
    } catch (err) {
      setError(errorMessage(t, err));
      setBusy(false);
    }
  }

  const options = cities.map((c) => (
    <option key={c.id} value={c.id}>
      {cityLabel(c, locale)}
    </option>
  ));

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{x.button}</h2>
      <p className="muted">{x.hint}</p>
      <label>
        {t.trips.vehicle}
        <select name="vehicleId" required>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {t.categories[v.category]} · {v.plateNumber}
            </option>
          ))}
        </select>
      </label>
      <label>
        {x.where}
        <select
          name="cityId"
          required
          value={cityId || ''}
          onChange={(e) => {
            setCityId(Number(e.target.value));
            setPosition(null);
            setNote(null);
          }}
        >
          <option value="">{t.requests.chooseCity}</option>
          {options}
        </select>
      </label>
      <button className="button" type="button" onClick={locate} disabled={locating}>
        📍 {locating ? x.locating : x.locate}
      </button>
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
      <label>
        {x.to}
        <select name="destinationCityId" defaultValue="">
          <option value="">{x.anywhere}</option>
          {options}
        </select>
      </label>
      <label>
        {x.duration}
        <select name="hours" defaultValue={DEFAULT_AVAILABILITY_HOURS}>
          {AVAILABILITY_HOURS.map((h) => (
            <option key={h} value={h}>
              {t.offers.hours.replace('{n}', String(h))}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>{x.more}</summary>
        <div className="form">
          <DetourSelect t={t} />
          <label>
            {t.trips.capacity}
            <input type="number" name="capacityKg" inputMode="numeric" min={1} />
          </label>
          <label>
            {x.from}
            <input type="datetime-local" name="availableFrom" />
            <small className="muted">{x.fromHint}</small>
          </label>
          <fieldset className="choices">
            <legend>
              {t.trips.categories} <small className="muted">({t.trips.anyCategory})</small>
            </legend>
            <div className="tags">
              {CARGO_CATEGORIES.map((c) => (
                <label key={c} className="tag">
                  <input type="checkbox" name="acceptedCategories" value={c} /> {t.cargoCategories[c]}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </details>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row-actions">
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? t.form.working : x.submit}
        </button>
        <button className="button" type="button" onClick={onCancel}>
          {t.common.cancel}
        </button>
      </div>
    </form>
  );
}

/** The carrier's vehicles announced as free: extend, end, and see the loads around. */
export function AvailabilityList({ locale, t, items, open, onChanged }: { locale: Locale; t: Dictionary; items: Availability[]; open: string | null; onChanged: () => Promise<void> }) {
  const x = t.availability;
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      await onChanged();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <ul className="list">
        {items.map((a) => {
          const later = new Date(a.availableFrom).getTime() > Date.now();
          const visible = (shown ?? open) === a.id;
          return (
            <li key={a.id} className="card">
              <div className="row">
                <strong>
                  📍 {cityLabel(a.city, locale)} → {a.destination ? cityLabel(a.destination, locale) : x.anywhere}
                </strong>
                <span className={`badge ${later ? 'pending' : 'verified'}`}>{later ? x.scheduled : x.active}</span>
              </div>
              <p className="muted">
                {t.categories[a.vehicle.category]} {a.vehicle.plateNumber} · {a.availableKg} {t.requests.kg} {t.trips.available}
              </p>
              <p>
                {later && `${x.since} ${dateTime(a.availableFrom, locale)} · `}
                {x.until} {dateTime(a.availableUntil, locale)}
              </p>
              <div className="row-actions">
                <button className="button small primary" type="button" onClick={() => setShown(visible ? '' : a.id)}>
                  {visible ? t.matching.hideMatches : t.matching.showMatches}
                </button>
                <button className="button small" type="button" disabled={busy} onClick={() => void act(() => api.patch(`/availabilities/${a.id}`, { hours: 24 }))}>
                  {x.extend}
                </button>
                <button className="button small danger" type="button" disabled={busy} onClick={() => void act(() => api.post(`/availabilities/${a.id}/end`))}>
                  {x.end}
                </button>
              </div>
              {visible && <CarrierMatches locale={locale} t={t} source={`/availabilities/${a.id}`} empty={x.none} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}
