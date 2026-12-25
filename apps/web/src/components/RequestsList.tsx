'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { readDraft, type LocalDraft } from '@/lib/request-draft';
import type { City, Page, RequestSummary } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

export const cityLabel = (c: City | null, locale: Locale) => (c ? (locale === 'ar' ? c.nameAr : c.nameFr) : '—');

export function RequestsList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const r = t.requests;
  const { data, error } = useLoad<Page<RequestSummary>>('/requests/mine?pageSize=50', locale);
  const [local, setLocal] = useState<LocalDraft | null>(null);
  useEffect(() => setLocal(readDraft(window.localStorage)), []);

  return (
    <div className="stack">
      <Link className="button primary" href={`/${locale}/requests/new`}>
        + {r.new}
      </Link>
      {local?.dirty && (
        <p className="card">
          <span>{r.pendingSync}</span>
          <Link href={local.requestId ? `/${locale}/requests/${local.requestId}/edit` : `/${locale}/requests/new`}>{r.resumeDraft}</Link>
        </p>
      )}
      {error ? (
        <p className="error" role="alert">
          {errorMessage(t, error)}
        </p>
      ) : !data ? (
        <p>{t.account.loading}</p>
      ) : data.items.length === 0 ? (
        <p className="muted">{r.empty}</p>
      ) : (
        <ul className="list">
          {data.items.map((q) => (
            <li key={q.id} className="card">
              <Link className="row" href={q.status === 'DRAFT' ? `/${locale}/requests/${q.id}/edit` : `/${locale}/requests/${q.id}`}>
                <strong>
                  {cityLabel(q.pickupCity, locale)} → {cityLabel(q.dropoffCity, locale)}
                </strong>
                <span className={`badge ${q.status.toLowerCase()}`}>{t.requestStatus[q.status]}</span>
              </Link>
              <p className="muted">
                {q.pickupDate ?? '—'} · {q.totalWeightKg} {r.kg} · {q.itemCount} 📦 · {q.mediaCount} 📷
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
