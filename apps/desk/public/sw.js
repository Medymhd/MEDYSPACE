/*
 * MEDYSPACE Desk service worker.
 *
 * Keeps the app shell available when the connection drops. Live Desk data is
 * never cached here: API calls (same-origin /v1 or the cross-origin API host)
 * always go to the network, and non-GET requests are never intercepted.
 */
const VERSION = "medyspace-desk-v36";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/brand-mark.svg",
  "/icons/favicon-32.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];
const STATIC_PREFIXES = ["/assets/", "/icons/"];
const STATIC_EXACT = new Set(["/manifest.webmanifest", "/brand-mark.svg"]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("medyspace-desk-") && key !== VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  // Same-origin only: the API and any third-party requests bypass the SW.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/v1/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put("/index.html", copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(VERSION);
          return (await cache.match("/index.html")) || (await cache.match("/")) || Response.error();
        }),
    );
    return;
  }

  const isStatic =
    STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix)) || STATIC_EXACT.has(url.pathname);
  if (!isStatic) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    }),
  );
});
