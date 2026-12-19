// shortcut: no offline PDV — only HTML/static assets are cached; API calls always need network. Upgrade if offline sales become a requirement.
const CACHE = "app-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const store = (res) => {
    if (res.ok) { const c = res.clone(); caches.open(CACHE).then((ca) => ca.put(request, c)); }
    return res;
  };
  if (request.mode === "navigate") {
    e.respondWith(fetch(request).then(store).catch(() => caches.match(request)));
  } else if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(caches.match(request).then((hit) => hit || fetch(request).then(store)));
  }
});
