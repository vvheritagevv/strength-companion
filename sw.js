const CACHE_NAME = "strength-companion-v24";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/style.css",
  "./js/storage.js",
  "./js/exercise-library.js",
  "./js/app.js",
  "./assets/icons/icon.svg"
];
self.addEventListener("install", event => {
  /* cache:"reload" bypasses the browser's HTTP cache so a new version never precaches stale files. */
  const requests = APP_SHELL.map(url => new Request(url, { cache:"reload" }));
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(requests)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  /* Leave cross-origin requests (Google Drive API, Google sign-in script) to the network untouched. */
  if (new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok) {
      const copy = response.clone(); caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(err => {
    /* Only page navigations fall back to the app shell; other requests fail normally. */
    if (request.mode === "navigate") return caches.match("./index.html");
    throw err;
  })));
});
