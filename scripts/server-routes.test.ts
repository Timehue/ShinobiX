/**
 * Route parity smoke test (Express: Railway + cPanel).
 *
 * The api/** handlers are served by the single Express server (server.ts →
 * dist/server.js) on both Railway and cPanel. Unlike the retired Vercel target,
 * there is NO folder-convention auto-routing: a handler is reachable ONLY if
 * server-api-routes.ts imports and route()s it through the server.ts adapter.
 * Two ways that breaks, both caught here:
 *   1. The client calls an /api path that was never registered  → 404.
 *   2. A handler file exists but nobody wired it in             → dead.
 *
 * This test closes both gaps statically: it scans the client for every
 * `/api/...` call site (asserting each is registered) and inventories every
 * api/ handler file (asserting each is imported in server-api-routes.ts). Drift in either
 * direction fails `npm test`.
 *
 * It is intentionally a STATIC analysis (reads source text only): it boots no
 * server, opens no DB connection, and touches none of the PvP/realtime paths,
 * so it stays fast and can never destabilise a live endpoint.
 */

import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_TS = join(HERE, 'server.ts');
const CLIENT_SRC = join(HERE, 'shinobij.client', 'src');

// ─── Server side: what cPanel actually registers ───────────────────────────────

const serverEntrySrc = readFileSync(SERVER_TS, 'utf8');
const routeSource = readFileSync(join(HERE, 'server-api-routes.ts'), 'utf8');
// Inspect the registration at its actual middleware position while retaining
// every existing route, handler-inventory, health and fallback assertion.
const serverSrc = serverEntrySrc.replace('registerApiRoutes(route);', routeSource);

// Every `route('/x/y', handler)` call. route() mounts BOTH '/x/y' and
// '/api/x/y', so the client-facing path is '/api' + the bare path.
function registeredApiPaths(src: string): string[] {
    const out: string[] = [];
    const re = /\broute\(\s*['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) out.push('/api' + m[1]);
    // Plus any explicit app.get/app.post(['/x','/api/x']) array literals.
    const reArr = /\bapp\.(?:get|post)\(\s*\[([^\]]+)\]/g;
    while ((m = reArr.exec(src)) !== null) {
        for (const lit of m[1].matchAll(/['"]([^'"]+)['"]/g)) {
            if (lit[1].startsWith('/api/')) out.push(lit[1]);
        }
    }
    return out;
}

// Strip Express `:param` segments so '/api/save/:name' → '/api/save'.
const stripParams = (p: string) => p.replace(/\/:[^/]+/g, '');

const registeredFull = registeredApiPaths(serverSrc);
const registeredStripped = registeredFull.map(stripParams);

/** A client path is covered if a registration matches it exactly, matches it
 *  after param-stripping, or is a deeper route under it (prefix match — handles
 *  base-prefix constants like '/api/pvp' that front '/api/pvp/session'). */
function isCovered(clientPath: string): boolean {
    const all = [...registeredFull, ...registeredStripped];
    return all.some(
        (r) => r === clientPath || r.startsWith(clientPath + '/'),
    );
}

// ─── Handler inventory: every HTTP handler file under api/ ──────────────────────
//
// Express (Railway + cPanel) has NO folder-convention auto-routing — that was
// Vercel, now retired. A handler is reachable ONLY if server-api-routes.ts imports
// and route()s it, so a handler file nobody wired in is dead code that
// 404s everywhere (it used to be reachable via Vercel's folder convention).
// This inventory drives the "no orphaned endpoints" check below.
//
// HTTP handlers only: skip *.test.ts and anything whose file OR directory name
// starts with `_` — that covers shared helpers (api/_utils.ts, api/_auth.ts, …)
// and the api/_realtime/* Socket.IO internals, which are wired via
// attachSocketServer(), not route().

const API_DIR = join(HERE, 'api');
// Non-underscore shared modules under api/. These are compiled with the server
// but are not HTTP endpoints and should not be route() registered.
const HELPER_DIRS = new Set(['combat-adapters', 'combat-core']);

function httpHandlerFiles(dir = API_DIR, prefix = ''): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        if (entry.startsWith('_')) continue;             // helper file or _realtime/ dir
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
            if (HELPER_DIRS.has(entry)) continue;
            out.push(...httpHandlerFiles(full, `${prefix}${entry}/`));
            continue;
        }
        if (!/\.ts$/.test(entry) || entry.endsWith('.test.ts')) continue;
        out.push(`${prefix}${entry.replace(/\.ts$/, '')}`);  // e.g. 'save/[name]', 'player-auth'
    }
    return out;
}

const handlerFiles = httpHandlerFiles();

