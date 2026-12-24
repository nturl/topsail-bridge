// Topsail Traffic service worker.
//
// What it caches, and why:
// - Pages (navigations): network-first. The last good copy is the offline
//   fallback, keyed by path so /?dir=out and /?dir=back share one entry. A page
//   never opened before falls back to /offline.html, not the browser's error.
// - /_next/static: cache-first. Those files are content-hashed, so a cached
//   copy is never stale.
// - Live JSON (/api/forecast, /api/conditions, /api/history): network-first.
//   The cached copy is served only when the network fails, only while it is
//   young enough to be useful, and always stamped with an x-sw-cached-at header
//   so the page can show its real age instead of passing it off as live.
// - Everything else under /api (camera frames and health, static maps,
//   geocoding) is never cached: an old cam frame or map reads as current.
//
// The version comes from the registration URL (/sw.js?v=<deploy>), so each
// deploy installs a fresh worker and activate drops the previous page caches.
// Live JSON is not tied to a deploy, so that cache carries over.

const VERSION = new URL(self.location.href).searchParams.get("v") || "1";
const SHELL = `tt-shell-${VERSION}`;
const DATA = "tt-data";
const OFFLINE_URL = "/offline.html";
const CACHED_AT = "x-sw-cached-at";

const HOUR = 60 * 60 * 1000;
// How long a cached live response may stand in for the network.
const DATA_MAX_AGE = {
  "/api/forecast": 6 * HOUR,
  "/api/conditions": 6 * HOUR,
  "/api/history": 7 * 24 * HOUR,
};
// How long a navigation waits on the network before showing the cached page.
const PAGE_TIMEOUT = 4000;
// How long live JSON waits before a saved copy, if there is one, stands in. A
// normal forecast build can take several seconds, so this is longer.
const DATA_TIMEOUT = 8000;
const MAX_SHELL_ENTRIES = 150;
const MAX_DATA_ENTRIES = 12;

self.addEventListener("install", (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await cache.add(new Request(OFFLINE_URL, { cache: "no-cache" }));
      // Best effort: the home page, plus any page this visitor already had
      // offline under the previous deploy, so an update never costs them one.
      const paths = new Set(["/", ...(await savedPages())]);
      await Promise.all([...paths].map((p) => savePage(cache, p)));
      // Take over right away; ServiceWorkerRegister reloads open pages at a
      // quiet moment so nobody runs old HTML against the new worker for long.
      await self.skipWaiting();
    })(),
  );
});

// Page paths held by earlier versions of this worker.
async function savedPages() {
  const paths = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith("tt-shell-") || name === SHELL) continue;
    for (const req of await (await caches.open(name)).keys()) {
      const { pathname } = new URL(req.url);
      if (pathname !== OFFLINE_URL && !pathname.startsWith("/_next/")) paths.push(pathname);
    }
  }
  return paths;
}

