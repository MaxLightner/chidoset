// Retire installations of Chido's previous offline worker during the rollback.
// With no fetch handler, all requests use the browser's normal network path.
self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.registration.unregister());
});
