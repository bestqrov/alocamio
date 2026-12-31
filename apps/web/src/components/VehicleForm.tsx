'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { BODY_REQUIRED_CATEGORIES, TRAILER_CATEGORIES, VEHICLE_BODY_TYPES, VEHICLE_CATEGORIES, VEHICLE_MAX_DIMENSION_CM, VEHICLE_MAX_GROSS_KG, VEHICLE_MAX_WEIGHT_KG, type VehicleCategory } from '@alocamio/shared/constants';
import { canOfferMoving, needsCargoBox } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { Company, Vehicle } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

function num(f: FormData, name: string): number | null {
  const raw = String(f.get(name) ?? '').trim();
  return raw === '' ? null : Number(raw);
}

/** Create (no `vehicle`) or edit an existing vehicle. */
export function VehicleForm({ locale, t, vehicle, onSaved }: { locale: Locale; t: Dictionary; vehicle?: Vehicle; onSaved?: (v: Vehicle) => void }) {
  const router = useRouter();
  const { data: companies } = useLoad<Company[]>(vehicle ? null : '/companies/mine', locale);
  const manageable = companies?.filter((c) => c.myRole === 'OWNER' || c.myRole === 'MANAGER') ?? [];
  const [category, setCategory] = useState<VehicleCategory>(vehicle?.category ?? 'CAMIONNETTE');
  const [coldChecked, setColdChecked] = useState(vehicle?.refrigerated ?? false);
  // Only the fields that make sense for the chosen class are shown and sent.
  const isMoto = category === 'MOTORCYCLE';
  const hasBody = !isMoto && category !== 'TRIPORTEUR';
  const [bodyType, setBodyType] = useState<string>(vehicle?.bodyType ?? '');
  const bodyRequired = (BODY_REQUIRED_CATEGORIES as readonly string[]).includes(category);
  const boxRequired = needsCargoBox({ category, bodyType: hasBody ? bodyType : null });
  const canMove = canOfferMoving({ category, bodyType: hasBody ? bodyType : null });
  const canTow = (TRAILER_CATEGORIES as readonly string[]).includes(category);
  const refrigerated = category === 'REFRIGERATED_TRUCK' || (!isMoto && coldChecked);
  const x = t.vehicleMore;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      category,
      plateNumber: String(f.get('plateNumber') ?? ''),
      make: String(f.get('make') ?? ''),
      model: String(f.get('model') ?? ''),
      year: num(f, 'year'),
      maxWeightKg: num(f, 'maxWeightKg'),
      grossWeightKg: hasBody ? num(f, 'grossWeightKg') : null,
      bodyType: hasBody ? String(f.get('bodyType') ?? '') || null : null,
      trailerPlate: canTow ? String(f.get('trailerPlate') ?? '').trim() || null : null,
      cargoLengthCm: num(f, 'cargoLengthCm'),
      cargoWidthCm: num(f, 'cargoWidthCm'),
      cargoHeightCm: num(f, 'cargoHeightCm'),
      refrigerated,
      offersMoving: canMove && f.get('offersMoving') === 'on',
      minTempC: refrigerated ? num(f, 'minTempC') : null,
      maxTempC: refrigerated ? num(f, 'maxTempC') : null,
    };
    const companyId = String(f.get('companyId') ?? '');
    if (!vehicle && companyId) body.companyId = companyId;

    setBusy(true);
    setError(null);
    try {
      const saved = vehicle ? await api.patch<Vehicle>(`/vehicles/${vehicle.id}`, body) : await api.post<Vehicle>('/vehicles', body);
      if (onSaved) onSaved(saved);
      else router.push(`/${locale}/vehicles/${saved.id}`);
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      {!vehicle && manageable.length > 0 && (
        <label>
          {t.vehicles.owner}
          <select name="companyId" defaultValue="">
            <option value="">{t.vehicles.ownerMe}</option>
            {manageable.map((c) => (
              <option key={c.id} value={c.id}>
                {c.tradeName ?? c.legalName}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {t.vehicles.category}
        <select name="category" value={category} onChange={(e) => setCategory(e.target.value as VehicleCategory)} required>
          {VEHICLE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t.categories[c]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.vehicles.plate}
        <input name="plateNumber" defaultValue={vehicle?.plateNumber ?? ''} placeholder={t.vehicles.plateHint} required maxLength={20} />
      </label>
      <label>
        {t.vehicles.maxWeight}
        <input name="maxWeightKg" type="number" inputMode="numeric" min={1} max={VEHICLE_MAX_WEIGHT_KG} defaultValue={vehicle?.maxWeightKg ?? ''} required />
      </label>
      {hasBody && (
        <>
          <label>
            {x.gross} <small>{t.common.optional}</small>
            <input name="grossWeightKg" type="number" inputMode="numeric" min={1} max={VEHICLE_MAX_GROSS_KG} defaultValue={vehicle?.grossWeightKg ?? ''} />
            <small>{x.grossHint}</small>
          </label>
          <label>
            {x.body} {!bodyRequired && <small>{t.common.optional}</small>}
            <select name="bodyType" value={bodyType} onChange={(e) => setBodyType(e.target.value)} required={bodyRequired}>
              <option value="">{x.bodyNone}</option>
              {VEHICLE_BODY_TYPES.map((b) => (
                <option key={b} value={b}>
                  {x.bodies[b]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {canTow && (
        <label>
          {x.trailer} {category !== 'SEMI_TRAILER' && <small>{t.common.optional}</small>}
          <input name="trailerPlate" defaultValue={vehicle?.trailerPlate ?? ''} maxLength={20} required={category === 'SEMI_TRAILER'} />
          {category !== 'SEMI_TRAILER' && <small>{x.trailerHint}</small>}
        </label>
      )}
      <fieldset className="grid3">
        <legend>
          {t.vehicles.dimensions} {!boxRequired && <small>{t.common.optional}</small>}
        </legend>
        <label>
          {t.vehicles.length}
          <input name="cargoLengthCm" type="number" inputMode="numeric" min={1} max={VEHICLE_MAX_DIMENSION_CM} required={boxRequired} defaultValue={vehicle?.cargoLengthCm ?? ''} />
        </label>
        <label>
          {t.vehicles.width}
          <input name="cargoWidthCm" type="number" inputMode="numeric" min={1} max={VEHICLE_MAX_DIMENSION_CM} required={boxRequired} defaultValue={vehicle?.cargoWidthCm ?? ''} />
        </label>
        <label>
          {t.vehicles.height}
          <input name="cargoHeightCm" type="number" inputMode="numeric" min={1} max={VEHICLE_MAX_DIMENSION_CM} required={boxRequired} defaultValue={vehicle?.cargoHeightCm ?? ''} />
        </label>
      </fieldset>
      {boxRequired && <small className="muted">{t.vehicles.dimensionsHint}</small>}
      {canMove && (
        <label className="choice">
          <input type="checkbox" name="offersMoving" defaultChecked={vehicle?.offersMoving} />
          <span>
            🏠 {t.moving.offer}
            <br />
            <small className="muted">{t.moving.offerHint}</small>
          </span>
        </label>
      )}
      {!isMoto && (
        <label className="choice">
          <input type="checkbox" checked={refrigerated} disabled={category === 'REFRIGERATED_TRUCK'} onChange={(e) => setColdChecked(e.target.checked)} />
          {t.vehicles.refrigerated}
        </label>
      )}
      {refrigerated && (
        <fieldset className="grid3">
          <legend>{t.vehicles.temps}</legend>
          <label>
            {t.vehicles.minTemp}
            <input name="minTempC" type="number" min={-40} max={40} defaultValue={vehicle?.minTempC ?? ''} />
          </label>
          <label>
            {t.vehicles.maxTemp}
            <input name="maxTempC" type="number" min={-40} max={40} defaultValue={vehicle?.maxTempC ?? ''} />
          </label>
        </fieldset>
      )}
      <fieldset className="grid3">
        <legend>
          {t.vehicles.make} / {t.vehicles.model} <small>{t.common.optional}</small>
        </legend>
        <label>
          {t.vehicles.make}
          <input name="make" defaultValue={vehicle?.make ?? ''} maxLength={40} />
        </label>
        <label>
          {t.vehicles.model}
          <input name="model" defaultValue={vehicle?.model ?? ''} maxLength={40} />
        </label>
        <label>
          {t.vehicles.year}
          <input name="year" type="number" inputMode="numeric" min={1960} max={2100} defaultValue={vehicle?.year ?? ''} />
        </label>
      </fieldset>
      {vehicle && <p className="muted">{t.vehicles.reviewNote}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="button primary" type="submit" disabled={busy}>
        {busy ? t.form.working : vehicle ? t.common.save : t.vehicles.add}
      </button>
    </form>
  );
}
