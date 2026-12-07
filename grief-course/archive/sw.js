// The Archive of You: lets the archive open like an app and load quickly.
// Only the app's own files are cached. Course content and personal archives (/api/...) are never cached.
const CACHE = 'archive-shell-v12';
const SHELL = ['/grief-course/archive/', '/grief-course/archive/archive.css', '/grief-course/archive/app.js', '/grief-course/archive/identity.js', '/grief-course/archive/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !SHELL.includes(url.pathname)) return;
  // Network first so updates arrive straight away; fall back to the saved copy when offline.
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request)));
});
