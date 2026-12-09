const CACHE = "conex-visits-static-bbbf1a116abe-42e5b9d3d86e86e9";
const PUBLIC = ["/conex-station-visits/", "/conex-station-visits/app.css", "/conex-station-visits/app.js", "/conex-station-visits/wallet.js", "/conex-station-visits/member-transport.js", "/conex-station-visits/manifest.webmanifest", "/conex-station-visits/assets/conex-logo.png", "/conex-station-visits/assets/conex-favicon.png", "/conex-station-visits/assets/conex-station-photo.webp", "/conex-station-visits/assets/dm-sans.woff2", "/conex-station-visits/assets/icon-192.png", "/conex-station-visits/assets/icon-512.png", "/conex-station-visits/assets/apple-touch-icon.png"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PUBLIC.map(path => new Request(path, {cache:"reload"})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("conex-visits-static-bbbf1a116abe-") && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin || url.search || !PUBLIC.includes(url.pathname)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const saved = await cache.match(url.pathname);
    return saved || fetch(event.request);
  }));
});
