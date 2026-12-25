import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_LOCALE, isLocale } from './i18n/config';

/** Sends "/" and un-prefixed paths to /ar or /fr, from the saved choice or the browser language. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split('/')[1] ?? '';
  if (isLocale(first)) return NextResponse.next();

  const saved = request.cookies.get('ac_locale')?.value;
  const preferred = request.headers.get('accept-language')?.toLowerCase().startsWith('fr') ? 'fr' : DEFAULT_LOCALE;
  const locale = saved && isLocale(saved) ? saved : preferred;
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Skip the API, Next internals and static files.
  matcher: ['/((?!api|_next|.*\\..*).*)'],
};
