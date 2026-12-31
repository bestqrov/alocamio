'use client';

import type { MovingInput } from '@alocamio/shared';
import { MAX_MOVING_HELPERS, MAX_MOVING_M3, MOVING_KINDS, MOVING_SIZES, MOVING_SIZE_M3, type MovingKind, type MovingSize } from '@alocamio/shared/constants';
import type { Dictionary } from '@/i18n/dictionaries';
import type { Moving } from '@/lib/types';

/** Floors offered in the list; the server accepts more. */
const FLOORS = [-2, -1, ...Array.from({ length: 21 }, (_, k) => k)];

export function floorName(t: Dictionary, n: number): string {
  const m = t.moving;
  return n === 0 ? m.ground : n < 0 ? m.basement.replace('{n}', String(-n)) : m.floor.replace('{n}', String(n));
}

/** What a mover needs to know, and nothing about boxes and dimensions. */
export function MovingForm({ t, moving, heavy, onChange, onHeavy }: { t: Dictionary; moving: MovingInput; heavy: string; onChange: (m: MovingInput) => void; onHeavy: (text: string) => void }) {
  const m = t.moving;
  const set = (patch: Partial<MovingInput>) => onChange({ ...moving, ...patch });
  const sizes = moving.kind === 'OFFICE' ? m.officeSizes : m.sizes;

  const floor = (which: 'pickup' | 'dropoff') => {
    const key = which === 'pickup' ? 'pickupFloor' : 'dropoffFloor';
    const lift = which === 'pickup' ? 'pickupElevator' : 'dropoffElevator';
    const value = moving[key];
    return (
      <>
        <label>
          {which === 'pickup' ? m.from : m.to}
          <select
            name={key}
            value={value ?? ''}
            onChange={(e) => {
              const n = e.target.value === '' ? null : Number(e.target.value);
              set({ [key]: n, ...(n ? {} : { [lift]: false }) });
            }}
            required
          >
            <option value="">{m.chooseFloor}</option>
            {[...new Set([...FLOORS, ...(value != null ? [value] : [])])].map((n) => (
              <option key={n} value={n}>
                {floorName(t, n)}
              </option>
            ))}
          </select>
        </label>
        {!!value && (
          <label className="choice">
            <input type="checkbox" name={lift} checked={!!moving[lift]} onChange={(e) => set({ [lift]: e.target.checked })} />
            {m.elevator}
          </label>
        )}
      </>
    );
  };

  return (
    <fieldset className="card form">
      <legend className="big">{m.title}</legend>
      <label>
        {m.kind}
        <select name="movingKind" value={moving.kind} onChange={(e) => set({ kind: e.target.value as MovingKind })}>
          {MOVING_KINDS.map((k) => (
            <option key={k} value={k}>
              {m.kinds[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {m.size}
        <select
          name="movingSize"
          value={moving.size ?? ''}
          onChange={(e) => {
            const size = (e.target.value || null) as MovingSize | null;
            set({ size, volumeM3: size ? MOVING_SIZE_M3[size] : null });
          }}
          required
        >
          <option value="">{m.chooseSize}</option>
          {MOVING_SIZES.map((s) => (
            <option key={s} value={s}>
              {sizes[s]}
            </option>
          ))}
        </select>
      </label>
      {(moving.size || moving.volumeM3) && (
        <label>
          {m.volume}
          <input
            type="number"
            name="movingVolume"
            inputMode="numeric"
            min={1}
            max={MAX_MOVING_M3}
            value={moving.volumeM3 ?? ''}
            onChange={(e) => set({ volumeM3: e.target.value ? Math.min(MAX_MOVING_M3, Math.max(1, Math.round(Number(e.target.value)))) : null })}
          />
          <small className="muted">{m.volumeHint}</small>
        </label>
      )}
      {floor('pickup')}
      {floor('dropoff')}
      <label>
        {m.helpers}
        <select name="helpers" value={moving.helpers ?? 0} onChange={(e) => set({ helpers: Number(e.target.value) })}>
          {Array.from({ length: MAX_MOVING_HELPERS + 1 }, (_, n) => (
            <option key={n} value={n}>
              {n === 0 ? m.noHelpers : n}
            </option>
          ))}
        </select>
      </label>
      <label className="choice">
        <input type="checkbox" name="packing" checked={!!moving.packing} onChange={(e) => set({ packing: e.target.checked })} />
        {m.packing}
      </label>
      <label className="choice">
        <input type="checkbox" name="dismantling" checked={!!moving.dismantling} onChange={(e) => set({ dismantling: e.target.checked })} />
        {m.dismantling}
      </label>
      <label>
        {m.heavy} <small>{t.common.optional}</small>
        <input name="heavy" value={heavy} maxLength={300} placeholder={m.heavyHint} onChange={(e) => onHeavy(e.target.value)} />
      </label>
    </fieldset>
  );
}

/** "Full move · ~18 m³": one line for lists. */
export const movingLine = (t: Dictionary, x: Moving): string => [t.moving.kinds[x.kind], x.volumeM3 && t.moving.volumeShort.replace('{n}', String(x.volumeM3))].filter(Boolean).join(' · ');

/** The cargo of a request in one line: the move, or its categories. */
export const cargoLine = (t: Dictionary, q: { moving?: Moving | null; items: { category: keyof Dictionary['cargoCategories'] }[] }): string =>
  [q.moving && movingLine(t, q.moving), ...q.items.filter((i) => !(q.moving && i.category === 'MOVING')).map((i) => t.cargoCategories[i.category])].filter(Boolean).join(', ');

export function MovingSummary({ t, moving, heavy }: { t: Dictionary; moving: Moving; heavy?: string | null }) {
  const m = t.moving;
  const place = (n: number | null, lift: boolean) => (n == null ? '—' : `${floorName(t, n)}${n === 0 ? '' : ` (${lift ? m.elevator : m.noElevator})`}`);
  const extras = [moving.helpers > 0 && m.helpersN.replace('{n}', String(moving.helpers)), moving.packing && m.packing, moving.dismantling && m.dismantling].filter(Boolean);
  return (
    <section className="card">
      <h2>{movingLine(t, moving)}</h2>
      {moving.size && <p className="muted">{(moving.kind === 'OFFICE' ? m.officeSizes : m.sizes)[moving.size]}</p>}
      <p>
        {m.from}: <strong>{place(moving.pickupFloor, moving.pickupElevator)}</strong>
      </p>
      <p>
        {m.to}: <strong>{place(moving.dropoffFloor, moving.dropoffElevator)}</strong>
      </p>
      {extras.length > 0 && <p>{extras.join(' · ')}</p>}
      {heavy && (
        <p>
          {m.heavy}: {heavy}
        </p>
      )}
    </section>
  );
}
