// Phone notifications only. Nothing is cached: pages always come from the server.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Unreadable message: a plain notification is still shown, as browsers require one.
  }
  event.waitUntil(
    self.registration.showNotification('ALO CAMIO', {
      body: data.body || '',
      tag: data.tag,
      icon: '/icon.svg',
      lang: data.locale || 'ar',
      dir: data.locale === 'fr' ? 'ltr' : 'rtl',
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
      for (const client of open) {
        try {
          await client.navigate(url.href);
          return await client.focus();
        } catch {
          // This tab cannot be moved: try the next one, or open a new one.
        }
      }
      return self.clients.openWindow(url.href);
    }),
  );
});
