'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { VEHICLE_CATEGORIES, VEHICLE_MAX_WEIGHT_KG } from '@alocamio/shared/constants';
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
  const [refrigerated, setRefrigerated] = useState(vehicle?.refrigerated ?? false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      category: String(f.get('category')),
      plateNumber: String(f.get('plateNumber') ?? ''),
      make: String(f.get('make') ?? ''),
      model: String(f.get('model') ?? ''),
      year: num(f, 'year'),
      maxWeightKg: num(f, 'maxWeightKg'),
      cargoLengthCm: num(f, 'cargoLengthCm'),
      cargoWidthCm: num(f, 'cargoWidthCm'),
      cargoHeightCm: num(f, 'cargoHeightCm'),
      refrigerated,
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
        <select name="category" defaultValue={vehicle?.category ?? 'CAMIONNETTE'} required>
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
      <fieldset className="grid3">
        <legend>
          {t.vehicles.dimensions} <small>{t.common.optional}</small>
        </legend>
        <label>
          {t.vehicles.length}
          <input name="cargoLengthCm" type="number" inputMode="numeric" min={1} defaultValue={vehicle?.cargoLengthCm ?? ''} />
        </label>
        <label>
          {t.vehicles.width}
          <input name="cargoWidthCm" type="number" inputMode="numeric" min={1} defaultValue={vehicle?.cargoWidthCm ?? ''} />
        </label>
        <label>
          {t.vehicles.height}
          <input name="cargoHeightCm" type="number" inputMode="numeric" min={1} defaultValue={vehicle?.cargoHeightCm ?? ''} />
        </label>
      </fieldset>
      <label className="choice">
        <input type="checkbox" checked={refrigerated} onChange={(e) => setRefrigerated(e.target.checked)} />
        {t.vehicles.refrigerated}
      </label>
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
