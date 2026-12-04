// Service worker Anki+ : l'app s'ouvre et se révise sans réseau.
// - installation : télécharge toutes les pages + leurs scripts/styles/polices
// - fichiers /_next/static/* (nom = empreinte du contenu) : cache d'abord
// - pages : réseau d'abord, sinon la copie en cache

const CACHE = "ankiplus-v1";
const PAGES = ["/", "/add", "/browse", "/stats", "/exams", "/data", "/review", "/edit", "/settings", "/bulk", "/import", "/sync"];

const pageKey = (url) => new Request(url.origin + url.pathname);

async function precache() {
  const cache = await caches.open(CACHE);
  const assets = new Set();

  for (const path of PAGES) {
    try {
      const res = await fetch(path, { cache: "reload" });
      if (!res.ok) continue;
      const html = await res.clone().text();
      await cache.put(pageKey(new URL(path, self.location.origin)), res);
      for (const m of html.matchAll(/\/_next\/static\/[^"'\\\s)<>]+/g)) assets.add(m[0]);
    } catch {
      // page indisponible : sera mise en cache à la première visite
    }
  }

  for (const asset of assets) {
    try {
      const res = await fetch(asset);
      if (!res.ok) continue;
      await cache.put(asset, res.clone());
      if (asset.split("?")[0].endsWith(".css")) {
        // Les polices KaTeX ne sont référencées que depuis le CSS.
        for (const m of (await res.text()).matchAll(/url\(\s*["']?([^"')]+\.woff2[^"')]*)["']?\s*\)/g)) {
          const fontUrl = new URL(m[1], new URL(asset, self.location.origin)).pathname;
          if (!(await cache.match(fontUrl))) {
            const f = await fetch(fontUrl);
            if (f.ok) await cache.put(fontUrl, f);
          }
        }
      }
    } catch {
      // ignoré
    }
  }
}

self.addEventListener("install", (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Les navigations Next (RSC) échouent hors-ligne et Next bascule alors en navigation classique, servie ci-dessous.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(pageKey(url), copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(pageKey(url))) || (await caches.match(pageKey(new URL("/", self.location.origin)))) || Response.error()),
    );
  }
});
