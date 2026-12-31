'use client';

import Link from 'next/link';
import { useState } from 'react';
import { SERVICE_TYPES } from '@alocamio/shared/constants';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { City, Feed } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { FitList } from './RequestDetail';
import { cargoLine } from './MovingForm';
import { cityLabel } from './RequestsList';

/** Open requests that one of the carrier's verified vehicles can carry. */
export function JobsFeed({ locale, t }: { locale: Locale; t: Dictionary }) {
  const j = t.jobs;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [service, setService] = useState('');
  const { data: cities } = useLoad<City[]>('/cities', locale);
  const qs = new URLSearchParams({ pageSize: '50', ...(from ? { pickupCityId: from } : {}), ...(to ? { dropoffCityId: to } : {}), ...(service ? { serviceType: service } : {}) });
  const { data, error } = useLoad<Feed>(`/requests/available?${qs}`, locale);

  const select = (value: string, set: (v: string) => void, label: string) => (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{j.all}</option>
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
      <div className="grid3">
        {select(from, setFrom, j.filterFrom)}
        {select(to, setTo, j.filterTo)}
        <label>
          {t.services.label}
          <select value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">{t.services.all}</option>
            {SERVICE_TYPES.map((s) => (
              <option key={s} value={s}>
                {t.services.names[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <p className="error" role="alert">
          {errorMessage(t, error)}
        </p>
      ) : !data ? (
        <p>{t.account.loading}</p>
      ) : !data.eligible ? (
        <p className="card">{j.notEligible}</p>
      ) : data.items.length === 0 ? (
        <p className="muted">{j.empty}</p>
      ) : (
        <ul className="list">
          {data.items.map((q) => (
            <li key={q.id} className="card">
              <Link className="row" href={`/${locale}/requests/${q.id}`}>
                <strong>
                  {cityLabel(q.pickupCity, locale)} → {cityLabel(q.dropoffCity, locale)}
                </strong>
                <span>
                  📅 {q.pickupDate}
                  {q.flexibleDays > 0 && ` ${t.requests.flexible.replace('{n}', String(q.flexibleDays))}`}
                </span>
              </Link>
              <p className="muted">
                {q.serviceType && `${t.services.names[q.serviceType]} · `}
                {q.moving && '~'}{q.totalWeightKg} {t.requests.kg} · {cargoLine(t, q)}
                {q.distanceKm != null && ` · ~${q.distanceKm} ${t.requests.km}`}
                {q.mediaCount > 0 && ` · ${q.mediaCount} ${j.photos}`}
                {q.items.some((i) => i.requiresRefrigeration) && ' · ❄'}
              </p>
              <FitList t={t} fits={q.fits} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
