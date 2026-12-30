'use client';

import { MAX_TRIP_STOPS } from '@alocamio/shared/constants';
import { routeOptions } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { CityOption } from '@/lib/types';
import { cityLabel } from './RequestsList';

/** Known roads between two cities as ordered city ids; the first one is the usual road. */
export function knownRoutes(cities: CityOption[], fromId: number, toId: number) {
  const from = cities.find((c) => c.id === fromId);
  const to = cities.find((c) => c.id === toId);
  if (!from || !to) return [];
  return routeOptions(from, to).map(({ key, via }) => ({ key, via: via.flatMap((slug) => cities.find((c) => c.slug === slug)?.id ?? []) }));
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, k) => x === b[k]);

/** The cities a trip passes through: pick a known road, then remove or add cities. */
export function RoutePicker({ locale, t, cities, from, to, via, onChange }: { locale: Locale; t: Dictionary; cities: CityOption[]; from: number; to: number; via: number[]; onChange: (via: number[]) => void }) {
  const x = t.routes;
  const options = [...knownRoutes(cities, from, to), { key: 'direct' as const, via: [] as number[] }];
  const name = (id: number) => cityLabel(cities.find((c) => c.id === id) ?? null, locale);
  const known = options.some((o) => same(o.via, via));
  return (
    <fieldset className="choices">
      <legend>{x.title}</legend>
      <p className="muted">{x.hint}</p>
      {options.map((o) => (
        <label key={o.key} className="choice">
          <input type="radio" name="route" checked={same(o.via, via)} onChange={() => onChange(o.via)} />
          <span>
            {x[o.key]}
            {o.via.length > 0 && <small className="muted"> {o.via.map(name).join(locale === 'ar' ? ' ← ' : ' → ')}</small>}
          </span>
        </label>
      ))}
      {!known && (
        <label className="choice">
          <input type="radio" name="route" checked readOnly />
          {x.custom}
        </label>
      )}
      {via.length > 0 && (
        <div className="tags">
          {via.map((id) => (
            <button key={id} type="button" className="tag" aria-label={x.remove.replace('{city}', name(id))} onClick={() => onChange(via.filter((v) => v !== id))}>
              {name(id)} ×
            </button>
          ))}
        </div>
      )}
      {via.length < MAX_TRIP_STOPS && (
        <label>
          {x.add}
          <select value="" onChange={(e) => e.target.value && onChange([...via, Number(e.target.value)])}>
            <option value="">{t.requests.chooseCity}</option>
            {cities
              .filter((c) => c.id !== from && c.id !== to && !via.includes(c.id))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {cityLabel(c, locale)}
                </option>
              ))}
          </select>
        </label>
      )}
    </fieldset>
  );
}
