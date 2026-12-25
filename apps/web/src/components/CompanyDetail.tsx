'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import type { Company, Member } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { DocumentsPanel } from './DocumentsPanel';
import { COMPANY_DOCUMENT_TYPES } from '@alocamio/shared/constants';

export function CompanyDetail({ locale, t, id }: { locale: Locale; t: Dictionary; id: string }) {
  const company = useLoad<Company>(`/companies/${id}`, locale);
  const members = useLoad<Member[]>(`/companies/${id}/members`, locale);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (company.error) {
    const notFound = company.error instanceof ApiError && company.error.status === 404;
    return <p className="error" role="alert">{notFound ? t.errors.not_found : errorMessage(t, company.error)}</p>;
  }
  const c = company.data;
  if (!c) return <p>{t.account.loading}</p>;
  const canManage = c.myRole === 'OWNER' || c.myRole === 'MANAGER';

  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const f = new FormData(formEl);
    setBusy(true);
    setMessage(null);
    try {
      await api.post(`/companies/${id}/members`, { identifier: String(f.get('identifier') ?? ''), role: String(f.get('role')) });
      formEl.reset();
      await members.reload();
    } catch (err) {
      setMessage(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(memberId: string) {
    try {
      await api.del(`/companies/${id}/members/${memberId}`);
      await members.reload();
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  return (
    <div className="stack">
      <Link href={`/${locale}/companies`}>← {t.common.back}</Link>
      <div className="card">
        <p className="big">{c.tradeName ?? c.legalName}</p>
        {c.tradeName && <p className="muted">{c.legalName}</p>}
        <p>
          {c.city} · <span dir="ltr">{c.phone}</span>
        </p>
        {c.ice && <p dir="ltr">ICE {c.ice}</p>}
        <p className={`badge ${c.status.toLowerCase()}`}>{t.verification[c.status]}</p>
        {c.rejectionReason && <p className="error">{c.rejectionReason}</p>}
      </div>

      <section className="stack">
        <h2>{t.companies.members}</h2>
        <ul className="list">
          {members.data?.map((m) => (
            <li key={m.id} className="card row">
              <span>{m.user.fullName}</span>
              <span className="muted">
                {t.memberRoles[m.role]}
                {m.status === 'INVITED' && ` · ${t.memberStatus.INVITED}`}
              </span>
              {canManage && m.role !== 'OWNER' && (c.myRole === 'OWNER' || m.role === 'DRIVER') && (
                <button className="button small danger" type="button" onClick={() => remove(m.id)}>
                  {t.companies.remove}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {canManage && (
        <form className="card form" onSubmit={invite}>
          <h2>{t.companies.invite}</h2>
          <label>
            {t.form.identifier}
            <input name="identifier" dir="ltr" required />
            <small>{t.companies.inviteHint}</small>
          </label>
          <label>
            {t.companies.memberRole}
            <select name="role" defaultValue="DRIVER">
              <option value="DRIVER">{t.memberRoles.DRIVER}</option>
              {c.myRole === 'OWNER' && <option value="MANAGER">{t.memberRoles.MANAGER}</option>}
            </select>
          </label>
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? t.form.working : t.companies.invite}
          </button>
        </form>
      )}
      {canManage && <DocumentsPanel locale={locale} t={t} basePath={`/companies/${id}/documents`} types={COMPANY_DOCUMENT_TYPES} />}
      {canManage && (
        <Link className="button" href={`/${locale}/vehicles/new`}>
          + {t.vehicles.add}
        </Link>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
