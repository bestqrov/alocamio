'use client';

import type { CargoItemInput } from '@alocamio/shared';
import { CARGO_CATEGORIES, COLD_CARGO_CATEGORIES, QUANTITY_UNITS, VEHICLE_MAX_DIMENSION_CM, VEHICLE_MAX_WEIGHT_KG, type CargoCategory } from '@alocamio/shared/constants';
import type { Dictionary } from '@/i18n/dictionaries';

type Item = CargoItemInput;
export const isCold = (c: string) => (COLD_CARGO_CATEGORIES as readonly string[]).includes(c);
const numOrNull = (v: string): number | null => (v.trim() === '' ? null : Number(v));

/** Where the question is worth asking at once. Elsewhere it waits under "more details". */
const ASK_COLD: readonly CargoCategory[] = ['FOOD_DRY', 'FRESH_PRODUCE', 'FROZEN', 'FISH_SEAFOOD', 'AGRICULTURAL', 'SHOPPING'];
const ASK_FRAGILE: readonly CargoCategory[] = ['FURNITURE', 'APPLIANCES', 'PARCELS', 'MACHINERY'];

/** Frozen goods and fish travel cold: tick it, and untick it when leaving them. The customer can still change it. */
export const coldFor = (next: string, previous: string): Partial<Item> =>
  isCold(next) ? { requiresRefrigeration: true } : isCold(previous) ? { requiresRefrigeration: false, minTempC: null, maxTempC: null } : {};

/** One line of cargo. Only the questions that matter for it are on screen. */
export function CargoItemFields({ t, item: it, title, categories, asksSize, onChange, onRemove }: { t: Dictionary; item: Item; title: string; categories?: readonly CargoCategory[]; asksSize: boolean; onChange: (patch: Partial<Item>) => void; onRemove?: () => void }) {
  const r = t.requests;
  const choices = categories ?? CARGO_CATEGORIES.filter((c) => c !== 'MOVING');
  const askCold = ASK_COLD.includes(it.category) || !!it.requiresRefrigeration;
  const askFragile = ASK_FRAGILE.includes(it.category) || !!it.fragile;

  const size = (
    <>
      <fieldset className="grid3">
        <legend>
          {r.dimensions} {!asksSize && <small>{t.common.optional}</small>}
        </legend>
        {(['lengthCm', 'widthCm', 'heightCm'] as const).map((d) => (
          <label key={d}>
            {r[d === 'lengthCm' ? 'length' : d === 'widthCm' ? 'width' : 'height']}
            <input type="number" name={d} inputMode="numeric" min={1} max={VEHICLE_MAX_DIMENSION_CM} value={it[d] ?? ''} onChange={(e) => onChange({ [d]: numOrNull(e.target.value) })} />
          </label>
        ))}
      </fieldset>
      {asksSize && <small className="muted">{r.dimensionsHint}</small>}
    </>
  );
  const fragile = (
    <label className="choice">
      <input type="checkbox" name="fragile" checked={!!it.fragile} onChange={(e) => onChange({ fragile: e.target.checked })} />
      {r.fragile}
    </label>
  );
  const cold = (
    <label className="choice">
      <input type="checkbox" name="cold" checked={!!it.requiresRefrigeration} onChange={(e) => onChange({ requiresRefrigeration: e.target.checked, ...(e.target.checked ? {} : { minTempC: null, maxTempC: null }) })} />
      {r.requiresRefrigeration}
    </label>
  );

  return (
    <fieldset className="card form">
      <legend className="big">{title}</legend>
      {choices.length > 1 && (
        <label>
          {r.itemCategory}
          <select
            name="category"
            value={it.category}
            onChange={(e) => {
              const category = e.target.value as Item['category'];
              // Nobody weighs an envelope: it counts as 1 kg unless told otherwise.
              onChange({ category, ...coldFor(category, it.category), ...(category === 'DOCUMENTS' ? { quantityUnit: 'PIECE', weightKg: it.weightKg || 1 } : {}) });
            }}
          >
            {choices.map((c) => (
              <option key={c} value={c}>
                {t.cargoCategories[c]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {r.description} <small>{t.common.optional}</small>
        <input name="description" value={it.description} maxLength={300} onChange={(e) => onChange({ description: e.target.value })} />
      </label>
      <div className="grid3">
        <label>
          {r.quantity}
          <input type="number" name="quantity" inputMode="numeric" min={1} value={it.quantity || ''} onChange={(e) => onChange({ quantity: Number(e.target.value) })} />
        </label>
        <label>
          {r.unit}
          <select name="unit" value={it.quantityUnit} onChange={(e) => onChange({ quantityUnit: e.target.value as Item['quantityUnit'] })}>
            {QUANTITY_UNITS.map((u) => (
              <option key={u} value={u}>
                {t.units[u]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {r.weight}
          <input type="number" name="weight" inputMode="numeric" min={1} max={VEHICLE_MAX_WEIGHT_KG} value={it.weightKg || ''} onChange={(e) => onChange({ weightKg: Number(e.target.value) })} />
        </label>
      </div>
      {asksSize && size}
      {askFragile && fragile}
      {askCold && cold}
      {isCold(it.category) && <p className="muted">{t.services.coldAuto}</p>}
      {it.requiresRefrigeration && (
        <div className="grid3">
          <label>
            {r.minTemp}
            <input type="number" min={-40} max={40} value={it.minTempC ?? ''} onChange={(e) => onChange({ minTempC: numOrNull(e.target.value) })} />
          </label>
          <label>
            {r.maxTemp}
            <input type="number" min={-40} max={40} value={it.maxTempC ?? ''} onChange={(e) => onChange({ maxTempC: numOrNull(e.target.value) })} />
          </label>
        </div>
      )}
      <details>
        <summary>{t.purpose.more}</summary>
        <div className="form">
          {!asksSize && size}
          {!askFragile && fragile}
          {!askCold && cold}
          <label>
            {r.specialHandling}
            <input name="specialHandling" value={it.specialHandling ?? ''} maxLength={300} onChange={(e) => onChange({ specialHandling: e.target.value })} />
          </label>
          <label className="choice">
            <input type="checkbox" checked={it.weightIsEstimate ?? true} onChange={(e) => onChange({ weightIsEstimate: e.target.checked })} />
            {r.weightIsEstimate}
          </label>
          <label className="choice">
            <input type="checkbox" checked={it.dimensionsAreEstimate ?? true} onChange={(e) => onChange({ dimensionsAreEstimate: e.target.checked })} />
            {r.dimensionsAreEstimate}
          </label>
        </div>
      </details>
      {onRemove && (
        <button type="button" className="button small danger" onClick={onRemove}>
          {r.removeItem}
        </button>
      )}
    </fieldset>
  );
}
