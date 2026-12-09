const SHELL_CACHE = "cls-field-shell-v1";
const OFFLINE_URLS = [
  "/app/offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(OFFLINE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Online-first strategy: NEVER cache authenticated /api/* responses;
// serve /app/offline screen when a navigation request fails while offline.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.pathname.startsWith("/api/")) {
    return;
  }

  if (req.mode === "navigate" && url.pathname.startsWith("/app")) {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match("/app/offline");
        return (
          cached ||
          new Response(
            "<html><body style='font-family:sans-serif;padding:24px;background:#0f172a;color:#fff'><h2>CLS Field — Offline</h2><p>Connect to mobile data or Wi-Fi to sync jobs. Unfinished checklist drafts remain saved on your device.</p></body></html>",
            { headers: { "Content-Type": "text/html" } }
          )
        );
      })
    );
    return;
  }

  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req))
    );
  }
});

// Wipe runtime caches on staff sign-out
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_STAFF_CACHE") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() =>
          caches.open(SHELL_CACHE).then((c) => c.addAll(OFFLINE_URLS))
        )
    );
  }
});
