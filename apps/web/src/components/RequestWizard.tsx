'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CargoItemInput, MovingInput, RequestDraftInput } from '@alocamio/shared';
import {
  CARGO_PURPOSES,
  LIGHT_LOAD_MAX_KG,
  LOADING_RESPONSIBILITIES,
  MAX_CARGO_ITEMS,
  MAX_FLEXIBLE_DAYS,
  MOVING_SIZE_M3,
  PURPOSE_CATEGORIES,
  PURPOSE_UNIT,
  VEHICLE_CATEGORIES,
  type CargoPurpose,
} from '@alocamio/shared/constants';
import { cityOfPlace, geoKm, moroccoToday, movingWeightKg, needsDimensions, publishProblems, purposeOf, serviceTypeOf, suggestVehicle } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import { clearDraft, readDraft, syncDraft, writeDraft, type LocalDraft } from '@/lib/request-draft';
import type { City, Estimate, OwnerRequest, RequestMedia } from '@/lib/types';
import { useCities } from '@/lib/use-cities';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { MediaGallery } from './MediaGallery';
import { EstimateCard } from './EstimateCard';
import { CargoItemFields, coldFor, isCold } from './CargoItemFields';
import { MovingForm } from './MovingForm';

type Item = CargoItemInput;
type Side = 'pickup' | 'dropoff';
/** Loaded only when someone opens it. */
const MapPicker = dynamic(() => import('./MapPicker'), { ssr: false });

const blankItem = (purpose: CargoPurpose = 'GOODS'): Item => {
  const category = PURPOSE_CATEGORIES[purpose][0]!;
  return { category, description: '', quantity: 1, quantityUnit: PURPOSE_UNIT[purpose], weightKg: 0, weightIsEstimate: true, dimensionsAreEstimate: true, requiresRefrigeration: isCold(category) };
};
const NEW_MOVING: MovingInput = { kind: 'FULL', size: null, volumeM3: null, pickupFloor: null, dropoffFloor: null, helpers: 0 };
const ICONS: Record<CargoPurpose, string> = { MOVING: '🏠', FURNITURE: '🛋️', PARCEL: '📦', SHOPPING: '🛍️', BUILDING: '🧱', FARM: '🥕', COLD: '❄️', GOODS: '🚚' };

const numOrNull = (v: string): number | null => (v.trim() === '' ? null : Number(v));

/** Server request → editable draft (only the fields the API accepts). */
function toDraft(r: OwnerRequest): RequestDraftInput {
  return {
    pickupCityId: r.pickupCityId,
    pickupAddress: r.pickupAddress,
    pickupLat: r.pickupLat,
    pickupLng: r.pickupLng,
    dropoffCityId: r.dropoffCityId,
    dropoffAddress: r.dropoffAddress,
    dropoffLat: r.dropoffLat,
    dropoffLng: r.dropoffLng,
    pickupDate: r.pickupDate,
    pickupTimeFrom: r.pickupTimeFrom,
    pickupTimeTo: r.pickupTimeTo,
    flexibleDays: r.flexibleDays,
    preferredVehicleCategory: r.preferredVehicleCategory,
    needsLoading: r.needsLoading,
    needsUnloading: r.needsUnloading,
    loadingBy: r.loadingBy,
    notes: r.notes,
    declaresRestrictedGoods: r.declaresRestrictedGoods,
    items: r.items.map(({ position: _p, ...i }) => i),
    moving: r.moving,
  };
}

const storage = () => window.localStorage;
const isNetwork = (e: unknown) => e instanceof ApiError && e.status === 0;
/** What the server receives: a line the customer has not started is left out, and a missing description says the category. */
const sendable = (d: RequestDraftInput, t: Dictionary): RequestDraftInput => ({
  ...d,
  items: d.items?.filter((i) => i.weightKg || i.description.trim()).map((i) => (i.description.trim().length > 1 ? i : { ...i, description: t.cargoCategories[i.category] })),
});

