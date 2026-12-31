'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CargoItemInput, RequestDraftInput } from '@alocamio/shared';
import {
  CARGO_CATEGORIES,
  COLD_CARGO_CATEGORIES,
  LOADING_RESPONSIBILITIES,
  MAX_CARGO_ITEMS,
  MAX_FLEXIBLE_DAYS,
  QUANTITY_UNITS,
  VEHICLE_CATEGORIES,
  VEHICLE_MAX_DIMENSION_CM,
  VEHICLE_MAX_WEIGHT_KG,
} from '@alocamio/shared/constants';
import { moroccoToday, needsDimensions, publishProblems, serviceTypeOf, suggestVehicle } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import { clearDraft, readDraft, syncDraft, writeDraft, type LocalDraft } from '@/lib/request-draft';
import type { City, CityOption, Estimate, OwnerRequest, RequestMedia } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { MediaGallery } from './MediaGallery';
import { EstimateCard } from './EstimateCard';

type Item = CargoItemInput;
const isCold = (c: string) => (COLD_CARGO_CATEGORIES as readonly string[]).includes(c);

const blankItem = (): Item => ({ category: 'FURNITURE', description: '', quantity: 1, quantityUnit: 'PIECE', weightKg: 0, weightIsEstimate: true, dimensionsAreEstimate: true });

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
  };
}

const storage = () => window.localStorage;
const isNetwork = (e: unknown) => e instanceof ApiError && e.status === 0;
const transport = {
  create: (d: RequestDraftInput) => api.post<OwnerRequest>('/requests', d),
  replace: (id: string, d: RequestDraftInput) => api.put<OwnerRequest>(`/requests/${id}`, d),
};