// Saves a page and the static files it references, so it opens with no signal.
async function savePage(cache, path) {
  try {
    const res = await fetch(path, { cache: "no-cache" });
    if (!cacheable(res) || !isHtml(res)) return;
    const html = await res.clone().text();
    await cache.put(path, res);
    // Browsers with service workers never run the noModule polyfills.
    const used = html.replace(/<script[^>]*\bnomodule\b[^>]*>/gi, "");
    const assets = new Set(used.match(/\/_next\/static\/[^"'\s)\\]+/g) ?? []);
    await Promise.all([...assets].map((a) => cache.add(a).catch(() => {})));
  } catch {
    /* offline during install: the offline page alone is enough */
  }
}

// The data cache used to be named per deploy; keep what those copies hold.
async function adoptOldData() {
  const data = await caches.open(DATA);
  for (const name of await caches.keys()) {
    if (!name.startsWith("tt-data-")) continue;
    const old = await caches.open(name);
    for (const req of await old.keys()) {
      const res = await old.match(req);
      if (res && !(await data.match(req))) await data.put(req, res);
    }
  }
}

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      await adoptOldData().catch(() => {});
      for (const key of await caches.keys()) {
        if (key !== SHELL && key !== DATA) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname in DATA_MAX_AGE) return e.respondWith(liveData(e, url));
  if (url.pathname.startsWith("/api/")) return; // cams, maps, geocode: network only
  if (request.mode === "navigate") return e.respondWith(page(e, url));
  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(asset(e));
  // Anything else (RSC payloads, icons, analytics) goes to the network untouched.
});

// Only same-origin, successful, unredirected responses are worth keeping.
// Safari refuses a cached redirected response for a navigation.
function cacheable(res) {
  return res.ok && res.type === "basic" && !res.redirected;
}

function isHtml(res) {
  return (res.headers.get("content-type") ?? "").includes("text/html");
}

async function page(e, url) {
  const cache = await caches.open(SHELL);
  const key = url.origin + url.pathname;
  const saved = () => cache.match(key, { ignoreVary: true });
  // The real fetch keeps running after the timeout so it can still refresh the
  // cache; the page just stops waiting on a stalled connection.
  const network = fetch(e.request).then((res) => {
    if (cacheable(res) && isHtml(res)) {
      e.waitUntil(cache.put(key, res.clone()).then(() => trim(SHELL, MAX_SHELL_ENTRIES)));
    }
    return res;
  });
  network.catch(() => {}); // a late failure after the timeout is already handled
  const timeout = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT)).then(saved);
  try {
    // Nothing saved at the timeout means slow, not offline: keep waiting on
    // the network. The offline page is only for a request that really failed.
    return (await Promise.race([network, timeout])) ?? (await network);
  } catch {
    return (await saved()) ?? (await cache.match(OFFLINE_URL)) ?? Response.error();
  }
}

async function asset(e) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(e.request);
  if (hit) return hit;
  const res = await fetch(e.request);
  if (cacheable(res)) e.waitUntil(cache.put(e.request, res.clone()).then(() => trim(SHELL, MAX_SHELL_ENTRIES)));
  return res;
}

async function liveData(e, url) {
  const cache = await caches.open(DATA);
  // A saved copy young enough to stand in, if there is one.
  const saved = async () => {
    const hit = await cache.match(e.request);
    if (!hit) return undefined;
    if (Date.now() - Number(hit.headers.get(CACHED_AT)) < DATA_MAX_AGE[url.pathname]) return hit;
    await cache.delete(e.request);
    return undefined;
  };
  const network = fetch(e.request).then((res) => {
    if (res.status >= 500) throw res; // treat a server error like a network failure
    if (cacheable(res)) {
      e.waitUntil(
        stamp(res.clone())
          .then((stamped) => cache.put(e.request, stamped))
          .then(() => trim(DATA, MAX_DATA_ENTRIES)),
      );
    }
    return res;
  });
  network.catch(() => {}); // a late failure after the timeout is already handled
  // A connection that is up but stalled never fails on its own, so the page
  // would wait forever while a usable copy sits here.
  const timeout = new Promise((resolve) => setTimeout(resolve, DATA_TIMEOUT)).then(saved);
  try {
    return (await Promise.race([network, timeout])) ?? (await network);
  } catch (err) {
    const hit = await saved();
    if (hit) return hit;
    // Too old or never seen: fail like the network did, so the page shows its
    // own error and offline state instead of an old verdict. A 5xx goes
    // through as the response it was.
    if (err instanceof Response) return err;
    throw err;
  }
}

async function stamp(res) {
  const headers = new Headers(res.headers);
  headers.set(CACHED_AT, String(Date.now()));
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers });
}

// Drop the oldest entries past the cap (keys come back in insertion order, and
// a re-put moves an entry to the end). The offline page is never evicted.
async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = (await cache.keys()).filter((k) => new URL(k.url).pathname !== OFFLINE_URL);
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}
