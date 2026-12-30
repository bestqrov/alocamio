'use client';

import type { Locale } from '@/i18n/config';
import { api } from './api';

export type PushState = 'unsupported' | 'install_first' | 'blocked' | 'off' | 'on';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function subscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

const register = (s: PushSubscription, locale: Locale) => {
  const { endpoint, keys } = s.toJSON();
  return api.post('/push/subscribe', { endpoint, keys, locale });
};

/** What this device can do now. When already on, the server is told again who is signed in here and in which language. */
export async function pushState(locale: Locale): Promise<PushState> {
  if (!supported()) {
    // iPhone and iPad only allow it once the site is added to the home screen.
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return apple ? 'install_first' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  const current = await subscription();
  if (!current || Notification.permission !== 'granted') return 'off';
  await register(current, locale);
  return 'on';
}

/** Must be called from a tap: browsers refuse to ask for permission otherwise. */
export async function enablePush(publicKey: string, locale: Locale): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return Notification.permission === 'denied' ? 'blocked' : 'off';
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  // One made for other keys would never receive anything.
  await (await pushManager.getSubscription())?.unsubscribe();
  await register(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }), locale);
  return 'on';
}

/** Also called on sign-out: the next person on this phone must not receive this account's news. */
export async function disablePush(): Promise<void> {
  const current = await subscription();
  if (!current) return;
  await api.post('/push/unsubscribe', { endpoint: current.endpoint }).catch(() => undefined);
  await current.unsubscribe();
}
