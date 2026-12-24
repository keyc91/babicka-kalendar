// Aplikace se otevře hned i bez internetu; nová verze se stáhne na pozadí a ukáže se příště.
const CACHE = "kalendar";
const FILES = ["./", "style.css", "app.js", "svatky.js", "vendor/exifr.js", "manifest.webmanifest",
  "fonts/cislice.woff2", "fonts/text.woff2", "fonts/text-ext.woff2", "icons/180.png", "icons/192.png", "icons/512.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  const fresh = caches.open(CACHE).then(async (c) => {
    const r = await fetch(e.request, { cache: "no-cache" });
    if (r.ok) await c.put(e.request, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fresh));
});
