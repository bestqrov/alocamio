'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { moroccoToday } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { CityOption, ReturnSuggestion, Trip, Vehicle } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { cityLabel } from './RequestsList';

/** "Going back empty?": from, to, when. The usual road and the vehicle's full payload are announced. */
export function EmptyReturnForm({ locale, t, vehicles, cities, onCreated, onCancel }: { locale: Locale; t: Dictionary; vehicles: Vehicle[]; cities: CityOption[]; onCreated: (trip: Trip) => void; onCancel: () => void }) {
  const x = t.returns;
  const [picked, setPicked] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const vehicle = vehicles.find((v) => v.id === picked) ?? vehicles[0];

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!vehicle) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      onCreated(
        await api.post<Trip>('/trips', {
          vehicleId: vehicle.id,
          originCityId: Number(f.get('from')),
          destinationCityId: Number(f.get('to')),
          departureDate: String(f.get('date')),
          capacityKg: vehicle.maxWeightKg,
          isReturn: true,
        }),
      );
    } catch (err) {
      setError(errorMessage(t, err));
      setBusy(false);
    }
  }

  const city = (name: string, label: string) => (
    <label>
      {label}
      <select name={name} required defaultValue="">
        <option value="">{t.requests.chooseCity}</option>
        {cities.map((c) => (
          <option key={c.id} value={c.id}>
            {cityLabel(c, locale)}
          </option>
        ))}
      </select>
    </label>
  );

  if (!vehicle) return null;
  return (
    <form className="card form" onSubmit={submit}>
      <h2>{x.title}</h2>
      {vehicles.length > 1 && (
        <label>
          {t.trips.vehicle}
          <select value={vehicle.id} onChange={(e) => setPicked(e.target.value)}>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {t.categories[v.category]} · {v.plateNumber}
              </option>
            ))}
          </select>
        </label>
      )}
      {city('from', x.from)}
      {city('to', x.to)}
      <label>
        {x.when}
        <input type="date" name="date" min={moroccoToday()} defaultValue={moroccoToday()} required />
      </label>
      <p className="muted">{x.capacity.replace('{kg}', String(vehicle.maxWeightKg))}</p>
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

/** On an intercity booking: announce the way back in one tap. Nothing is announced without that tap. */
export function ReturnSuggestionCard({ locale, t, bookingId }: { locale: Locale; t: Dictionary; bookingId: string }) {
  const x = t.returns;
  const { data } = useLoad<{ suggestion: ReturnSuggestion | null }>(`/trips/return-suggestion/${bookingId}`, locale);
  const [date, setDate] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = data?.suggestion;
  if (!s) return null;

  async function announce(v: ReturnSuggestion) {
    setBusy(true);
    setError(null);
    try {
      await api.post('/trips', { vehicleId: v.vehicleId, originCityId: v.origin.id, destinationCityId: v.destination.id, departureDate: date ?? v.departureDate, capacityKg: v.capacityKg, isReturn: true });
      setDone(true);
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card form">
      <h2>↩ {x.afterBooking}</h2>
      {done ? (
        <>
          <p role="status">{x.announced}</p>
          <Link className="button primary" href={`/${locale}/trips`}>
            {x.seeLoads}
          </Link>
        </>
      ) : (
        <>
          <p>{x.afterBookingText.replace('{from}', cityLabel(s.origin, locale)).replace('{to}', cityLabel(s.destination, locale))}</p>
          <label>
            {t.trips.date}
            <input type="date" min={s.earliestDate} value={date ?? s.departureDate} onChange={(e) => setDate(e.target.value || null)} />
          </label>
          <p className="muted">{x.capacity.replace('{kg}', String(s.capacityKg))}</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary" type="button" disabled={busy} onClick={() => void announce(s)}>
            {busy ? t.form.working : x.announce}
          </button>
        </>
      )}
    </section>
  );
}
