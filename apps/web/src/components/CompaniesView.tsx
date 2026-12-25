'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { Company, Invitation } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

export function CompaniesView({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const companies = useLoad<Company[]>('/companies/mine', locale);
  const invitations = useLoad<Invitation[]>('/me/invitations', locale);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function respond(id: string, accept: boolean) {
    try {
      await api.post(`/me/invitations/${id}/${accept ? 'accept' : 'decline'}`);
      await Promise.all([invitations.reload(), companies.reload()]);
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ice = String(f.get('ice') ?? '').trim();
    setBusy(true);
    setMessage(null);
    try {
      const company = await api.post<Company>('/companies', {
        legalName: String(f.get('legalName') ?? ''),
        tradeName: String(f.get('tradeName') ?? ''),
        ...(ice ? { ice } : {}),
        city: String(f.get('city') ?? ''),
        phone: String(f.get('phone') ?? ''),
      });
      router.push(`/${locale}/companies/${company.id}`);
    } catch (err) {
      setMessage(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {invitations.data && invitations.data.length > 0 && (
        <section className="stack">
          <h2>{t.companies.invitations}</h2>
          {invitations.data.map((inv) => (
            <div key={inv.id} className="card">
              <p>
                {t.companies.invitedBy} <strong>{inv.company.tradeName ?? inv.company.legalName}</strong> ({inv.company.city}) —{' '}
                {t.memberRoles[inv.role]}
              </p>
              <div className="row-actions">
                <button className="button primary" type="button" onClick={() => respond(inv.id, true)}>
                  {t.companies.accept}
                </button>
                <button className="button" type="button" onClick={() => respond(inv.id, false)}>
                  {t.companies.decline}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {companies.data?.length === 0 && !creating && <p>{t.common.none}</p>}
      <ul className="list">
        {companies.data?.map((c) => (
          <li key={c.id}>
            <Link className="card row" href={`/${locale}/companies/${c.id}`}>
              <span>
                <strong>{c.tradeName ?? c.legalName}</strong> <span className="muted">· {c.city}</span>
              </span>
              <span className="muted">{t.memberRoles[c.myRole]}</span>
              <span className={`badge ${c.status.toLowerCase()}`}>{t.verification[c.status]}</span>
            </Link>
          </li>
        ))}
      </ul>

      {!creating ? (
        <button className="button primary" type="button" onClick={() => setCreating(true)}>
          + {t.companies.create}
        </button>
      ) : (
        <form className="card form" onSubmit={create}>
          <h2>{t.companies.create}</h2>
          <label>
            {t.companies.legalName}
            <input name="legalName" required maxLength={120} />
          </label>
          <label>
            {t.companies.tradeName} <small>{t.common.optional}</small>
            <input name="tradeName" maxLength={120} />
          </label>
          <label>
            {t.companies.ice} <small>{t.common.optional}</small>
            <input name="ice" inputMode="numeric" pattern="\d{15}" dir="ltr" />
          </label>
          <label>
            {t.companies.city}
            <input name="city" required maxLength={80} />
          </label>
          <label>
            {t.companies.phone}
            <input name="phone" type="tel" inputMode="tel" dir="ltr" required placeholder="0522000000" />
          </label>
          <div className="row-actions">
            <button className="button primary" type="submit" disabled={busy}>
              {busy ? t.form.working : t.companies.create}
            </button>
            <button className="button" type="button" onClick={() => setCreating(false)}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
