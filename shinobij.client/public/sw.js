/* Narrow SW: hashed assets are cache-first; same-origin images use a bounded
 * last-known-good cache. Navigations are network-FIRST and fall back to a
 * precached offline page only when the network actually fails; non-image API
 * requests are never intercepted. */

const ASSET_CACHE = 'sj-hashed-assets-v1';
const IMAGE_CACHE = 'sj-game-images-v1';
// A separate revision for fixed-name illustrations. Saved equipment, rewards
// and narrative data all use canonical paths. Refresh the HTTP cache on the
// first miss after a repaint, including art loaded indirectly by the renderer.
const PRINT_CACHE = 'sj-print-art-20261212-v3';
const PRINT_ART_RE = /^\/(?:(?:portraits|badges|items|combat-actors\/(?:beasts|named|narrative|forms|spirits|relic|cinderhold)|clan-boss|world-boss)\/.+\.webp|npc-portraits\/.+\.avif)$/;
const MODEL_CACHE = 'sj-3d-models-v1';
const SHELL_CACHE = 'sj-app-shell-v1';
const OFFLINE_URL = '/offline.html';
// The 8-character hashed-output signature, for everything except images. A
// hand-named painting such as `kunai-steel-v3.webp` matches it by accident, and
// this worker cannot read the build manifest the server checks
// (api/_static-hashed-assets.ts), so cache-first would pin a repaint forever.
// Images take the image branch below, which refreshes what it serves.
const HASHED_ASSET_RE = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(?!(?:avif|gif|jpe?g|png|svg|webp)$)[a-z0-9]+$/;
// 3D model payloads. `request.destination` is '' for these (they're fetched as
// array buffers by the GLTF loader), so neither branch below ever saw them and
// every pet model re-downloaded on each visit. They carry a ?v= revision in the
// URL (ROSTER_MODEL_ASSET_REVISION), so cache-first on the full href is safe —
// a re-certified model changes the key. Individual GLBs are large, so the entry
// cap is deliberately small: a session only meets a handful of pets.
const MODEL_ASSET_RE = /\.(?:glb|gltf|bin|ktx2|basis)$/i;
const MAX_ASSET_ENTRIES = 220;
const MAX_IMAGE_ENTRIES = 400;
const MAX_MODEL_ENTRIES = 24;
// Fixed-name art (/items, /ui, /landing, ...) only changes on a deploy, but every
// cache hit used to start a background refresh: a re-download through the HTTP
// cache, a CacheStorage write and a 400-entry keys() scan for EACH image, every
// time an inventory or shop grid painted. Refresh each such URL at most once per
// window while this worker lives. /api/img (avatars, uploaded art) still refreshes
// on every hit, because its content can change under the same address.
const STATIC_IMAGE_REFRESH_MS = 5 * 60 * 1000;
const staticImageRefreshedAt = new Map();

function shouldRefreshCachedImage(url, cacheKey) {
    if (url.pathname.startsWith('/api/')) return true;
    const now = Date.now();
    const last = staticImageRefreshedAt.get(cacheKey);
    if (last !== undefined && now - last < STATIC_IMAGE_REFRESH_MS) return false;
    // The two image stores evict old entries. Retire their refresh clocks too.
    staticImageRefreshedAt.delete(cacheKey);
    staticImageRefreshedAt.set(cacheKey, now);
    if (staticImageRefreshedAt.size > 2 * MAX_IMAGE_ENTRIES) {
        staticImageRefreshedAt.delete(staticImageRefreshedAt.keys().next().value);
    }
    return true;
}

let retryOfflinePage = false;

async function storeOfflinePage() {
    const cache = await caches.open(SHELL_CACHE);
    // A failed refresh leaves the previous fallback available.
    await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
}

