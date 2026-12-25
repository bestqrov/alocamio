'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { MeResponse } from '@alocamio/shared';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import { errorMessage } from './errors';

export function AccountView({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<MeResponse>('/auth/me')
      .then(setMe)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace(`/${locale}/login`);
        else setError(errorMessage(t, err));
      });
  }, [locale, router, t]);

  async function logout() {
    await api.post('/auth/logout').catch(() => undefined);
    router.replace(`/${locale}/login`);
  }

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!me) return <p>{t.account.loading}</p>;

  return (
    <div className="card">
      <p className="big">{me.fullName}</p>
      {me.phone && <p dir="ltr">{me.phone}</p>}
      {me.email && <p dir="ltr">{me.email}</p>}
      <p>
        {t.account.roles}: {me.roles.map((r) => t.roles[r as keyof Dictionary['roles']] ?? r).join('، ')}
      </p>
      <button className="button" type="button" onClick={logout}>
        {t.account.logout}
      </button>
    </div>
  );
}
