// Uygulama olarak yüklenebilmek için asgari service worker.
// Bilerek önbellek kullanmıyor: randevu ve ciro verisi her zaman güncel gelsin.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
