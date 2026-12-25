'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';

/** Loads `path` on mount. A 401 sends the user to the login page of their locale. */
export function useLoad<T>(path: string | null, locale: string) {
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(path !== null);

  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api.get<T>(path));
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace(`/${locale}/login`);
      else setError(err);
    } finally {
      setLoading(false);
    }
  }, [path, locale, router]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload, setData };
}