// ─── Client side: every /api call site ─────────────────────────────────────────

// Real call sites only. Colocated *.test.ts(x) files carry fixture URLs — mock
// image paths, expected-URL equality assertions — that are not client calls and
// would otherwise be reported as unregistered routes. The api/ handler scan
// above skips test files for the same reason.
function walk(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) files.push(...walk(full));
        else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) files.push(full);
    }
    return files;
}

// Match a quote/backtick immediately followed by /api/ and the static run of
// path chars. Requiring the leading quote excludes prose mentions in comments
// (e.g. "// references /api/village/war/declare") while still catching string
// and template-literal call sites. The char class stops at `$`/`{`/quote, so a
// template like `/api/save/${id}` yields the static prefix '/api/save/'.
const CLIENT_API_RE = /['"`](\/api\/[A-Za-z0-9_\-/]*)/g;

function clientApiPaths(): Map<string, string> {
    const found = new Map<string, string>();   // normalized path → first file seen
    for (const file of walk(CLIENT_SRC)) {
        const src = readFileSync(file, 'utf8');
        for (const m of src.matchAll(CLIENT_API_RE)) {
            const normalized = m[1].replace(/\/+$/, '');   // drop trailing slash
            if (normalized === '/api') continue;            // bare prefix, ignore
            if (!found.has(normalized)) {
                found.set(normalized, file.slice(CLIENT_SRC.length + 1));
            }
        }
    }
    return found;
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Express route parity (Railway + cPanel)', () => {
    it('registers the explicit handler list once, after restart and before static serving', () => {
        assert.match(serverEntrySrc, /import \{ registerApiRoutes,[^\n]+from '\.\/server-api-routes\.js'/);
        assert.equal(serverEntrySrc.match(/registerApiRoutes\(route\);/g)?.length, 1);
        const registration = serverEntrySrc.indexOf('registerApiRoutes(route);');
        // Must FIND the restart call (indexOf -1 would satisfy `<` vacuously).
        const restart = serverEntrySrc.indexOf("gracefulShutdown(OPERATOR_RESTART_EXIT_CODE, 'operator restart')");
        assert.ok(restart > -1, 'the operator restart route is present');
        assert.ok(restart < registration);
        assert.ok(registration < serverEntrySrc.indexOf("app.get('/robots.txt'"));
        assert.match(serverEntrySrc, /import '\.\/api\/_force-ipv4\.js';[\s\S]*import \{ registerApiRoutes,/);
    });
    it('opens /restart only with a dedicated, non-placeholder RESTART_TOKEN', () => {
        const route = serverEntrySrc.slice(serverEntrySrc.indexOf("app.post(['/restart', '/api/restart']"),
            serverEntrySrc.indexOf("gracefulShutdown(OPERATOR_RESTART_EXIT_CODE, 'operator restart')"));
        assert.ok(route.length > 0, 'the restart route is found');
        // One leaked internal secret must not restart the game: the old KV proxy token is not a key.
        assert.doesNotMatch(route, /KV_PROXY_TOKEN/);
        assert.match(route, /const expected = dedicated && !isPlaceholderSecret\(dedicated\) \? dedicated : undefined;/);
        assert.match(route, /if \(!expected \|\| !provided \|\| !safeEqual\(provided, expected\)\)/);
    });
    it('registers every /api endpoint the client calls', () => {
        const client = clientApiPaths();
        const missing: string[] = [];
        for (const [path, file] of client) {
            if (!isCovered(path)) missing.push(`${path}  (first used in ${file})`);
        }
        assert.equal(
            missing.length,
            0,
            `Client calls /api endpoints that server-api-routes.ts does NOT register.\n` +
            `Express (Railway + cPanel) serves only explicitly registered handlers — add a ` +
            `route() (and the matching import) in server-api-routes.ts:\n  - ` +
            missing.join('\n  - '),
        );
    });

    it('parsed a sane number of client endpoints (scan did not silently break)', () => {
        // Guard against the regex/path resolution silently matching nothing and
        // turning this whole test into a no-op.
        assert.ok(
            clientApiPaths().size >= 20,
            `Only found ${clientApiPaths().size} client /api paths — the scan ` +
            `looks broken (expected dozens).`,
        );
    });

    it('mounts the dynamic param routes with all HTTP methods', () => {
        // Finding #6: method/param sanity for the dynamic endpoints. route()
        // registers via app.all(), so GET/POST/DELETE are all covered — assert
        // both the param routes and the app.all() wiring are present.
        assert.match(serverSrc, /route\(\s*['"]\/save\/:name['"]/, 'missing /save/:name route');
        // The cPanel KV proxy and its overlay migrations were removed with the
        // overlay (2026-10-02). Nothing may serve save blobs over them again.
        assert.doesNotMatch(serverSrc, /route\(\s*['"]\/(?:kv\/:op|admin\/migrate-kv|admin\/migrate-to-base)['"]/,
            'the retired cPanel KV proxy routes must stay unmounted');
        assert.match(serverSrc, /app\.all\(\s*paths/, 'route() should mount via app.all() so every method is served');
    });

    it('serves canonical SEO files and wires duplicate-domain redirects before SPA fallback', () => {
        assert.match(serverSrc, /app\.get\(\s*['"]\/robots\.txt['"]/, 'server.ts should serve a real /robots.txt before SPA fallback');
        assert.match(serverSrc, /app\.get\(\s*['"]\/sitemap\.xml['"]/, 'server.ts should serve a real /sitemap.xml before SPA fallback');
        assert.match(serverSrc, /shouldRedirectToCanonical\(req\.headers\.host,\s*req\.path\)/, 'legacy duplicate host redirect middleware is missing');
        assert.match(serverSrc, /canonicalRedirectLocation\(req\.originalUrl\)/, 'redirect should preserve path and query via originalUrl');
        assert.match(serverSrc, /X-Robots-Tag['"],\s*['"]noindex/, 'legacy fallback responses should carry X-Robots-Tag: noindex');
        assert.ok(
            serverSrc.indexOf("app.get('/robots.txt'") < serverSrc.indexOf('express.static(staticDir'),
            '/robots.txt must be registered before express.static',
        );
        assert.ok(
            serverSrc.indexOf('shouldRedirectToCanonical(req.headers.host, req.path)') < serverSrc.indexOf('express.static(staticDir'),
            'duplicate-domain redirect middleware must run before SPA fallback/static serving',
        );
    });

    it('defaults every API answer to private, no-store unless its handler sets its own caching', () => {
        const start = serverSrc.indexOf('function route(path: string');
        const adapter = serverSrc.slice(start, serverSrc.indexOf('await handler(req, res);', start));
        assert.match(adapter, /if \(!res\.getHeader\('Cache-Control'\)\) res\.setHeader\('Cache-Control', 'private, no-store'\);/,
            'per-player API responses must not be cacheable by Cloudflare by default');
        for (const shared of ['api/game-state.ts', 'api/world-state.ts', 'api/weekly-boss.ts', 'api/img.ts']) {
            assert.match(readFileSync(join(HERE, shared), 'utf8'), /Cache-Control/, `${shared} keeps its explicit shared caching`);
        }
    });

    it('404s missing static asset URLs before the SPA fallback', () => {
        assert.match(serverSrc, /_STATIC_ASSET_URL_RE/, 'missing static asset URL guard');
        assert.match(serverSrc, /Static asset not found/, 'missing asset guard should return a clear 404 body');
        assert.match(serverSrc, /res\.setHeader\(['"]Cache-Control['"],\s*['"]no-store['"]\)/, 'missing asset guard must not be cacheable');
        assert.ok(
            serverSrc.indexOf('app.use(express.static(staticDir') < serverSrc.indexOf('app.get(_STATIC_ASSET_URL_RE'),
            'asset guard should run after express.static so real files still serve',
        );
        assert.ok(
            serverSrc.indexOf('app.get(_STATIC_ASSET_URL_RE') < serverSrc.indexOf('app.get(/(.*)/'),
            'asset guard must run before SPA fallback so missing chunks do not receive index.html',
        );
    });

    it('returns non-cacheable JSON 404s for unknown API routes before the SPA fallback', () => {
        assert.match(serverSrc, /API route not found\./, 'unknown API guard is missing');
        assert.ok(
            serverSrc.indexOf('API route not found.') < serverSrc.indexOf('app.get(/(.*)/'),
            'unknown API guard must run before the SPA fallback',
        );
    });
});

describe('handler wiring (no orphaned endpoints)', () => {
    it('imports every api/ HTTP handler file in server-api-routes.ts', () => {
        // server-api-routes.ts imports each handler as `from './api/<relpath>.js'` (the
        // dynamic ones keep their literal filename, e.g. './api/save/[name].js'),
        // so the import specifier is the reliable "is it wired?" signal — more
        // robust than matching route paths against file names.
        const missing = handlerFiles.filter((rel) => !serverSrc.includes(`./api/${rel}.js`));
        assert.equal(
            missing.length,
            0,
            `These api/ HTTP handler files are not imported in server-api-routes.ts, so they ` +
            `are unreachable on Express (Railway + cPanel) — Vercel's folder-convention ` +
            `auto-routing is retired. Wire each with an import + route() in server-api-routes.ts:\n  - ` +
            missing.map((r) => `api/${r}.ts`).join('\n  - '),
        );
    });

    it('enumerated the api/ handler files (filesystem scan did not silently break)', () => {
        assert.ok(
            handlerFiles.length >= 20,
            `Only found ${handlerFiles.length} api/ handler files — the scan looks broken.`,
        );
    });

    it('registers (not just imports) every api/ HTTP handler in server-api-routes.ts', () => {
        // The import check above proves the `from './api/x.js'` specifier exists,
        // but an imported-yet-never-route()d handler still 404s. This proves the
        // imported identifier is referenced again (in a route()/app.* call),
        // closing the "imported but unwired" gap the import scan alone misses.
        const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const unwired = handlerFiles.filter((rel) => {
            const imp = serverSrc.match(new RegExp(`import\\s+(\\w+)\\s+from\\s+['"]\\./api/${esc(rel)}\\.js['"]`));
            if (!imp) return false;   // a missing import is the previous test's job
            const ident = imp[1];
            const uses = (serverSrc.match(new RegExp(`\\b${ident}\\b`, 'g')) ?? []).length;
            return uses <= 1;         // appears only in its own import → never registered
        });
        assert.equal(
            unwired.length,
            0,
            `These api/ handlers are imported but never referenced in a route()/app.* ` +
            `registration in server-api-routes.ts, so they 404 despite being imported:\n  - ` +
            unwired.map((r) => `api/${r}.ts`).join('\n  - '),
        );
    });
});

describe('release operations wiring', () => {
    it('reports an immutable deployment SHA from platform/build metadata', () => {
        assert.match(serverSrc, /RAILWAY_GIT_COMMIT_SHA/, 'health must consume Railway commit metadata');
        assert.match(serverSrc, /BUILD_COMMIT/, 'health must support a generic Docker build commit');
        assert.match(serverSrc, /commitSource/, 'health should disclose where its commit identity came from');
    });

    it('drains normal platform termination signals', () => {
        assert.match(serverSrc, /process\.once\(['"]SIGTERM['"]/, 'SIGTERM must trigger graceful drain');
        assert.match(serverSrc, /process\.once\(['"]SIGINT['"]/, 'SIGINT must trigger graceful drain');
        assert.match(serverSrc, /stopSnapshotCron\(\)/, 'shutdown must stop background cron timers');
        assert.match(serverSrc, /stopGameLoop\(\)/, 'shutdown must stop the realtime game loop');
    });

    it('protects and coalesces the storage-mutating deep health probe', () => {
        assert.match(serverSrc, /HEALTH_DEEP_TOKEN/, 'deep health should support a monitor token');
        assert.match(serverSrc, /if \(!expected\) return process\.env\.NODE_ENV !== ['"]production['"]/, 'deep health must fail closed without a token in production');
        assert.match(serverSrc, /_deepHealthInFlight/, 'deep health should coalesce concurrent probes');
        assert.match(serverSrc, /_deepHealthCache/, 'deep health should briefly cache probe results');
        assert.match(serverSrc, /enforceRateLimit\(req, res, ['"]deep-health['"]/, 'deep health should be rate limited');
    });
});

describe('android asset links', () => {
    /*
     * Android never reads /.well-known/assetlinks.json itself — it asks Google's
     * Digital Asset Links service, which caches OUR response for exactly as long
     * as the Cache-Control header allows, and which cannot be purged: no
     * dashboard button, no API, no support request.
     *
     * That made a one-hour TTL genuinely expensive. Correcting a fingerprint
     * looked like it had failed for an hour: the file was right, the app still
     * showed a browser address bar, and reinstalling changed nothing because the
     * stale answer lived upstream. The only fix was waiting without knowing
     * whether waiting was the fix.
     */
    it('caches for minutes, not an hour — the upstream cache cannot be purged', () => {
        const match = serverSrc.match(/assetlinks\.json[\s\S]{0,2000}?Cache-Control',\s*'public,\s*max-age=(\d+)'/);
        assert.ok(match, 'the assetlinks route must set an explicit Cache-Control');
        const seconds = Number(match[1]);
        assert.ok(
            seconds > 0 && seconds <= 600,
            `assetlinks max-age is ${seconds}s; keep it <= 600 so a fingerprint change propagates in minutes`,
        );
    });

    it('answers 404 rather than an empty statement list when unconfigured', () => {
        // An empty `[]` is a VALID document meaning "this domain authorises no
        // app" — a deliberate deny. A 404 says "not set up yet", which is true
        // and leaves the door open.
        assert.match(serverSrc, /assetlinks-not-configured/);
    });
});