self.addEventListener('install', (event) => {
    event.waitUntil(storeOfflinePage().catch(() => { retryOfflinePage = true; }));
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        try {
            const names = await caches.keys();
            const current = new Set([ASSET_CACHE, IMAGE_CACHE, PRINT_CACHE, MODEL_CACHE, SHELL_CACHE]);
            await Promise.all(names.filter((name) => name.startsWith('sj-') && !current.has(name)).map((name) => caches.delete(name)));
        } catch { /* Unavailable browser storage must not prevent activation. */ }
        await self.clients.claim();
    })());
});

// Browser privacy settings, storage pressure, or a damaged cache can reject
// reads as well as writes. Caching is optional: an online game must continue
// fetching its files when CacheStorage is unavailable.
async function openCache(name) {
    try { return await caches.open(name); } catch { return null; }
}

async function matchCache(cache, key) {
    try { return cache ? await cache.match(key) : undefined; } catch { return undefined; }
}

async function trimCache(cache, maxEntries) {
    const keys = await cache.keys();
    const excess = keys.length - maxEntries;
    for (let i = 0; i < excess; i += 1) await cache.delete(keys[i]);
}

function withoutRetryParam(rawUrl) {
    const url = new URL(rawUrl);
    url.searchParams.delete('__img_retry');
    url.searchParams.delete('story-retry');
    return url.href;
}

// A missing release file may return the app shell with a 200 status. Check
// existing entries as well as writes so one bad response cannot stick around.
function isCacheableStaticFile(response, pathname) {
    if (!response.ok || response.status !== 200) return false;
    if (/\b(?:no-store|private)\b/i.test(response.headers.get('cache-control') || '')) return false;
    const type = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
    if (type === 'text/html' || type === 'application/xhtml+xml') return false;
    if (pathname.endsWith('.json')) return type === 'application/json';
    if (pathname.endsWith('.css')) return type === 'text/css';
    if (/\.m?js$/.test(pathname)) return /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/.test(type);
    return true;
}

function isImageResponse(response) {
    if (response.type === 'opaque') return true;
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    return response.ok && contentType.startsWith('image/');
}

function isCacheableImageResponse(response) {
    // Reject accidental SPA HTML/JSON and explicitly private responses.
    if (!isImageResponse(response)) return false;
    const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
    return !/\b(?:no-store|private)\b/.test(cacheControl);
}

// Fixed paths can still return a previous release from the edge cache.
// Keep save, map and roster identifiers intact. Apply the revision only
// to the network request, including portrait redirects through /api/img.
function revisedArtwork(href) {
    if (!href || !href.startsWith(self.location.origin + '/')) return null;
    const url = new URL(href);
    if (url.searchParams.has('v')) return null;
    if (!PRINT_ART_RE.test(url.pathname) && !/^\/coast-map\/.+\.webp$/.test(url.pathname)) return null;
    url.searchParams.set('v', 'ink1');
    return url.href;
}

async function fetchGameImage(request, print = false) {
    const direct = revisedArtwork(request.url);
    if (direct) return fetch(new Request(direct, request));
    const response = print ? await fetch(request, { cache: "reload" }) : await fetch(request);
    const redirected = response.redirected && revisedArtwork(response.url);
    if (!redirected) return response;
    const revised = await fetch(new Request(redirected, request)).catch(() => null);
    return revised && isCacheableImageResponse(revised) ? revised : response;
}

