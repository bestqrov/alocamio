'use client';

import { useState, type FormEvent } from 'react';
import { CARGO_CATEGORIES, MAX_FLEXIBLE_DAYS } from '@alocamio/shared/constants';
import { moroccoToday } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { Availability, CityOption, Page, Trip, Vehicle } from '@/lib/types';
import { useCities } from '@/lib/use-cities';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { cityLabel } from './RequestsList';
import { AvailabilityForm, AvailabilityList, DetourSelect } from './AvailabilityPanel';
import { CarrierMatches } from './MatchesPanel';
import { EmptyReturnForm } from './ReturnTrip';
import { RoutePicker, knownRoutes } from './RoutePicker';
import { VoiceCapture } from './VoiceCapture';

/** Announce a free vehicle or a trip (including return trips) with spare capacity, and manage them. */
export function TripsView({ locale, t, startReturn = false, startFree = false }: { locale: Locale; t: Dictionary; startReturn?: boolean; startFree?: boolean }) {
  const tr = t.trips;
  const { data: trips, reload } = useLoad<Page<Trip>>('/trips/mine?pageSize=100', locale);
  const { data: free, reload: reloadFree } = useLoad<Page<Availability>>('/availabilities/mine?pageSize=100', locale);
  const { data: vehicles } = useLoad<Page<Vehicle>>('/vehicles?pageSize=100', locale);
  const cities = useCities(locale);
  const [announcing, setAnnouncing] = useState(startFree);
  const [newest, setNewest] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [returning, setReturning] = useState(startReturn);
  const [ends, setEnds] = useState({ originCityId: 0, destinationCityId: 0 });
  const [via, setVia] = useState<number[]>([]);
  const [byVoice, setByVoice] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [departing, setDeparting] = useState<string | null>(null);
  const [matchesFor, setMatchesFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const verified = (vehicles?.items ?? []).filter((v) => v.status === 'VERIFIED');
  const active = (free?.items ?? []).filter((a) => a.status === 'ACTIVE');
  // One announcement per vehicle.
  const idle = verified.filter((v) => !active.some((a) => a.vehicle.id === v.id));

  /** A new pair of cities starts from its usual road. */
  function pickCity(name: 'originCityId' | 'destinationCityId', id: number) {
    const next = { ...ends, [name]: id };
    setEnds(next);
    setVia(knownRoutes(cities ?? [], next.originCityId, next.destinationCityId)[0]?.via ?? []);
  }

  function closeForm() {
    setCreating(false);
    setEnds({ originCityId: 0, destinationCityId: 0 });
    setVia([]);
  }

  async function onAnnounced(a: Availability) {
    setAnnouncing(false);
    setNewest(a.id);
    await reloadFree();
  }

  /** depart: hidden from customers. complete: over. */
  async function advance(id: string, step: 'depart' | 'complete') {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/trips/${id}/${step}`);
      setDeparting(null);
      setMatchesFor(null);
      await reload();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function onReturnCreated(trip: Trip) {
    setReturning(false);
    await reload();
    setMatchesFor(trip.id);
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      vehicleId: String(f.get('vehicleId')),
      ...ends,
      viaCityIds: via,
      departureDate: String(f.get('departureDate')),
      flexibleDays: Number(f.get('flexibleDays') || 0),
      departureTimeFrom: String(f.get('departureTimeFrom') || '') || null,
      departureTimeTo: String(f.get('departureTimeTo') || '') || null,
      capacityKg: Number(f.get('capacityKg')),
      isReturn: f.get('isReturn') === 'on',
      maxDetourKm: Number(f.get('maxDetourKm')),
      acceptsAlongRoute: f.get('acceptsAlongRoute') === 'on',
      returnDate: String(f.get('returnDate') || '') || null,
      acceptedCategories: f.getAll('acceptedCategories').map(String),
      notes: String(f.get('notes') ?? ''),
    };
    setBusy(true);
    setError(null);
    try {
      await api.post('/trips', body);
      closeForm();
      await reload();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    try {
      await api.post(`/trips/${id}/cancel`, { reason: String(new FormData(e.currentTarget).get('reason') ?? '') });
      setCancelling(null);
      await reload();
    } catch (err) {
      setError(errorMessage(t, err));
    }
  }

  const citySelect = (name: 'originCityId' | 'destinationCityId', label: string) => (
    <label>
      {label}
      <select name={name} required value={ends[name] || ''} onChange={(e) => pickCity(name, Number(e.target.value))}>
        <option value="">{t.requests.chooseCity}</option>
        {cities?.map((c) => (
          <option key={c.id} value={c.id}>
            {cityLabel(c, locale)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="stack">
      {!creating && !byVoice && !returning && !announcing && (
        <div className="row-actions">
          <button className="button primary" type="button" onClick={() => setAnnouncing(true)} disabled={vehicles !== null && free !== null && idle.length === 0}>
            📍 {t.availability.button}
          </button>
          <button className="button" type="button" onClick={() => setReturning(true)} disabled={vehicles !== null && verified.length === 0}>
            ↩ {t.returns.button}
          </button>
          <button className="button" type="button" onClick={() => setCreating(true)} disabled={vehicles !== null && verified.length === 0}>
            + {tr.new}
          </button>
          <button className="button" type="button" onClick={() => setByVoice(true)} disabled={vehicles !== null && verified.length === 0}>
            {t.voice.byVoice}
          </button>
        </div>
      )}
      {announcing && cities && free && idle.length > 0 && <AvailabilityForm locale={locale} t={t} vehicles={idle} cities={cities} onCreated={(a) => void onAnnounced(a)} onCancel={() => setAnnouncing(false)} />}
      {active.length > 0 && <AvailabilityList locale={locale} t={t} items={active} open={newest} onChanged={reloadFree} />}
      {returning && cities && verified.length > 0 && <EmptyReturnForm locale={locale} t={t} vehicles={verified} cities={cities} onCreated={(trip) => void onReturnCreated(trip)} onCancel={() => setReturning(false)} />}
      {byVoice && (
        <>
          <VoiceCapture locale={locale} t={t} purpose="TRIP" onDone={() => void reload()} />
          <button className="button" type="button" onClick={() => setByVoice(false)}>
            {t.common.cancel}
          </button>
        </>
      )}
      {vehicles && verified.length === 0 && <p className="muted">{tr.noVehicle}</p>}
      {creating && (
        <form className="card form" onSubmit={create}>
          <label>
            {tr.vehicle}
            <select name="vehicleId" required>
              {verified.map((v) => (
                <option key={v.id} value={v.id}>
                  {t.categories[v.category]} · {v.plateNumber} · {v.maxWeightKg} {t.requests.kg}
                </option>
              ))}
            </select>
          </label>
          {citySelect('originCityId', tr.origin)}
          {citySelect('destinationCityId', tr.destination)}
          {cities && ends.originCityId > 0 && ends.destinationCityId > 0 && ends.originCityId !== ends.destinationCityId && (
            <RoutePicker locale={locale} t={t} cities={cities} from={ends.originCityId} to={ends.destinationCityId} via={via} onChange={setVia} />
          )}
          <label className="choice">
            <input type="checkbox" name="acceptsAlongRoute" defaultChecked />
            {t.tripMore.along}
          </label>
          <DetourSelect t={t} />
          <label className="choice">
            <input type="checkbox" name="isReturn" />
            {tr.isReturn}
          </label>
          <div className="grid3">
            <label>
              {tr.date}
              <input type="date" name="departureDate" min={moroccoToday()} required />
            </label>
            <label>
              {t.requests.timeFrom}
              <input type="time" name="departureTimeFrom" />
            </label>
            <label>
              {t.requests.timeTo}
              <input type="time" name="departureTimeTo" />
            </label>
          </div>
          <div className="grid3">
            <label>
              {t.requests.flexibleDays}
              <input type="number" name="flexibleDays" min={0} max={MAX_FLEXIBLE_DAYS} defaultValue={0} />
            </label>
            <label>
              {tr.capacity}
              <input type="number" name="capacityKg" inputMode="numeric" min={1} required />
            </label>
          </div>
          <label>
            {t.tripMore.returnDate} <small>{t.common.optional}</small>
            <input type="date" name="returnDate" min={moroccoToday()} />
            <small className="muted">{t.tripMore.returnHint}</small>
          </label>
          <fieldset className="choices">
            <legend>
              {tr.categories} <small className="muted">({tr.anyCategory})</small>
            </legend>
            <div className="tags">
              {CARGO_CATEGORIES.map((c) => (
                <label key={c} className="tag">
                  <input type="checkbox" name="acceptedCategories" value={c} /> {t.cargoCategories[c]}
                </label>
              ))}
            </div>
          </fieldset>
          <label>
            {t.requests.notes} <small>{t.common.optional}</small>
            <textarea name="notes" maxLength={500} />
          </label>
          <div className="row-actions">
            <button className="button primary" type="submit" disabled={busy}>
              {busy ? t.form.working : tr.publish}
            </button>
            <button className="button" type="button" onClick={closeForm}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {trips && trips.items.length === 0 && <p className="muted">{tr.empty}</p>}
      <ul className="list">
        {trips?.items.map((trip) => (
          <li key={trip.id} className="card">
            <div className="row">
              <strong>
                {trip.isReturn && '↩ '}
                {cityLabel(trip.origin, locale)} → {cityLabel(trip.destination, locale)}
              </strong>
              <span className={`badge ${trip.expired ? 'pending' : trip.status.toLowerCase()}`}>{trip.expired ? t.tripMore.expired : tr.status[trip.status]}</span>
            </div>
            <p className="muted">
              📅 {trip.departureDate}
              {trip.flexibleDays > 0 && ` ${t.requests.flexible.replace('{n}', String(trip.flexibleDays))}`} · {t.categories[trip.vehicle.category]} {trip.vehicle.plateNumber}
            </p>
            <p>
              {trip.availableKg} {t.requests.kg} {tr.available} · {trip.reservedKg} {t.requests.kg} {tr.reserved}
            </p>
            {trip.via.length > 0 && (
              <p className="muted">
                {t.routes.via}: {trip.via.map((c) => cityLabel(c, locale)).join(locale === 'ar' ? ' ← ' : ' → ')}
              </p>
            )}
            {trip.expired && <p className="muted">{t.tripMore.expiredHint}</p>}
            {trip.acceptedCategories.length > 0 && <p className="muted">{trip.acceptedCategories.map((c) => t.cargoCategories[c]).join(', ')}</p>}
            {(trip.status === 'OPEN' || trip.status === 'DEPARTED') && cancelling !== trip.id && departing !== trip.id && (
              <div className="row-actions">
                {trip.status === 'OPEN' && !trip.expired && (
                  <button className="button small primary" type="button" onClick={() => setMatchesFor(matchesFor === trip.id ? null : trip.id)}>
                    {matchesFor === trip.id ? t.matching.hideMatches : t.matching.showMatches}
                  </button>
                )}
                {trip.status === 'OPEN' && !trip.expired ? (
                  <button className="button small" type="button" onClick={() => setDeparting(trip.id)}>
                    {t.tripMore.depart}
                  </button>
                ) : (
                  <button className="button small" type="button" disabled={busy} onClick={() => void advance(trip.id, 'complete')}>
                    {t.tripMore.complete}
                  </button>
                )}
                {trip.status === 'OPEN' && (
                  <button className="button small danger" type="button" onClick={() => setCancelling(trip.id)}>
                    {tr.cancel}
                  </button>
                )}
              </div>
            )}
            {departing === trip.id && (
              <div className="form">
                <p>{t.tripMore.departHint}</p>
                <div className="row-actions">
                  <button className="button primary" type="button" disabled={busy} onClick={() => void advance(trip.id, 'depart')}>
                    {t.tripMore.depart}
                  </button>
                  <button className="button" type="button" onClick={() => setDeparting(null)}>
                    {t.common.back}
                  </button>
                </div>
              </div>
            )}
            {matchesFor === trip.id && <CarrierMatches locale={locale} t={t} source={`/trips/${trip.id}`} empty={t.matching.noneForTrip} />}
            {cancelling === trip.id && (
              <form className="form" onSubmit={(e) => cancel(e, trip.id)}>
                <label>
                  {tr.cancelReason}
                  <input name="reason" required minLength={3} maxLength={500} />
                </label>
                <div className="row-actions">
                  <button className="button danger" type="submit">
                    {tr.cancel}
                  </button>
                  <button className="button" type="button" onClick={() => setCancelling(null)}>
                    {t.common.back}
                  </button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
