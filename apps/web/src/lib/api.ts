'use client';

/** Error code from the API (e.g. "invalid_credentials"), used as a dictionary key. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly issues: { path: string; code: string }[] = [],
  ) {
    super(code);
  }
}

function readCookie(name: string): string | undefined {
  return document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

async function csrfToken(): Promise<string> {
  const existing = readCookie('ac_csrf');
  if (existing) return existing;
  const res = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  const body = (await res.json()) as { csrfToken: string };
  return body.csrfToken;
}

async function send<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
  let res: Response;
  try {
    const headers: Record<string, string> = {};
    if (method !== 'GET') headers['x-csrf-token'] = await csrfToken();
    // FormData sets its own multipart boundary header.
    const isForm = body instanceof FormData;
    if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }

  // Access token expired: rotate once with the refresh cookie, then retry.
  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const refreshed = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'x-csrf-token': await csrfToken() },
    });
    if (refreshed.ok) return send<T>(method, path, body, true);
  }

  const data: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (res.status === 413) throw new ApiError(413, 'file_too_large');
  if (!res.ok) {
    const d = (data ?? {}) as { message?: unknown; issues?: { path: string; code: string }[] };
    const code = res.status === 429 ? 'rate_limited' : typeof d.message === 'string' ? d.message : 'generic';
    throw new ApiError(res.status, code, d.issues);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => send<T>('GET', path),
  post: <T>(path: string, body?: unknown) => send<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => send<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown) => send<T>('PATCH', path, body),
  del: (path: string) => send<void>('DELETE', path),
  upload: <T>(path: string, form: FormData) => send<T>('POST', path, form),
};
