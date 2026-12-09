// The Hair Lounge service worker.
// Bilerek önbellek kullanmıyor: randevu ve ciro verisi her zaman güncel gelsin.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// Telefon bildirimi
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'The Hair Lounge', {
    body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png',
    tag: d.tag, renotify: true, data: { url: d.url || '/yonetim/' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (c.url.startsWith(url) && 'focus' in c) { c.postMessage('thl-yenile'); return c.focus(); } }
    return self.clients.openWindow(url);
  })());
});