async function cacheSuccessfulImage(cache, cacheKey, request) {
    const response = await fetchGameImage(request);
    if (isCacheableImageResponse(response)) {
        const copy = response.clone();
        await cache.put(cacheKey, copy);
        await trimCache(cache, MAX_IMAGE_ENTRIES);
    } else if (response.status === 404 || response.status === 410) {
        await cache.delete(cacheKey);
    }
    return response;
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // Navigations: network-FIRST, always. Online behaviour is byte-identical to
    // having no service worker — the response is a plain passthrough — which is
    // what keeps a deploy from ever being shadowed by a cached shell. Only a
    // fetch that THROWS (no network) diverges. A 4xx/5xx does not throw, so a
    // server error still shows the server's own page rather than being
    // mislabelled as "you are offline".
    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const page = await fetch(request);
                if (page.ok && retryOfflinePage) {
                    // One background retry per failed install, even if several
                    // tabs reconnect together. Never delay a working page.
                    retryOfflinePage = false;
                    event.waitUntil(storeOfflinePage().catch(() => undefined));
                }
                return page;
            } catch (networkError) {
                const cache = await openCache(SHELL_CACHE);
                const offline = await matchCache(cache, OFFLINE_URL);
                if (offline) return offline;
                throw networkError;   // nothing precached — surface the real failure
            }
        })());
        return;
    }

    if (url.pathname.startsWith('/api/') && request.destination !== 'image') return;
    if (request.headers?.has('range')) return;
    if (HASHED_ASSET_RE.test(url.pathname)) {
        event.respondWith((async () => {
            const cache = await openCache(ASSET_CACHE);
            const cacheKey = withoutRetryParam(url.href);
            // An explicit story retry bypasses a possibly malformed immutable
            // entry, then replaces its canonical key so the repair survives a
            // later reload. Ordinary content-addressed assets remain cache-first.
            const cached = url.searchParams.has('story-retry') ? undefined : await matchCache(cache, cacheKey);
            if (cached && isCacheableStaticFile(cached, url.pathname)) return cached;
            const response = await fetch(request);
            if (cache && isCacheableStaticFile(response, url.pathname)) {
                const copy = response.clone();
                event.waitUntil(cache.put(cacheKey, copy).then(() => trimCache(cache, MAX_ASSET_ENTRIES)).catch(() => undefined));
            }
            return response;
        })());
        return;
    }

    // 3D models: cache-first on the revision-stamped URL. Storage quota failures
    // are non-fatal — the response is still returned, it just isn't cached.
    if (MODEL_ASSET_RE.test(url.pathname)) {
        event.respondWith((async () => {
            const cache = await openCache(MODEL_CACHE);
            const cached = await matchCache(cache, url.href);
            if (cached && isCacheableStaticFile(cached, url.pathname)) return cached;
            const response = await fetch(request);
            if (cache && isCacheableStaticFile(response, url.pathname)) {
                const copy = response.clone();
                event.waitUntil(cache.put(url.href, copy).then(() => trimCache(cache, MAX_MODEL_ENTRIES)).catch(() => undefined));
            }
            return response;
        })());
        return;
    }

    // Paint last-known-good art immediately, then refresh it in the background.
    if (request.destination !== 'image') return;
    event.respondWith((async () => {
        const print = PRINT_ART_RE.test(url.pathname);
        const cache = await openCache(print ? PRINT_CACHE : IMAGE_CACHE);
        const cacheKey = withoutRetryParam(url.href);
        const cached = await matchCache(cache, cacheKey);
        if (cached && !revisedArtwork(cached.url)) {
            if (shouldRefreshCachedImage(url, cacheKey)) {
                event.waitUntil(cacheSuccessfulImage(cache, cacheKey, request).catch(() => undefined));
            }
            return cached;
        }
        // Replace stale paintings already stored under either key on first
        // use. Offline, the previous picture is still better than a blank.
        let response;
        try {
            response = await fetchGameImage(request, print);
        } catch (error) {
            if (cached) return cached;
            throw error;
        }
        if (cache && cached) {
            if (response.status === 404 || response.status === 410) {
                event.waitUntil(cache.delete(cacheKey).catch(() => undefined));
            } else if (response.status >= 500 || response.status === 408 || response.status === 429
                || (response.ok && !isImageResponse(response))) {
                // A temporary failure or a fallback page is not a repaint.
                return cached;
            }
        }
        if (cache && isCacheableImageResponse(response)) {
            const copy = response.clone();
            event.waitUntil(cache.put(cacheKey, copy).then(() => trimCache(cache, MAX_IMAGE_ENTRIES)).catch(() => undefined));
        }
        return response;
    })());
});