/** Step-by-step request form. Every change is kept on the device first, so nothing is lost offline. */
export function RequestWizard({ locale, t, id }: { locale: Locale; t: Dictionary; id?: string }) {
  const router = useRouter();
  const r = t.requests;
  const { data: cities } = useLoad<CityOption[]>('/cities', locale);
  const [local, setLocal] = useState<LocalDraft | null>(null);
  const [media, setMedia] = useState<RequestMedia[]>([]);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const syncing = useRef(false);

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
        setLocal(saved?.requestId === id && saved.dirty ? saved : writeDraft(storage(), { requestId: id, draft: toDraft(server), step: saved?.requestId === id ? saved.step : 0, dirty: false }));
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
  }, [id, locale, r, router, t]);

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
  const suggested = suggestVehicle(totalWeight, service, items);
  const problems = draft ? publishProblems({ ...draft, flexibleDays: draft.flexibleDays ?? 0, needsLoading: !!draft.needsLoading, needsUnloading: !!draft.needsUnloading, declaresRestrictedGoods: !!draft.declaresRestrictedGoods, items: items as never }, moroccoToday()) : [];

  if (!local || !draft) return message ? <p className="error" role="alert">{message.text}</p> : <p>{t.account.loading}</p>;

  const step = local.step;
  const cityName = (c: City) => (locale === 'ar' ? c.nameAr : c.nameFr);
  const asksSize = (it: Item) => needsDimensions(it, { totalWeightKg: totalWeight, preferredVehicleCategory: draft.preferredVehicleCategory });
  const setItem = (k: number, patch: Partial<Item>) => update({ items: items.map((it, j) => (j === k ? { ...it, ...patch } : it)) });

  function locate(which: 'pickup' | 'dropoff') {
    if (!navigator.geolocation) return setMessage({ kind: 'error', text: r.locationDenied });
    // Asked only when the user taps the button; read once, never tracked.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1e5) / 1e5;
        const lng = Math.round(pos.coords.longitude * 1e5) / 1e5;
        update(which === 'pickup' ? { pickupLat: lat, pickupLng: lng } : { dropoffLat: lat, dropoffLng: lng });
      },
      () => setMessage({ kind: 'error', text: r.locationDenied }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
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

  const place = (which: 'pickup' | 'dropoff') => {
    const cityKey = which === 'pickup' ? 'pickupCityId' : 'dropoffCityId';
    const addrKey = which === 'pickup' ? 'pickupAddress' : 'dropoffAddress';
    const lat = which === 'pickup' ? draft.pickupLat : draft.dropoffLat;
    return (
      <fieldset className="card form">
        <legend className="big">{which === 'pickup' ? r.pickup : r.dropoff}</legend>
        <label>
          {r.city}
          <select value={draft[cityKey] ?? ''} onChange={(e) => update({ [cityKey]: numOrNull(e.target.value) })} required>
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
          {lat == null ? (
            <button type="button" className="button small" onClick={() => locate(which)}>
              📍 {r.useLocation}
            </button>
          ) : (
            <>
              <span className="badge verified">{r.locationSet}</span>
              <button type="button" className="button small" onClick={() => update(which === 'pickup' ? { pickupLat: null, pickupLng: null } : { dropoffLat: null, dropoffLng: null })}>
                {r.locationRemove}
              </button>
            </>
          )}
        </div>
      </fieldset>
    );
  };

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
          {items.map((it, k) => (
            <fieldset className="card form" key={k}>
              <legend className="big">
                {r.items} {k + 1}
              </legend>
              <label>
                {r.itemCategory}
                <select value={it.category} onChange={(e) => {
                    const category = e.target.value as Item['category'];
                    // Frozen goods and fish travel cold: tick it, and untick it when leaving them. The customer can still change it.
                    const cold = isCold(category) ? { requiresRefrigeration: true } : isCold(it.category) ? { requiresRefrigeration: false, minTempC: null, maxTempC: null } : {};
                    setItem(k, { category, ...cold });
                  }}>
                  {CARGO_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t.cargoCategories[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {r.description}
                <input value={it.description} maxLength={300} onChange={(e) => setItem(k, { description: e.target.value })} required />
              </label>
              <div className="grid3">
                <label>
                  {r.quantity}
                  <input type="number" inputMode="numeric" min={1} value={it.quantity || ''} onChange={(e) => setItem(k, { quantity: Number(e.target.value) })} />
                </label>
                <label>
                  {r.unit}
                  <select value={it.quantityUnit} onChange={(e) => setItem(k, { quantityUnit: e.target.value as Item['quantityUnit'] })}>
                    {QUANTITY_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {t.units[u]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {r.weight}
                  <input type="number" inputMode="numeric" min={1} max={VEHICLE_MAX_WEIGHT_KG} value={it.weightKg || ''} onChange={(e) => setItem(k, { weightKg: Number(e.target.value) })} />
                </label>
              </div>
              <label className="choice">
                <input type="checkbox" checked={it.weightIsEstimate ?? true} onChange={(e) => setItem(k, { weightIsEstimate: e.target.checked })} />
                {r.weightIsEstimate}
              </label>
              <fieldset className="grid3">
                <legend>
                  {r.dimensions} {!asksSize(it) && <small>{t.common.optional}</small>}
                </legend>
                {(['lengthCm', 'widthCm', 'heightCm'] as const).map((d) => (
                  <label key={d}>
                    {r[d === 'lengthCm' ? 'length' : d === 'widthCm' ? 'width' : 'height']}
                    <input type="number" inputMode="numeric" min={1} max={VEHICLE_MAX_DIMENSION_CM} value={it[d] ?? ''} onChange={(e) => setItem(k, { [d]: numOrNull(e.target.value) })} />
                  </label>
                ))}
              </fieldset>
              {asksSize(it) && <small className="muted">{r.dimensionsHint}</small>}
              <label className="choice">
                <input type="checkbox" checked={it.dimensionsAreEstimate ?? true} onChange={(e) => setItem(k, { dimensionsAreEstimate: e.target.checked })} />
                {r.dimensionsAreEstimate}
              </label>
              <label className="choice">
                <input type="checkbox" checked={!!it.fragile} onChange={(e) => setItem(k, { fragile: e.target.checked })} />
                {r.fragile}
              </label>
              <label className="choice">
                <input
                  type="checkbox"
                  checked={!!it.requiresRefrigeration}
                  onChange={(e) => setItem(k, { requiresRefrigeration: e.target.checked, ...(e.target.checked ? {} : { minTempC: null, maxTempC: null }) })}
                />
                {r.requiresRefrigeration}
              </label>
              {isCold(it.category) && <p className="muted">{t.services.coldAuto}</p>}
              {it.requiresRefrigeration && (
                <div className="grid3">
                  <label>
                    {r.minTemp}
                    <input type="number" min={-40} max={40} value={it.minTempC ?? ''} onChange={(e) => setItem(k, { minTempC: numOrNull(e.target.value) })} />
                  </label>
                  <label>
                    {r.maxTemp}
                    <input type="number" min={-40} max={40} value={it.maxTempC ?? ''} onChange={(e) => setItem(k, { maxTempC: numOrNull(e.target.value) })} />
                  </label>
                </div>
              )}
              <label>
                {r.specialHandling} <small>{t.common.optional}</small>
                <input value={it.specialHandling ?? ''} maxLength={300} onChange={(e) => setItem(k, { specialHandling: e.target.value })} />
              </label>
              <button type="button" className="button small danger" onClick={() => update({ items: items.filter((_, j) => j !== k) })}>
                {r.removeItem}
              </button>
            </fieldset>
          ))}
          {items.length < MAX_CARGO_ITEMS && (
            <button type="button" className="button" onClick={() => update({ items: [...items, blankItem()] })}>
              + {r.addItem}
            </button>
          )}
          <p className="card">
            <span>
              {r.totalWeight}: <strong>{totalWeight} {r.kg}</strong>
            </span>
            {suggested && (
              <span className="muted">
                {r.suggestedVehicle}: {t.categories[suggested]}
              </span>
            )}
          </p>
        </>
      )}

      {step === 2 && (
        <fieldset className="card form">
          <label>
            {r.preferredVehicle}
            <select value={draft.preferredVehicleCategory ?? ''} onChange={(e) => update({ preferredVehicleCategory: (e.target.value || null) as RequestDraftInput['preferredVehicleCategory'] })}>
              <option value="">{r.anyVehicle}</option>
              {VEHICLE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t.categories[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="choice">
            <input type="checkbox" checked={!!draft.needsLoading} onChange={(e) => update({ needsLoading: e.target.checked })} />
            {r.needsLoading}
          </label>
          <label className="choice">
            <input type="checkbox" checked={!!draft.needsUnloading} onChange={(e) => update({ needsUnloading: e.target.checked })} />
            {r.needsUnloading}
          </label>
          {(draft.needsLoading || draft.needsUnloading) && (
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
          <MediaGallery t={t} requestId={local.requestId} media={media} onChange={setMedia} editable />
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