/** Step-by-step request form. Every change is kept on the device first, so nothing is lost offline. */
export function RequestWizard({ locale, t, id }: { locale: Locale; t: Dictionary; id?: string }) {
  const router = useRouter();
  const r = t.requests;
  const cities = useCities(locale);
  const [local, setLocal] = useState<LocalDraft | null>(null);
  const [media, setMedia] = useState<RequestMedia[]>([]);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [changing, setChanging] = useState(false);
  const [mapFor, setMapFor] = useState<Side | null>(null);
  const syncing = useRef(false);

  const transport = useMemo(
    () => ({
      create: (d: RequestDraftInput) => api.post<OwnerRequest>('/requests', sendable(d, t)),
      replace: (rid: string, d: RequestDraftInput) => api.put<OwnerRequest>(`/requests/${rid}`, sendable(d, t)),
    }),
    [t],
  );

  // Initial state: the device copy wins while it has unsent changes; otherwise the server's.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const saved = readDraft(storage());
      if (!id) {
        // Unsent edits of an existing draft are never overwritten: resume that draft instead.
        if (saved?.requestId && saved.dirty) return router.replace(`/${locale}/requests/${saved.requestId}/edit`);
        setLocal(saved && saved.requestId === null ? saved : writeDraft(storage(), { requestId: null, draft: { items: [] }, step: 0, dirty: false }));
        return;
      }
      try {
        const server = await api.get<OwnerRequest>(`/requests/${id}`);
        if (!alive) return;
        if (server.status !== 'DRAFT') return router.replace(`/${locale}/requests/${id}`);
        setMedia(server.media);
        if (saved?.requestId === id && saved.dirty) return setLocal(saved);
        const draft = toDraft(server);
        // What to transport was chosen, but nothing about it filled in yet.
        const purpose = saved?.requestId === id ? saved.purpose : undefined;
        if (!draft.items?.length && purpose) draft.items = [blankItem(purpose)];
        setLocal(writeDraft(storage(), { requestId: id, draft, step: saved?.requestId === id ? saved.step : 0, dirty: false, purpose }));
      } catch (err) {
        if (saved?.requestId === id) setLocal(saved);
        else setMessage({ kind: 'error', text: errorMessage(t, err) });
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, locale, router, t]);

  const update = useCallback((patch: Partial<RequestDraftInput>) => {
    setLocal((cur) => (cur ? writeDraft(storage(), { ...cur, draft: { ...cur.draft, ...patch }, dirty: true }) : cur));
  }, []);

  const setStep = (step: number) => setLocal((cur) => (cur ? writeDraft(storage(), { ...cur, step }) : cur));

  const sync = useCallback(async (): Promise<LocalDraft | null> => {
    const cur = readDraft(storage());
    if (!cur || syncing.current) return cur;
    syncing.current = true;
    setBusy(true);
    try {
      const res = await syncDraft(storage(), cur, transport, isNetwork);
      setLocal(res.local);
      if (res.ok) {
        setMessage({ kind: 'ok', text: r.savedDraft });
        if (!id && res.local.requestId) router.replace(`/${locale}/requests/${res.local.requestId}/edit`);
        return res.local;
      }
      setMessage({ kind: res.offline ? 'info' : 'error', text: res.offline ? r.offlineSaved : errorMessage(t, res.error) });
      return null;
    } finally {
      syncing.current = false;
      setBusy(false);
    }
  }, [id, locale, r, router, t, transport]);

  // Back online: send what was kept on the device.
  useEffect(() => {
    const onOnline = () => {
      if (readDraft(storage())?.dirty) void sync();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [sync]);

  // Reference price of the saved draft, refreshed after each sync.
  const estimatePath = local?.step === 4 && local.requestId && !local.dirty ? `/requests/${local.requestId}/estimate?at=${encodeURIComponent(local.updatedAt)}` : null;
  const { data: estimate } = useLoad<Estimate | null>(estimatePath, locale);

  const draft = local?.draft;
  const items = draft?.items ?? [];
  const totalWeight = items.reduce((s, i) => s + (Number(i.weightKg) || 0), 0);
  const cityOf = (cid: number | null | undefined) => cities?.find((c) => c.id === cid);
  const pickupCity = cityOf(draft?.pickupCityId);
  const service = serviceTypeOf(pickupCity, cityOf(draft?.dropoffCityId), draft?.preferredVehicleCategory);
  const notOpenYet = !!service && !!pickupCity && !pickupCity.services.includes(service);
  const suggested = suggestVehicle(totalWeight, service, items, draft?.moving?.volumeM3 ?? 0);
  const isMoving = items.some((i) => i.category === 'MOVING');
  const purpose = isMoving ? 'MOVING' : purposeOf(items[0]?.category);
  const problems = draft ? publishProblems({ ...draft, flexibleDays: draft.flexibleDays ?? 0, needsLoading: !!draft.needsLoading, needsUnloading: !!draft.needsUnloading, declaresRestrictedGoods: !!draft.declaresRestrictedGoods, items: sendable(draft, t).items as never, moving: draft.moving as never }, moroccoToday()) : [];

  if (!local || !draft) return message ? <p className="error" role="alert">{message.text}</p> : <p>{t.account.loading}</p>;

  const step = local.step;
  const cityName = (c: City) => (locale === 'ar' ? c.nameAr : c.nameFr);
  const asksSize = (it: Item) => needsDimensions(it, { totalWeightKg: totalWeight, preferredVehicleCategory: draft.preferredVehicleCategory });
  const setItem = (k: number, patch: Partial<Item>) => update({ items: items.map((it, j) => (j === k ? { ...it, ...patch } : it)) });

  /** The move sets its own cargo line: weight from the volume, and who carries from the number of helpers. */
  function setMoving(moving: MovingInput) {
    const labels: string[] = Object.values(t.moving.kinds);
    const carried = (moving.helpers ?? 0) > 0;
    update({
      moving,
      items: items.map((i) =>
        i.category === 'MOVING'
          ? { ...i, weightKg: movingWeightKg(moving.volumeM3 ?? MOVING_SIZE_M3.FEW), weightIsEstimate: true, description: !i.description || labels.includes(i.description) ? t.moving.kinds[moving.kind] : i.description }
          : i,
      ),
      needsLoading: carried,
      needsUnloading: carried,
      loadingBy: carried ? 'CARRIER' : null,
    });
  }

  function choose(next: CargoPurpose) {
    setChanging(false);
    setMessage(null);
    if (next === purpose) return;
    if (next === 'MOVING') {
      update({
        items: [{ ...blankItem('MOVING'), description: t.moving.kinds.FULL, weightKg: movingWeightKg(MOVING_SIZE_M3.FEW) }],
        moving: NEW_MOVING,
        preferredVehicleCategory: null,
        needsLoading: false,
        needsUnloading: false,
        loadingBy: null,
      });
    } else {
      const [first, ...others] = items.filter((i) => i.category !== 'MOVING');
      const category = PURPOSE_CATEGORIES[next][0]!;
      update({
        items: [first ? { ...first, category, quantityUnit: PURPOSE_UNIT[next], ...coldFor(category, first.category) } : blankItem(next), ...others],
        moving: null,
        ...(isMoving ? { needsLoading: false, needsUnloading: false, loadingBy: null } : {}),
      });
    }
    setLocal((cur) => (cur ? writeDraft(storage(), { ...cur, purpose: next }) : cur));
  }

  const placeOf = (which: Side) => {
    const [lat, lng] = which === 'pickup' ? [draft.pickupLat, draft.pickupLng] : [draft.dropoffLat, draft.dropoffLng];
    return lat != null && lng != null ? { lat, lng } : null;
  };

  /** An exact place decides its city: a pin near another city would otherwise give a wrong service and price. */
  function pin(which: Side, at: { lat: number; lng: number }) {
    const chosen = cityOf(which === 'pickup' ? draft!.pickupCityId : draft!.dropoffCityId);
    const city = cities ? cityOfPlace(cities, chosen, at) : chosen;
    if (cities && !city) return setMessage({ kind: 'error', text: t.map.outside });
    update(which === 'pickup' ? { pickupLat: at.lat, pickupLng: at.lng, pickupCityId: city?.id } : { dropoffLat: at.lat, dropoffLng: at.lng, dropoffCityId: city?.id });
    setMessage(city && chosen && city.id !== chosen.id ? { kind: 'info', text: t.map.cityChanged.replace('{city}', cityName(city)) } : null);
  }

  /** Another city chosen by hand: a place that is not there is forgotten. */
  function setCity(which: Side, cityId: number | null) {
    const at = placeOf(which);
    const next = cityOf(cityId);
    const keep = !at || (!!next && !!cities && cityOfPlace(cities, next, at)?.id === next.id);
    update(which === 'pickup' ? { pickupCityId: cityId, ...(keep ? {} : { pickupLat: null, pickupLng: null }) } : { dropoffCityId: cityId, ...(keep ? {} : { dropoffLat: null, dropoffLng: null }) });
  }

  function locate(which: Side) {
    if (!navigator.geolocation) return setMessage({ kind: 'error', text: r.locationDenied });
    // Asked only when the user taps the button; read once, never tracked.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1e5) / 1e5;
        const lng = Math.round(pos.coords.longitude * 1e5) / 1e5;
        pin(which, { lat, lng });
      },
      () => setMessage({ kind: 'error', text: r.locationDenied }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  async function publish() {
    const saved = local?.dirty || !local?.requestId ? await sync() : local;
    if (!saved?.requestId) return;
    setBusy(true);
    try {
      await api.post(`/requests/${saved.requestId}/publish`, { confirmed: true });
      clearDraft(storage());
      router.push(`/${locale}/requests/${saved.requestId}`);
    } catch (err) {
      setMessage({ kind: 'error', text: errorMessage(t, err) });
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    clearDraft(storage());
    router.push(`/${locale}/requests`);
  }

  const place = (which: Side) => {
    const cityKey = which === 'pickup' ? 'pickupCityId' : 'dropoffCityId';
    const addrKey = which === 'pickup' ? 'pickupAddress' : 'dropoffAddress';
    const known = !!placeOf(which);
    return (
      <fieldset className="card form">
        <legend className="big">{which === 'pickup' ? r.pickup : r.dropoff}</legend>
        <label>
          {r.city}
          <select value={draft[cityKey] ?? ''} onChange={(e) => setCity(which, numOrNull(e.target.value))} required>
            <option value="">{r.chooseCity}</option>
            {cities?.map((c) => (
              <option key={c.id} value={c.id}>
                {cityName(c)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {r.address} <small>{t.common.optional}</small>
          <input value={draft[addrKey] ?? ''} maxLength={200} onChange={(e) => update({ [addrKey]: e.target.value })} />
        </label>
        <div className="row-actions">
          {!known ? (
            <>
              <button type="button" className="button small" disabled={!draft[cityKey]} onClick={() => setMapFor(which)}>
                🗺️ {t.map.choose}
              </button>
              <button type="button" className="button small" onClick={() => locate(which)}>
                📍 {r.useLocation}
              </button>
            </>
          ) : (
            <>
              <span className="badge verified">✓ {r.locationSet}</span>
              <button type="button" className="button small" onClick={() => setMapFor(which)}>
                🗺️ {t.map.change}
              </button>
              <button type="button" className="button small" onClick={() => update(which === 'pickup' ? { pickupLat: null, pickupLng: null } : { dropoffLat: null, dropoffLng: null })}>
                {r.locationRemove}
              </button>
            </>
          )}
        </div>
      </fieldset>
    );
  };

  // The first question. Everything after it depends on the answer.
  if (step < 2 && (!purpose || changing))
    return (
      <div className="stack">
        <h2 id="purpose">{t.purpose.question}</h2>
        <div className="purposes" role="group" aria-labelledby="purpose">
          {CARGO_PURPOSES.map((p) => (
            <button key={p} type="button" className="card purpose" aria-pressed={p === purpose} onClick={() => choose(p)}>
              <span aria-hidden="true">{ICONS[p]}</span>
              <strong>{t.purpose.names[p]}</strong>
              <small className="muted">{t.purpose.hints[p]}</small>
            </button>
          ))}
        </div>
        {changing && (
          <button type="button" className="button" onClick={() => setChanging(false)}>
            {t.common.cancel}
          </button>
        )}
      </div>
    );

  const [from, to] = [placeOf('pickup'), placeOf('dropoff')];
  const mapCenter = mapFor && (placeOf(mapFor) ?? cityOf(mapFor === 'pickup' ? draft.pickupCityId : draft.dropoffCityId));
  // Nobody needs help to load a small parcel.
  const asksLoading = !isMoving && ((purpose !== 'PARCEL' && purpose !== 'SHOPPING') || totalWeight > LIGHT_LOAD_MAX_KG || !!draft.needsLoading || !!draft.needsUnloading);

  return (
    <div className="stack">
      <ol className="steps" aria-label={r.new}>
        {r.steps.map((label, k) => (
          <li key={label} aria-current={k === step ? 'step' : undefined}>
            <button type="button" onClick={() => setStep(k)} disabled={k === 3 && !local.requestId}>
              {k + 1}. {label}
            </button>
          </li>
        ))}
      </ol>

      {local.dirty && <p className="muted">{r.pendingSync}</p>}

      {step < 2 && purpose && (
        <p className="card row">
          <span>
            {t.purpose.chosen}: <strong>{t.purpose.names[purpose]}</strong>
          </span>
          <button type="button" className="button small" onClick={() => setChanging(true)}>
            {t.purpose.change}
          </button>
        </p>
      )}

      {service && (
        <p className="card">
          {t.services.label}: <strong>{t.services.names[service]}</strong>
        </p>
      )}
      {notOpenYet && (
        <p className="card" role="status">
          {t.services.soon.replace('{service}', t.services.names[service]).replace('{city}', cityName(pickupCity))}
        </p>
      )}

      {step === 0 && (
        <>
          {place('pickup')}
          {place('dropoff')}
          {service && service !== 'INTERCITY' && (
            <p className="muted">{from && to ? t.map.straight.replace('{n}', String(Math.max(1, Math.round(geoKm(from, to))))) : t.map.localHint}</p>
          )}
          {mapFor && mapCenter && (
            <MapPicker
              t={t}
              title={t.map[mapFor]}
              center={mapCenter}
              exact={!!placeOf(mapFor)}
              onPick={(at) => {
                pin(mapFor, at);
                setMapFor(null);
              }}
              onClose={() => setMapFor(null)}
            />
          )}
          {service === 'LOCAL_TRANSPORT' && pickupCity?.services.includes('MOTO_DELIVERY') && <p className="muted">{t.services.motoHint}</p>}
          <fieldset className="card form">
            <label>
              {r.date}
              <input type="date" min={moroccoToday()} value={draft.pickupDate ?? ''} onChange={(e) => update({ pickupDate: e.target.value || null })} required />
            </label>
            <div className="grid3">
              <label>
                {r.timeFrom}
                <input type="time" value={draft.pickupTimeFrom ?? ''} onChange={(e) => update({ pickupTimeFrom: e.target.value || null })} />
              </label>
              <label>
                {r.timeTo}
                <input type="time" value={draft.pickupTimeTo ?? ''} onChange={(e) => update({ pickupTimeTo: e.target.value || null })} />
              </label>
              <label>
                {r.flexibleDays}
                <input type="number" min={0} max={MAX_FLEXIBLE_DAYS} value={draft.flexibleDays ?? 0} onChange={(e) => update({ flexibleDays: Number(e.target.value) || 0 })} />
              </label>
            </div>
          </fieldset>
        </>
      )}

      {step === 1 && (
        <>
          {isMoving && (
            <MovingForm
              t={t}
              moving={draft.moving ?? NEW_MOVING}
              heavy={items.find((i) => i.category === 'MOVING')?.specialHandling ?? ''}
              onChange={setMoving}
              onHeavy={(text) => setItem(items.findIndex((i) => i.category === 'MOVING'), { specialHandling: text })}
            />
          )}
          {items.map((it, k) =>
            it.category === 'MOVING' ? null : (
              <CargoItemFields
                key={k}
                t={t}
                item={it}
                title={items.length > 1 ? `${r.items} ${k + 1}` : r.items}
                categories={k === 0 && purpose ? PURPOSE_CATEGORIES[purpose] : undefined}
                asksSize={asksSize(it)}
                onChange={(patch) => setItem(k, patch)}
                onRemove={items.length > 1 ? () => update({ items: items.filter((_, j) => j !== k) }) : undefined}
              />
            ),
          )}
          {!isMoving && items.length < MAX_CARGO_ITEMS && (
            <button type="button" className="button" onClick={() => update({ items: [...items, blankItem(purpose ?? undefined)] })}>
              + {r.addItem}
            </button>
          )}
          {(!isMoving || !!draft.moving?.volumeM3) && <p className="card">
            <span>
              {r.totalWeight}: <strong>{isMoving && '~'}{totalWeight} {r.kg}</strong>
            </span>
            {suggested && (
              <span className="muted">
                {r.suggestedVehicle}: {t.categories[suggested]}
              </span>
            )}
          </p>}
        </>
      )}

      {step === 2 && (
        <fieldset className="card form">
          <label>
            {r.preferredVehicle}
            <select value={draft.preferredVehicleCategory ?? ''} onChange={(e) => update({ preferredVehicleCategory: (e.target.value || null) as RequestDraftInput['preferredVehicleCategory'] })}>
              <option value="">{r.anyVehicle}</option>
              {VEHICLE_CATEGORIES.filter((c) => !isMoving || c !== 'MOTORCYCLE').map((c) => (
                <option key={c} value={c}>
                  {t.categories[c]}
                </option>
              ))}
            </select>
          </label>
          {asksLoading && <><label className="choice">
            <input type="checkbox" checked={!!draft.needsLoading} onChange={(e) => update({ needsLoading: e.target.checked })} />
            {r.needsLoading}
          </label>
          <label className="choice">
            <input type="checkbox" checked={!!draft.needsUnloading} onChange={(e) => update({ needsUnloading: e.target.checked })} />
            {r.needsUnloading}
          </label></>}
          {asksLoading && (draft.needsLoading || draft.needsUnloading) && (
            <label>
              {r.loadingBy}
              <select value={draft.loadingBy ?? ''} onChange={(e) => update({ loadingBy: (e.target.value || null) as RequestDraftInput['loadingBy'] })}>
                <option value="">—</option>
                {LOADING_RESPONSIBILITIES.map((l) => (
                  <option key={l} value={l}>
                    {t.loadingBy[l]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {r.notes} <small>{t.common.optional}</small>
            <textarea value={draft.notes ?? ''} maxLength={1000} onChange={(e) => update({ notes: e.target.value })} />
            <small className="muted">{r.notesHint}</small>
          </label>
          <label className="choice">
            <input type="checkbox" checked={!!draft.declaresRestrictedGoods} onChange={(e) => update({ declaresRestrictedGoods: e.target.checked })} />
            {r.restricted}
          </label>
          {draft.declaresRestrictedGoods && <p className="error">{r.restrictedNote}</p>}
        </fieldset>
      )}

      {step === 3 &&
        (local.requestId ? (
          <>
            {isMoving && <p className="card">📷 {t.moving.photosHint}</p>}
            <MediaGallery t={t} requestId={local.requestId} media={media} onChange={setMedia} editable />
          </>
        ) : (
          <p className="muted">{r.mediaNeedsSave}</p>
        ))}

      {step === 4 && (
        <section className="card stack">
          <h2>{r.review}</h2>
          {local.dirty && <p className="muted">{r.pendingSync}</p>}
          <EstimateCard locale={locale} t={t} estimate={estimate} />
          {problems.length ? (
            <ul className="problems">
              {problems.map((p) => (
                <li key={p}>{t.publishProblems[p]}</li>
              ))}
            </ul>
          ) : (
            <>
              <p className="ok">✓ {r.readyToPublish}</p>
              <label className="choice">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                {r.confirm}
              </label>
              <button type="button" className="button primary" disabled={!confirmed || busy || notOpenYet} onClick={publish}>
                {busy ? t.form.working : r.publish}
              </button>
            </>
          )}
        </section>
      )}

      {message && (
        <p className={message.kind === 'error' ? 'error' : message.kind === 'ok' ? 'ok' : 'muted'} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}

      <div className="row-actions">
        {step > 0 && (
          <button type="button" className="button" onClick={() => setStep(step - 1)}>
            {r.previous}
          </button>
        )}
        <button type="button" className="button" disabled={busy} onClick={() => void sync()}>
          {busy ? t.form.working : r.saveDraft}
        </button>
        {step < 4 && (
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={async () => {
              if (step === 1 && items.some((i) => !i.weightKg)) return setMessage({ kind: 'error', text: t.purpose.weightMissing });
              setMessage(null);
              // Photos need the draft to exist on the server.
              if (step === 2 && !local.requestId && !(await sync())) return;
              // The review shows the reference price of what the server has, so send pending edits first.
              if (step === 3 && local.dirty) await sync();
              setStep(step + 1);
            }}
          >
            {r.next}
          </button>
        )}
        {!local.requestId && (
          <button type="button" className="button small danger" onClick={discard}>
            {r.discardDraft}
          </button>
        )}
      </div>
    </div>
  );
}
