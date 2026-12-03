// ---------------------------------------------------------------------------
// Meetzo Service Worker — Progressive Web App offline & caching support
// ---------------------------------------------------------------------------
// Strategy:
//   • Static assets (fonts, icons, images) → Cache First (fast loads)
//   • API calls → Network Only (never cache authenticated responses)
//   • Pages → Network First with offline fallback
// ---------------------------------------------------------------------------

const CACHE_VERSION = "meetzo-v12";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const DYNAMIC_CACHE = `${CACHE_VERSION}-dynamic`;

// Assets to pre-cache on install
const PRECACHE_URLS = [
  "/logo.png",
  "/badge.png",
  "/badge-96x96.png",
  "/badge-192x192.png",
  "/badge-512x512.png",
  "/icon-192.png",
  "/favicon.ico",
];

// ---- Install: pre-cache critical assets ----
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch((err) => console.error("SW Install Error:", err))
  );
});

// ---- Activate: clean up old caches ----
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== STATIC_CACHE && key !== DYNAMIC_CACHE) {
              return caches.delete(key);
            }
          })
        )
      )
  );
});

// ---- Fetch: routing strategy ----
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests (POST/PUT/DELETE should always go to network)
  if (request.method !== "GET") return;

  // Skip WebSocket upgrade requests
  if (request.headers.get("upgrade") === "websocket") return;

  // Skip Chrome extension and browser internal requests
  if (!url.protocol.startsWith("http")) return;

  // Skip third-party scripts/APIs that shouldn't be handled by the Service Worker
  if (url.hostname.includes("razorpay.com") || url.hostname.includes("apis.google.com")) return;

  // ---- Static Assets ----
  // Only content-hashed build output is safe to serve cache-first forever:
  // its URL changes when the bytes change. Everything else (logo.png, icons)
  // keeps a stable URL, so it is revalidated in the background — otherwise a
  // replaced image would stay stale on every returning visitor's screen.
  if (isHashedAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (isStaticAsset(url)) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // ---- API Calls: Network Only ----
  // Authenticated API responses (profile, export, billing, chat history)
  // must never be written to CacheStorage: on a shared device the next
  // person could read another account's data from the cache.
  if (url.pathname.startsWith("/api/") || url.hostname.includes("workers.dev")) {
    event.respondWith(networkOnly(request));
    return;
  }

  // ---- Pages: Network First with offline fallback ----
  // Never persist authenticated app shells (profile, chat, matches, admin):
  // their RSC payloads can contain personal data on a shared device. The same
  // goes for Next's RSC/prefetch requests, which are keyed by query string and
  // can carry a shared-profile payload.
  if (isRscRequest(request, url)) {
    event.respondWith(networkOnly(request));
    return;
  }
  if (!isCacheablePage(url.pathname)) {
    event.respondWith(networkOnly(request));
    return;
  }
  event.respondWith(networkFirstWithFallback(request));
});

function isRscRequest(request, url) {
  return url.searchParams.has("_rsc") || request.headers.get("RSC") === "1";
}

const PRIVATE_PAGE_PREFIXES = [
  "/chat",
  "/moments",
  "/matches",
  "/profile",
  "/activity",
  "/admin",
  "/purchases",
  "/referral",
];

function isCacheablePage(pathname) {
  // A localized private route is /<locale>/chat..., so check every segment
  // that follows an optional two-letter locale prefix.
  const withoutLocale = pathname.replace(/^\/[a-z]{2}(?=\/|$)/, "");
  return !PRIVATE_PAGE_PREFIXES.some(
    (prefix) => withoutLocale === prefix || withoutLocale.startsWith(`${prefix}/`)
  );
}

// ---- Push notifications ----
self.addEventListener("push", (event) => {
  let payload = { title: "Meetzo", body: "", data: {} };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { title: parsed.title || "Meetzo", body: parsed.body || "", data: parsed.data || {} };
    }
  } catch (error) {
    if (error.name === "AbortError") throw error;
    if (event.data) payload.body = event.data.text();
  }

  const iconUrl = new URL("/logo.png", self.location.origin).href;
  const badgeUrl = new URL("/badge-96x96.png", self.location.origin).href;

  const options = {
    body: payload.body,
    icon: iconUrl,
    badge: badgeUrl,
    tag: payload.data?.tag || "meetzo-notification",
    vibrate: [100, 50, 100],
    data: payload.data,
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// ---- Notification click ----
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url || "/chat";
  const fallback = new URL("/chat", self.location.origin);
  // The push payload is server-controlled but not trusted: only same-origin
  // destinations are ever opened, never an absolute URL from the payload.
  let target;
  try {
    const parsed = new URL(String(rawUrl), self.location.origin);
    target = parsed.origin === self.location.origin ? parsed : fallback;
  } catch {
    target = fallback;
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      // If there's an open window, focus and navigate it
      for (const client of clientList) {
        if ("focus" in client && "navigate" in client) {
          return client.focus().then(() => client.navigate(target.href));
        }
      }
      // Otherwise open a fresh window
      if (self.clients.openWindow) return self.clients.openWindow(target.href);
      return undefined;
    })
  );
});

