'use client';

import Link from 'next/link';
import { vehicleMissing } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { Page, Vehicle } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

export function VehiclesList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { data, error } = useLoad<Page<Vehicle>>('/vehicles?pageSize=50', locale);

  return (
    <div className="stack">
      <Link className="button primary" href={`/${locale}/vehicles/new`}>
        + {t.vehicles.add}
      </Link>
      {error ? <p className="error" role="alert">{errorMessage(t, error)}</p> : null}
      {!data && !error && <p>{t.account.loading}</p>}
      {data?.items.length === 0 && <p>{t.common.none}</p>}
      <ul className="list">
        {data?.items.map((v) => (
          <li key={v.id}>
            <Link className="card row" href={`/${locale}/vehicles/${v.id}`}>
              <span>
                <strong>{t.categories[v.category]}</strong>
                <span className="muted" dir="ltr"> {v.plateNumber}</span>
              </span>
              <span className="muted">{v.maxWeightKg.toLocaleString(locale === 'ar' ? 'ar-MA' : 'fr-MA')} kg</span>
              {(vehicleMissing(v).box || vehicleMissing(v).body) && <span className="badge pending">{t.vehicles.missingShort}</span>}
              <span className={`badge ${v.status.toLowerCase()}`}>{t.vehicleStatus[v.status]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
