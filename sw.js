// =========================================================================
// sw.js — Service Worker Peta Pengawasan
// Strategi caching:
//   - App shell (HTML/CSS/JS/ikon) & library CDN : cache-first (versi bernama)
//   - supabase.co (REST/Auth)                     : SELALU network-only
//   - Tile OpenStreetMap                          : stale-while-revalidate (batas entri)
// Cache lama dihapus saat activate.
// =========================================================================

const CACHE = "petapengawasan-v4";

// App shell lokal (path relatif agar cocok dengan GitHub Pages sub-path)
const APP_SHELL = [
  "./",
  "./index.html",
  "./admin.html",
  "./manifest.json",
  "./css/style.css",
  "./js/config.js",
  "./js/util.js",
  "./js/db.js",
  "./js/map.js",
  "./js/app.js",
  "./js/export.js",
  "./js/admin.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

// Library eksternal yang dipakai. Supabase (ESM jsdelivr) ikut di-pre-cache
// agar dependency aplikasi tersedia offline setelah install/pertama buka.
const LIBS = [
  "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css",
  "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"
];

const TILE_HOST = "tile.openstreetmap.org";
const MAX_TILES = 500;

// -------------------------------------------------------------------------
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) =>
        // Per-URL dengan allSettled: addAll bersifat atomik (satu URL gagal
        // membatalkan seluruh install). Dengan ini update SW tidak pernah
        // gagal hanya karena satu resource CDN tidak terjangkau.
        Promise.allSettled(
          [...APP_SHELL, ...LIBS].map((u) => cache.add(u).catch(() => null))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// -------------------------------------------------------------------------
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;            // jangan intersep POST/PUT/DELETE
  const url = new URL(req.url);

  // 1) Supabase API: SELALU lewat jaringan (data selalu terbaru, jangan cache)
  if (url.hostname.endsWith("supabase.co")) {
    event.respondWith(fetch(req));
    return;
  }

  // 2) Tile OSM: stale-while-revalidate dengan batas jumlah entri
  if (url.hostname === TILE_HOST) {
    event.respondWith(staleWhileRevalidate(req, MAX_TILES));
    return;
  }

  // 3) Library CDN (Leaflet, Supabase jsdelivr): cache-first
  if (url.hostname === "cdn.jsdelivr.net" || url.hostname === "unpkg.com") {
    event.respondWith(cacheFirst(req));
    return;
  }

  // 4) js/config.js: SELALU network-first agar perubahan URL/key Supabase
  //    langsung terbaca (fallback ke cache bila benar-benar offline).
  if (url.pathname.endsWith("/js/config.js")) {
    event.respondWith(networkFirst(req));
    return;
  }

  // 5) App shell lokal: cache-first, fallback ke index.html bila offline
  event.respondWith(cacheFirst(req, "./index.html"));
});

// -------------------------------------------------------------------------
// Strategi caching
// -------------------------------------------------------------------------
async function cacheFirst(req, fallback) {
  const cached = await caches.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && res.status === 200) {
      const cache = await caches.open(CACHE);
      cache.put(req, res.clone());   // simpan salinan agar bisa dipakai offline
    }
    return res;
  } catch (err) {
    if (fallback) {
      const f = await caches.match(fallback);
      if (f) return f;
    }
    throw err;
  }
}

// Config: jaringan dulu (data terbaru), simpan ke cache, fallback cache offline.
async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res && res.status === 200) {
      const cache = await caches.open(CACHE);
      cache.put(req, res.clone());
    }
    return res;
  } catch (err) {
    const cached = await caches.match(req);
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(req, limit) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req);
  const network = fetch(req).then((res) => {
    if (res && res.status === 200) {
      cache.put(req, res.clone());
      trimTiles(cache, limit);
    }
    return res;
  }).catch(() => cached);
  return cached || network;
}

// Jaga agar cache tile tidak tumbuh tak terbatas.
async function trimTiles(cache, limit) {
  const keys = await cache.keys();
  const tiles = keys.filter((k) => k.url.includes(TILE_HOST));
  if (tiles.length <= limit) return;
  const excess = tiles.length - limit;
  for (let i = 0; i < excess; i++) {
    await cache.delete(tiles[i]);
  }
}