// ---------------------------------------------------------------------------
// Caching Strategies
// ---------------------------------------------------------------------------

function isHashedAsset(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/fonts/"))
  );
}

function isStaticAsset(url) {
  const staticExtensions = /\.(js|css|png|jpg|jpeg|gif|svg|webp|avif|ico|woff|woff2|ttf|otf|mp3|wav)$/;
  const isSameOrigin = url.origin === self.location.origin;
  return (
    isSameOrigin && (
      staticExtensions.test(url.pathname) ||
      url.pathname.startsWith("/_next/static/") ||
      url.pathname.startsWith("/fonts/")
    )
  );
}

/**
 * Store a response without letting the cache layer break the page.
 *
 * `cache.put()` returns a promise nobody used to await or guard, so an
 * interrupted download (navigation away, aborted stream) surfaced as
 * "Uncaught (in promise) NetworkError" in the console, and byte-range or
 * redirected responses were attempted at all. Only a complete, same-URL,
 * successful GET belongs in the cache.
 */
async function safePut(cacheName, request, response) {
  try {
    if (request.method !== "GET") return;
    if (!response || response.status !== 200) return;
    if (response.type === "opaque" || response.type === "opaqueredirect") return;
    if (response.headers.get("content-range")) return;
    if (response.url && response.url !== request.url) return;
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  } catch {
    // A failed cache write must never affect the response the page receives.
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) await safePut(STATIC_CACHE, request, response);
    return response;
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return new Response("Offline", { status: 503 });
  }
}

/**
 * Serve the cached copy immediately, then refresh it in the background.
 * Used for same-origin assets whose URL does not change when the bytes do
 * (logo.png, icons, manifests), where cache-first would pin a stale image
 * until the next CACHE_VERSION bump.
 */
async function staleWhileRevalidate(request) {
  const cached = await caches.match(request);
  const refresh = fetch(request)
    .then(async (response) => {
      if (response.ok) await safePut(STATIC_CACHE, request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Never make the page wait for the refresh, and never let its rejection
    // surface as an unhandled rejection.
    refresh.catch(() => {});
    return cached;
  }

  const fresh = await refresh;
  return fresh || new Response("Offline", { status: 503 });
}

async function networkOnly(request) {
  try {
    return await fetch(request);
  } catch {
    // A failed navigation must render the offline page, not a raw JSON body.
    if (request.mode === "navigate") return offlinePage();
    return new Response(JSON.stringify({ error: "offline" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}

function offlinePage() {
  return new Response(
    `<!DOCTYPE html>
      <html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Meetzo — Offline</title>
      <style>
        body{font-family:Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#F9F8F6;color:#1A1A1A}
        .c{text-align:center;max-width:360px;padding:2rem}
        h1{font-size:1.5rem;font-weight:400;margin-bottom:0.5rem}
        p{color:#6C6863;font-size:0.875rem;line-height:1.6}
        .divider{width:3rem;height:1px;background:#D4AF37;margin:1.5rem auto}
        button{margin-top:1.5rem;padding:0.75rem 2rem;background:#1A1A1A;color:#fff;border:none;font-size:0.8rem;letter-spacing:0.1em;text-transform:uppercase;cursor:pointer}
        button:hover{background:#333}
        .brand{margin-top:2rem;font-size:0.6rem;letter-spacing:0.2em;text-transform:uppercase;color:#6C6863;opacity:0.6}
      </style>
      </head><body>
      <div class="c">
        <h1>You&rsquo;re Offline</h1>
        <div class="divider"></div>
        <p>Please check your internet connection and try again. Your matches and messages will be here when you return.</p>
        <button onclick="location.reload()">Retry Connection</button>
        <p class="brand">Meetzo</p>
      </div>
      </body></html>`,
    { status: 503, headers: { "Content-Type": "text/html" } }
  );
}

async function networkFirstWithFallback(request) {
  try {
    const response = await fetch(request);
    if (response.ok) await safePut(DYNAMIC_CACHE, request, response);
    return response;
  } catch (error) {
    if (error.name === "AbortError") throw error;
    const cached = await caches.match(request);
    if (cached) return cached;
    return offlinePage();
  }
}

