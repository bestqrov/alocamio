'use client';

import { useState, type FormEvent } from 'react';
import { DEFAULT_WORK_AREA_KM, MAX_AREA_ALERTS_PER_DAY, MAX_WORK_AREAS, WORK_AREA_RADII_KM } from '@alocamio/shared/constants';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { CityOption, Company, WorkArea } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { cityLabel } from './RequestsList';

/** Where the carrier works every day: new requests there are announced without any trip. */
export function WorkAreasPanel({ locale, t, cities, items, onChanged }: { locale: Locale; t: Dictionary; cities: CityOption[] | null; items: WorkArea[]; onChanged: () => Promise<void> }) {
  const a = t.areas;
  const { data: companies } = useLoad<Company[]>('/companies/mine', locale);
  const manageable = companies?.filter((c) => c.myRole === 'OWNER' || c.myRole === 'MANAGER') ?? [];
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      await onChanged();
      setAdding(false);
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void act(() =>
      api.post('/work-areas', {
        cityId: Number(f.get('cityId')),
        radiusKm: Number(f.get('radiusKm')),
        intercity: f.get('intercity') === 'on',
        companyId: String(f.get('companyId') ?? '') || null,
      }),
    );
  }

  return (
    <section className="card">
      <h2>🔔 {a.title}</h2>
      <p className="muted">{a.hint.replace('{n}', String(MAX_AREA_ALERTS_PER_DAY))}</p>
      {items.length > 0 && (
        <ul className="list">
          {items.map((x) => (
            <li key={x.id} className="area">
              <span>
                <strong>{cityLabel(x.city, locale)}</strong> · {a.around.replace('{n}', String(x.radiusKm))}
                {x.company && ` · ${x.company.name}`}
                <small className="muted"> {x.intercity ? a.scopeAll : a.scopeLocal}</small>
              </span>
              <span className={`badge ${x.alerts ? 'verified' : 'pending'}`}>{x.alerts ? a.on : a.off}</span>
              <span className="row-actions">
                <button type="button" className="button small" disabled={busy} onClick={() => void act(() => api.patch(`/work-areas/${x.id}`, { alerts: !x.alerts }))}>
                  {x.alerts ? a.pause : a.resume}
                </button>
                <button type="button" className="button small danger" disabled={busy} onClick={() => void act(() => api.del(`/work-areas/${x.id}`))}>
                  {a.remove}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <form className="form" onSubmit={add}>
          {manageable.length > 0 && (
            <label>
              {a.whose}
              <select name="companyId" defaultValue="">
                <option value="">{a.myself}</option>
                {manageable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.tradeName ?? c.legalName}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t.requests.city}
            <select name="cityId" required defaultValue="">
              <option value="">{t.requests.chooseCity}</option>
              {cities?.map((c) => (
                <option key={c.id} value={c.id}>
                  {cityLabel(c, locale)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {a.radius}
            <select name="radiusKm" defaultValue={DEFAULT_WORK_AREA_KM}>
              {WORK_AREA_RADII_KM.map((n) => (
                <option key={n} value={n}>
                  {a.around.replace('{n}', String(n))}
                </option>
              ))}
            </select>
          </label>
          <label className="choice">
            <input type="checkbox" name="intercity" />
            {a.intercity}
          </label>
          <div className="row-actions">
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? t.form.working : t.common.save}
            </button>
            <button type="button" className="button" onClick={() => setAdding(false)}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      ) : (
        items.length < MAX_WORK_AREAS && (
          <button type="button" className={`button${items.length ? '' : ' primary'}`} onClick={() => setAdding(true)}>
            {a.add}
          </button>
        )
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
