/**
 * Active Railway Express server for the ShinobiX runtime.
 *
 * cPanel / Phusion Passenger is retained only as a compatibility and rollback
 * target while its retirement runbook remains available; it is not the active
 * deployment path.
 *
 * Wraps the existing Vercel-style handler functions so they run under
 * Express without any changes to the individual handler files.
 *
 * Route registration pattern:
 *   Both the bare path (/save/:name) and the prefixed path (/api/save/:name)
 *   are registered so the app works regardless of whether Passenger strips
 *   the /api prefix before it reaches the Node process.
 */

// Must be first: pins outbound connections to IPv4 when FORCE_IPV4=1 (Railway).
// No-op on cPanel (gated on the env var) so it never clobbers app.js's dispatcher.
import './api/_force-ipv4.js';

import { startGameLoop, stopGameLoop } from './api/_realtime/game-loop.js';
import { createHashedAssetTest } from './api/_static-hashed-assets.js';
import { petModelDelivery } from './api/_pet-model-delivery.js';
import { journeyMapWebp } from './api/_journey-map-webp.js';
import { startNpcPresence } from './api/_npc-presence.js';
import { startNpcDuelDriver } from './api/_npc-duel-driver.js';
import { startNpcVillageCampaign } from './api/_npc-village-campaign.js';
import { startNpcCardDuelDriver } from './api/_npc-card-duel-driver.js';
import { startNpcClanWarCampaign } from './api/_npc-clan-war-campaign.js';
import { startNpcHunts } from './api/_npc-hunt.js';
import { attachSocketServer, closeSocketServer, getIo } from './api/_realtime/socket.js';
import { onlineStore } from './api/_realtime/online-store.js';
import { runtimeMetricsSampler } from './api/_runtime-metrics.js';
import { restorePresenceSnapshot, savePresenceSnapshot, startPresenceSnapshots, stopPresenceSnapshots } from './api/_realtime/presence-snapshot.js';
import { startSnapshotCron, stopSnapshotCron } from './api/cron/_scheduler.js';
import { closeStoragePool, kv, storagePoolStats } from './api/_storage.js';
import { handOffLiveStreams } from './api/pvp/_stream-handoff.js';
import { flushBetaMetrics } from './api/_beta-metrics.js';
import { drainBackgroundWork, stopBackgroundWork } from './api/_background-work.js';
import { startClanHallTierInitialization, startTerritoryInitialization, stopStartupInitialization } from './api/_startup-initialization.js';
import { startupFailureKind } from './api/_startup-recovery.js';
import { drainRuntime } from './api/_graceful-shutdown.js';
import { runtimeTimeouts } from './api/_runtime-timeouts.js';
import compression from 'compression';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { startTournamentClock } from './api/tournaments/_store.js';
import { enforceRateLimit, flushRefusalLog } from './api/_ratelimit.js';
import { readRequestMetrics, recordRequestMetric, requestSloAlert } from './api/_request-metrics.js';
import { readGameMetrics } from './api/_game-metrics.js';
import { readSaveFieldMetrics } from './api/save/_save-field-metrics.js';
import { safeLogValue } from './api/_safe-log.js';
import { clientIp, noteRealIpAgreementOnce } from './api/_client-ip.js';

// ─── Handler imports ─────────────────────────────────────────────────────────
// Handlers import their req/res types from the local shim api/_vercel.d.ts
// with `import type` only — erased at compile time, no runtime dependency.

import { registerApiRoutes, type AnyHandler, villageWarMapEnabled, googleRedirectUriProblem } from './server-api-routes.js';

// Shared auth helper — constant-time compare for the restart endpoint.
import { isAdmin, safeEqual, isPlaceholderSecret, maybeRefreshPlayerToken, PLAYER_TOKEN_REFRESH_HEADER, weakSecretWarnings } from './api/_auth.js';
// CORS origin predicate — single source of truth, shared with cors() and the
// Socket.IO layer so the three CORS surfaces can't drift (CLAUDE.md). Handles
// the static allowlist, EXTRA_ALLOWED_ORIGINS env additions, and the localhost
// dev origins (non-production only). No *.up.railway.app wildcard.
import { isAllowedOrigin, isMalformedJsonBodyError, MALFORMED_JSON_BODY_ERROR } from './api/_utils.js';
import { classifyBodyLimit, DEFAULT_JSON_LIMIT, isOversizedBodyError } from './api/_body-limits.js';
import { publicErrorPayload, securityHeaders } from './api/_http-security.js';
import { evaluateLaunchControl, presenceStateJobsDisabled } from './api/_launch-controls.js';
import { captureExpressException, serverSentryDataCollection } from './api/_sentry-context.js';
import { sanitizeSentryEvent } from './shared/observability-sanitize.js';
import { worldStandingFigureUrl } from './shared/world-standing-figure.js';
import { LEGACY_ITEM_ART } from './shared/legacy-item-art.js';
import { chronicleLegacyArtRedirect } from './shared/chronicle-legacy-art.js';
import {
    canonicalRedirectLocation,
    isLegacyDuplicateHost,
    robotsTxt,
    shouldRedirectToCanonical,
    sitemapXml,
} from './api/_canonical-domain.js';

// ─── Sentry (optional, env-gated server error reporting) ───────────────────────
// Activates ONLY when SENTRY_DSN is set. The require is guarded so a cPanel box
// whose node_modules predates this dependency still boots — the cPanel auto-deploy
// does git reset + Passenger restart but NOT `npm install`, so an unconditional
// require of a not-yet-installed module would crash-loop the box. Here it just
// logs a warning and runs without reporting. Set SENTRY_DSN on Railway (and, after
// a manual cPanel "Run NPM Install", on cPanel) to enable. Errors only — no perf
// tracing — to stay inside the free-tier event quota.
let Sentry: typeof import('@sentry/node') | null = null;
if (process.env.SENTRY_DSN) {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        Sentry = require('@sentry/node') as typeof import('@sentry/node');
        Sentry.init({
            dsn: process.env.SENTRY_DSN,
            environment: process.env.NODE_ENV || 'production',
            release: [
                process.env.RAILWAY_GIT_COMMIT_SHA,
                process.env.BUILD_COMMIT,
                process.env.GIT_COMMIT_SHA,
                process.env.SOURCE_VERSION,
            ].map((value) => String(value ?? '').trim()).find((value) => /^[0-9a-f]{7,64}$/i.test(value)),
            tracesSampleRate: 0,
            dataCollection: serverSentryDataCollection,
            // SDK 11 adds a stack to plain messages, which would regroup the SLO alert.
            attachStacktrace: false,
            beforeSend: (event) => sanitizeSentryEvent(event),
            // Sentry's default uncaughtException integration captures, flushes
            // and calls process.exit on its own, which skipped gracefulShutdown
            // below and severed whatever save or reward write was in flight.
            // With this off it only captures when another handler is registered
            // (ours below), and that handler drains before exiting.
            integrations: [Sentry.onUncaughtExceptionIntegration({ exitEvenIfOtherHandlersAreRegistered: false })],
        });
        console.log('[sentry] server error reporting enabled');
    } catch (err) {
        console.warn('[sentry] @sentry/node unavailable — error reporting disabled:', (err as Error)?.message);
        Sentry = null;
    }
}

// ─── Process-level resilience ──────────────────────────────────────────────────

// The HTTP server handle, assigned once it's created below. Referenced by
// gracefulShutdown so a restart or an uncaught crash can drain in-flight
// requests before exiting, instead of severing them mid-response.
let _httpServer: import('node:http').Server | undefined;
let _shutdownStarted = false;
let _stopTournamentClock: (() => void) | undefined;

// Drain in-flight requests, then exit so the supervisor respawns a fresh worker
// (Passenger on cPanel, the platform on Railway). A bare process.exit() cuts
// whatever request is in flight — on cPanel that reaches the caller as a
// Passenger 502 "Incomplete response received from application" (exactly the
// GET /api/save/* error this guards against). server.close() stops accepting new
// connections and fires its callback once active requests finish;
// closeIdleConnections() drops parked keep-alive sockets so the callback isn't
// held open by an idle client. A bounded backstop force-exits if draining stalls
// (a slow/streaming response), so a restart can never hang forever.
function gracefulShutdown(code: number, reason: string): void {
    if (_shutdownStarted) return;
    _shutdownStarted = true;
    console.log(`[shutdown] draining in-flight requests (${reason})`);
    // Hand every open PvP battle stream to the replacement server first: each
    // viewer is told to reconnect now (api/pvp/_stream-handoff.ts) instead of
    // being held here, unable to hear moves made on the new server, until the
    // drain budget cuts it. This also stops long-lived streams holding the
    // HTTP drain open.
    try {
        const handedOff = handOffLiveStreams();
        if (handedOff) console.log(`[shutdown] handed ${handedOff} PvP stream(s) to the replacement`);
    } catch { /* a handoff failure must never block shutdown */ }
    // Write the rate-limit refusals counted since the last minute's summary, so
    // a deploy doesn't swallow them (api/_ratelimit.ts).
    try { flushRefusalLog(); } catch { /* logging must never block shutdown */ }
    const timeoutMs = runtimeTimeouts().shutdownMs;
    void drainRuntime({
        stopAdmission() {
            stopBackgroundWork();
            stopStartupInitialization();
            stopGameLoop();
            stopSnapshotCron();
            stopPresenceSnapshots();
            _stopTournamentClock?.();
        },
        drainHttp: () => new Promise<void>(resolve => {
            if (!_httpServer) return resolve();
            _httpServer.close(() => resolve());
            _httpServer.closeIdleConnections();
        }),
        closeRealtime: closeSocketServer,
        savePresence: () => presenceStateJobsDisabled() ? Promise.resolve() : savePresenceSnapshot(),
        drainBackground: drainBackgroundWork,
        flushMetrics: flushBetaMetrics,
        closeStorage: closeStoragePool,
        forceCloseHttp: () => _httpServer?.closeAllConnections(),
        reportError: (stage, error) => console.warn(`[shutdown] ${stage}:`, safeLogValue(String(error))),
    }, timeoutMs).then(result => {
        console.log(`[shutdown] exiting worker (${reason}: ${result.outcome}; stage=${result.stage}; elapsedMs=${result.elapsedMs}; budgetMs=${timeoutMs})`);
        process.exit(code);
    });
}

// Last-resort crash guards. These used to be registered only when Sentry was
// off, because Sentry's default uncaughtException integration captures,
// flushes and exits on its own; but that exit was a bare process.exit that
// skipped gracefulShutdown, so on Railway (Sentry on) a crash severed whatever
// save or reward write was in flight. Sentry is now initialised with
// exitEvenIfOtherHandlersAreRegistered: false (above), so it still captures the
// error and leaves the exit to the handler here. Without these a single stray
// async throw kills the worker mid-response as a 502 AND leaves no app-level
// stack trace. An unhandledRejection is logged and SURVIVED — Node 22 would
// otherwise crash the worker, and a rejection is rarely process-corrupting
// (Sentry's own rejection handler only warns). An uncaughtException is logged
// with its stack, then drained-and-exited: the process state is undefined after
// one, so we don't resume — but we exit cleanly instead of hard-crashing.
process.on('unhandledRejection', (reason) => {
    console.error('[fatal-guard] unhandledRejection (surviving):',
        reason instanceof Error ? (reason.stack ?? reason.message) : reason);
});
process.on('uncaughtException', (err) => {
    console.error('[fatal-guard] uncaughtException:', err?.stack ?? err);
    gracefulShutdown(1, 'uncaughtException');
});

// Railway and other container supervisors use SIGTERM for deploy replacement.
// Drain exactly the same way as an operator restart or fatal exception so an
// in-flight save/reward write is not cut in half. The supervisor must allow the
// runtime's configured drain budget before forcing an external SIGKILL.
process.once('SIGTERM', () => gracefulShutdown(0, 'SIGTERM'));
process.once('SIGINT', () => gracefulShutdown(0, 'SIGINT'));

// ─── App setup ───────────────────────────────────────────────────────────────

// Village War Map and Weekly Clan Boss ship on by default. Their handlers and
// background jobs read the canonical server-only release helpers directly, so
// an emergency kill switch cannot disagree with process-start mutation.

// Legacy is the one live system with a REQUIRED opt-in: api/_legacy-track.ts
// gates on ENABLE_LEGACY==='1' and every /legacy/* route 404s without it. The
// client no longer renders into that hole — api/player/_public-capabilities.ts
// reports `legacy: configuration-unavailable`, and every Legacy surface
// (HallOfLegends, LegacyPanel, Profile, UserView, VillageTavern, WorldMap,
// DailyBriefingModal) gates on useLegacyAvailability(); all but LegacyPanel
// are pinned by src/lib/mixed-feature-capability-gates.test.ts. So the flag
// being unset is not BROKEN UI any more; it is a whole system silently
// ABSENT, which an operator still wants to see. It is deliberately NOT
// force-set here (that would be a balance decision, not a config fix); say
// so loudly at startup instead, so a missing var shows up in the deploy log
// rather than in a player report.
if (process.env.ENABLE_LEGACY !== '1') {
    console.warn(
        '[startup] ENABLE_LEGACY is not set — the Legacy system (Sage/Trial, Hall of Legends, era titles) '
        + 'is OFF: every /legacy/* route will 404 and the client hides its Legacy surfaces, so players '
        + 'see no trace of the feature. Set ENABLE_LEGACY=1 to enable it, or ignore this if Legacy is '
        + 'intentionally disabled.',
    );
}

const app = express();
// Express announces itself on every response by default. Nothing reads the
// banner, and it tells a scanner which framework's CVEs to try first.
app.disable('x-powered-by');

app.use((_req: Request, res: Response, next: NextFunction) => {
    for (const [name, value] of Object.entries(securityHeaders())) {
        res.setHeader(name, value);
    }
    next();
});

// JSON body parsing. The vast majority of routes carry tiny JSON (polls, moves,
// player actions); only a handful of routes legitimately POST large bodies. The
// default is 256 KB so a malicious multi-MB body to e.g. /api/pvp/move cannot
// force a large buffer + synchronous parse before any auth check.
// Route-specific JSON body limits (see api/_body-limits.ts). The 50 MB parser is
// scoped to the exact image/import routes that need it — NOT the whole /admin/*
// tree. Player saves get a 1 MB parser (the save handler already rejects
// >1 MB). Content publish and the leadership-portrait POST to /api/game-state
// get 5 MB with admin credentials; the challenge routes (whole live character)
// keep 5 MB, and the profile portrait / starter pet get 2 MB.
// The default dropped from 5 MB to 256 KB (2026-11-16 audit): it parses before
// any auth check on every route. The routes that legitimately post more are
// named in api/_body-limits.ts and keep a larger parser below.
const jsonBig = express.json({ limit: '50mb' });
const jsonLarge = express.json({ limit: '5mb' });
const jsonMedium = express.json({ limit: '2mb' });
const jsonSave = express.json({ limit: '1mb' });
const jsonDefault = express.json({ limit: DEFAULT_JSON_LIMIT });
// The Tebex purchase webhook authenticates an HMAC over the EXACT raw bytes, so
// this parser stashes the raw Buffer on req.rawBody. Express parses and discards
// the original otherwise, and a re-stringified body does not reproduce it
// byte-for-byte — Tebex's docs call out Express by name for this. The capture
// runs ONLY for that one path; every other request skips it.
const jsonWebhook = express.json({
    limit: '512kb',
    verify: (req, _res, buf) => { (req as unknown as { rawBody?: Buffer }).rawBody = buf; },
});
function isBillingWebhookPath(path: string): boolean {
    return path === '/tebex/webhook' || path === '/api/tebex/webhook';
}
app.use((req: Request, res: Response, next: NextFunction) => {
    if (isBillingWebhookPath(req.path)) return jsonWebhook(req, res, next);
    switch (classifyBodyLimit(req.path)) {
        // The 50 MB parser only for a request that already carries admin
        // credentials (a synchronous HMAC/compare, no storage). Everyone else on
        // a big-body route gets 5 MB, which a player's largest legitimate body
        // (one image, capped at 3 MB by images.ts) fits inside, so an
        // anonymous caller can no longer make the server buffer and parse
        // 50 MB before any auth check runs.
        case 'big':  return isAdmin(req) ? jsonBig(req, res, next) : jsonLarge(req, res, next);
        case 'save': return jsonSave(req, res, next);
        // Whole-blob admin writes (content publish, leadership portraits): 5 MB
        // with admin credentials, 1 MB for the player kinds of game-state.
        case 'admin-large': return isAdmin(req) ? jsonLarge(req, res, next) : jsonSave(req, res, next);
        case 'large':  return jsonLarge(req, res, next);
        case 'medium': return jsonMedium(req, res, next);
        default:     return jsonDefault(req, res, next);
    }
});
// Every client call posts JSON; the only form-encoded inbound bodies are small
// (an OAuth-style callback's handful of fields). 100 kb is generous for those
// and keeps a pre-auth form body from buffering megabytes on any route.
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Per-request correlation id — a short, greppable token on every request,
// echoed in the x-request-id response header (visible in the browser network
// tab even cross-origin) and included in the 500 error log + body. Lets a
// player's "it broke" screenshot be matched to the exact server log line — the
// single biggest observability lift for a one-person ops team. Reuses an
// inbound id if an upstream proxy already set one.
app.use((req: Request, res: Response, next: NextFunction) => {
    const inbound = req.headers['x-request-id'];
    const id = (typeof inbound === 'string' && inbound.length > 0 && inbound.length <= 64)
        ? inbound
        : randomUUID().slice(0, 8);
    (req as Request & { id?: string }).id = id;
    res.setHeader('x-request-id', id);
    // Once per process: does Railway's X-Real-IP agree with Cloudflare's
    // CF-Connecting-IP? Logs a boolean only — never either address.
    noteRealIpAgreementOnce(req);
    next();
});

// Short rolling request telemetry for release health. It is intentionally
// in-process, bounded, and path-grouped: no player names are retained and a
// request flood cannot grow memory without limit. A protected deep-health call
// exposes p50/p95/p99 and 5xx rates; sustained SLO breaches also emit a
// throttled warning to logs and Sentry.
app.use((req: Request, res: Response, next: NextFunction) => {
    const started = process.hrtime.bigint();
    res.once('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
        recordRequestMetric({
            method: req.method,
            path: req.path,
            statusCode: res.statusCode,
            durationMs,
        });
        const alert = requestSloAlert();
        if (alert) {
            console.warn(alert);
            try {
                // The SLO snapshot is global. This callback still runs inside
                // the request that triggered evaluation, so explicitly replace
                // that request's transaction label before reporting to Sentry.
                // Otherwise a global p95 breach can look like it belongs to an
                // innocent route such as /api/player/roster.
                Sentry?.withScope((scope) => {
                    scope.setTransactionName('request-slo/global');
                    scope.setTag('request_slo_scope', 'global');
                    scope.setContext(
                        'request_slo',
                        readRequestMetrics() as unknown as Record<string, unknown>,
                    );
                    Sentry?.captureMessage(alert, 'warning');
                });
            } catch { /* reporting must never affect a response */ }
        }
    });
    next();
});

// Global CORS — restrict to known origins so a malicious site can't initiate
// authenticated requests from a visitor's browser. The origin predicate is
// imported from api/_utils.ts (single source of truth) so this middleware and
// cors() can never drift.
// Mirror the safe-method allowlist from api/_utils.ts cors(). The old
// version sent `*` for ANY method when no Origin was present, which is
// strictly looser than cors() (which only allows `*` for safe methods). An
// unsafe method with no Origin gets no ACAO header now, matching cors().
const SAFE_METHODS = new Set<string>(['GET', 'HEAD', 'OPTIONS']);
app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = (req.headers.origin as string | undefined) ?? '';
    const method = (req.method ?? 'GET').toUpperCase();
    if (origin && isAllowedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
    } else if (!origin && SAFE_METHODS.has(method)) {
        res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password, x-admin-token, x-player-password, x-player-name, x-player-token, x-kv-token, x-client-fp');
    // Response headers the browser is allowed to read cross-origin. Without this
    // the sliding-token refresh header is invisible to the client on the dev
    // origin (vite :5173 → API), and sessions would still expire there.
    res.setHeader('Access-Control-Expose-Headers', PLAYER_TOKEN_REFRESH_HEADER);
    // HSTS: tell browsers to always use HTTPS for this host (1 year). Only emit
    // it on responses that actually arrived over HTTPS — both Railway's edge and
    // cPanel's Apache terminate TLS and forward with x-forwarded-proto. Per the
    // HSTS spec the header must not be sent over plain HTTP, and gating this way
    // also avoids HSTS-locking http://localhost during local dev. Apex only — no
    // includeSubDomains, so it can't affect a not-yet-configured subdomain.
    if (req.headers['x-forwarded-proto'] === 'https') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }
    next();
});

// Sliding session-token refresh. A player token is valid for 24h and used to be
// mintable ONLY at login, so an ordinary player was thrown a "session timed out,
// re-enter your password" modal once a day — the client is token-first and keeps
// no password to silently re-mint with. Here, any request arriving with a token
// that is still valid but more than halfway through its life gets a freshly
// minted replacement handed back on a response header, which the client swaps in
// transparently. Active play therefore never expires; the TTL now bounds
// INACTIVITY instead.
//
// Runs before the routes so it covers every handler, and is entirely
// best-effort: maybeRefreshPlayerToken returns null (and any throw is swallowed)
// whenever the token is absent, malformed, already expired, epoch-revoked, or
// still fresh, and the request then proceeds untouched. It never authenticates
// anything — handlers still run their own authedPlayer checks.
//
// UNSAFE METHODS ONLY. A minted token is a credential scoped to ONE account, so
// it must never land in a shared cache: Cloudflare fronts this origin and does
// cache some GET responses, and a cached refresh header would hand one player's
// session token to whoever got the cache hit. Restricting emission to methods
// Cloudflare never caches removes that risk structurally, rather than relying on
// a Cache-Control header that a downstream handler is free to overwrite. Nothing
// is lost in coverage: an active client POSTs constantly (api/player/heartbeat
// is POST-only, and the autosave POSTs to /api/save/:name every 15s), so it will
// always be offered a refresh well inside the 12h window.
const TOKEN_REFRESH_METHODS = new Set<string>(['POST', 'PUT', 'PATCH', 'DELETE']);
app.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
        const raw = req.headers['x-player-token'];
        const token = Array.isArray(raw) ? raw[0] : raw;
        if (token && TOKEN_REFRESH_METHODS.has((req.method ?? '').toUpperCase())) {
            const refreshed = await maybeRefreshPlayerToken(token);
            if (refreshed) {
                res.setHeader(PLAYER_TOKEN_REFRESH_HEADER, refreshed);
                // Belt-and-braces against any intermediary that would cache this
                // response despite the unsafe method.
                res.setHeader('Cache-Control', 'private, no-store');
            }
        }
    } catch {
        /* refresh is a convenience — never let it fail a request */
    }
    next();
});

// gzip/deflate response compression. Registered BEFORE the routes so it covers
// API JSON responses too — not just the static SPA bundle (it used to sit after
// every route(), so only the bundle was ever compressed). The filter skips
// Server-Sent Events (text/event-stream, e.g. api/pvp/stream.ts): compression
// buffers the response, which would stall a live stream, so SSE must pass
// through uncompressed. Params are left unannotated so they pick up
// compression's own (IncomingMessage, ServerResponse) signature.
app.use(compression({
    filter: (req, res) => {
        const type = String(res.getHeader('Content-Type') ?? '');
        if (type.includes('text/event-stream')) return false;
        return compression.filter(req, res);
    },
}));

/**
 * Register a handler on both the bare path and /api-prefixed path.
 * req.params are merged into req.query so handlers using req.query.name
 * (e.g. save/[name].ts) work with Express route params too.
 */
function route(path: string, handler: AnyHandler) {
    const paths = [path, `/api${path}`];
    app.all(paths, async (req: Request, res: Response, next: NextFunction) => {
        try {
            const control = evaluateLaunchControl({
                path,
                method: req.method,
                body: req.body,
            });
            if (!control.allowed) {
                res.setHeader('Cache-Control', 'no-store');
                res.setHeader('Retry-After', String(control.retryAfterSeconds));
                res.status(control.status).json({
                    ok: false,
                    error: control.error,
                    code: control.code,
                });
                return;
            }
            // Merge route params into query so Vercel-style handlers work, then pass
            // the REAL request object through.
            //
            // This used to build `{ ...req, query, headers, method, body, rawBody }`.
            // Object spread copies own enumerable properties only, so every prototype
            // method was silently dropped — `{...req}.on` is `undefined`. That broke
            // the one handler using request stream methods: api/pvp/stream.ts calls
            // `req.on('close', …)` to notice a disconnect, which threw AFTER the SSE
            // headers and first event were already sent. The client saw the stream
            // open, marked itself connected, then received nothing more and never
            // fired `onerror`, so it never fell back to polling — a PvP board frozen
            // on stale state until Cloudflare's idle timeout. The response was never
            // ended either, holding the socket and logging a Sentry exception on every
            // connect.
            //
            // `query` is a getter with no setter on the Express 5 request prototype, so
            // plain assignment throws in strict mode; define an own property to shadow
            // it. Everything else the Vercel-style handlers read (headers, method,
            // body) already lives on `req`.
            Object.defineProperty(req, 'query', {
                value: { ...req.query, ...req.params },
                writable: true,
                enumerable: true,
                configurable: true,
            });
            // API answers are per-player unless a handler says otherwise. Cloudflare fronts
            // this origin and caches some GETs, so the safe default is private, no-store;
            // the deliberately shared ones (game-state, world-state, weekly-boss, img) set
            // their own Cache-Control, which replaces this.
            if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'private, no-store');
            await handler(req, res);
        } catch (err) {
            next(err);
        }
    });
}

// ─── Health / debug routes ───────────────────────────────────────────────────
// (auto-deploy smoke test)

// Cached at module-load time so each request is a free read.
const _BUILD_INFO = (() => {
    const startedAt = new Date().toISOString();
    const configured = [
        process.env.RAILWAY_GIT_COMMIT_SHA,
        process.env.BUILD_COMMIT,
        process.env.GIT_COMMIT_SHA,
        process.env.SOURCE_VERSION,
    ].map((value) => String(value ?? '').trim()).find((value) => /^[0-9a-f]{7,64}$/i.test(value));
    if (configured) {
        const commit = configured.toLowerCase();
        return { commit, commitShort: commit.slice(0, 8), commitSource: 'environment', startedAt };
    }
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require('node:fs') as typeof import('node:fs');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const path = require('node:path') as typeof import('node:path');
        const headPath = path.join(__dirname, '..', '.git', 'HEAD');
        const head = fs.readFileSync(headPath, 'utf8').trim();
        const ref = head.startsWith('ref: ') ? head.slice(5) : null;
        const sha = ref
            ? fs.readFileSync(path.join(__dirname, '..', '.git', ref), 'utf8').trim()
            : head;
        if (!/^[0-9a-f]{7,64}$/i.test(sha)) throw new Error('invalid git commit');
        const commit = sha.toLowerCase();
        return { commit, commitShort: commit.slice(0, 8), commitSource: 'git', startedAt };
    } catch {
        return { commit: 'unknown', commitShort: 'unknown', commitSource: 'unknown', startedAt };
    }
})();

type DbHealthResult = Awaited<ReturnType<typeof runDbHealthProbe>>;
type DeepHealthSource = 'hit' | 'shared' | 'miss';
const _DEEP_HEALTH_CACHE_MS = Math.min(60_000, Math.max(1_000, Number(process.env.DEEP_HEALTH_CACHE_MS) || 15_000));
let _deepHealthCache: { expiresAt: number; result: DbHealthResult } | null = null;
let _deepHealthInFlight: Promise<DbHealthResult> | null = null;

function deepHealthAuthorized(req: Request): boolean {
    const expected = String(process.env.HEALTH_DEEP_TOKEN ?? '').trim();
    // Local development can run the probe without secret plumbing. Production
    // fails closed: the deep route mutates storage and exposes topology/metrics.
    if (!expected) return process.env.NODE_ENV !== 'production';
    const authorization = headerValue(req.headers.authorization);
    const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    const explicit = headerValue(req.headers['x-health-token']);
    const provided = explicit || bearer;
    return !!provided && safeEqual(provided, expected);
}

async function getDbHealthProbe(): Promise<{ result: DbHealthResult; source: DeepHealthSource }> {
    const now = Date.now();
    if (_deepHealthCache && _deepHealthCache.expiresAt > now) {
        return { result: _deepHealthCache.result, source: 'hit' };
    }
    if (_deepHealthInFlight) {
        return { result: await _deepHealthInFlight, source: 'shared' };
    }
    const pending = runDbHealthProbe();
    _deepHealthInFlight = pending;
    try {
        const result = await pending;
        _deepHealthCache = { result, expiresAt: Date.now() + _DEEP_HEALTH_CACHE_MS };
        return { result, source: 'miss' };
    } finally {
        if (_deepHealthInFlight === pending) _deepHealthInFlight = null;
    }
}

async function sendDeepHealth(req: Request, res: Response): Promise<void> {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!enforceRateLimit(req, res, 'deep-health', 30, 60_000)) return;
    if (!deepHealthAuthorized(req)) {
        res.status(401).json({ ok: false, error: 'Deep health token required.', ..._BUILD_INFO });
        return;
    }
    const { result, source } = await getDbHealthProbe();
    res.setHeader('X-Health-Probe', source);
    res.status(result.ok ? 200 : 503).json({
        ...result,
        requestMetrics: readRequestMetrics(),
        ..._BUILD_INFO,
    });
}

app.get(['/health', '/api/health'], async (req, res) => {
    // Default: cheap process-liveness (what Railway's configured health check
    // hits — must stay fast so a slow DB can't flap the deploy). ?deep=1 runs
    // the full DB/KV readiness probe (same as /health/db).
    if (req.query.deep === '1') {
        await sendDeepHealth(req, res);
        return;
    }
    res.json({ ok: true, ..._BUILD_INFO });
});

// Deep DB/KV readiness probe. The plain /health above only proves the process
// is up — Railway can report "healthy" while the storage layer is unreachable,
// which is exactly the failure that makes /api/missions/daily and
// /api/clans/list return 500. This endpoint exercises the real kv operations
// those endpoints depend on against throwaway probe keys (base store: get/set/
// set-nx/hset/hdel/del, plus the disk-routed `save:` overlay), so an operator
// can tell a DB outage apart from a code bug. Reachable at /health/db or
// /health?deep=1. The expensive probe is single-flight and briefly cached so a
// public request burst cannot amplify into repeated KV/overlay writes. Returns
// 503 (not 200) when any check fails.
async function runDbHealthProbe(): Promise<{
    ok: boolean;
    checks: Record<string, boolean>;
    latencyMs: number;
    saveStore?: string;
    backup?: { completedAt?: number; ageMs?: number; fresh: boolean };
    error?: string;
}> {
    const checks: Record<string, boolean> = {};
    const t0 = Date.now();
    // Which backend `save:*` resolves to: 'base-store' in production, since the
    // cPanel overlay was retired (2026-07-17) and its code removed (2026-10-02);
    // 'memory-qa' only under the isolated QA harness. Surfaced so release health
    // can gate on EXPECTED_SAVE_STORE and an operator can spot a drifted env.
    let saveStore: string | undefined;
    try {
        const { kv, saveStoreKind, storageLockFencingReady } = await import('./api/_storage.js');
        saveStore = saveStoreKind;
        checks.lockFencing = (await storageLockFencingReady()).ok;
        const tag = `${process.pid}-${Date.now()}`;
        const token = randomUUID();

        // Base store: write → read-back → delete.
        const baseKey = `health:probe:${tag}`;
        await kv.set(baseKey, token, { ex: 60 });
        checks.set = true;
        checks.get = (await kv.get<string>(baseKey)) === token;
        checks.del = (await kv.del(baseKey)) >= 1;

        // kv_set_nx RPC.
        const nxKey = `health:probe:nx:${tag}`;
        checks.setNx = (await kv.set(nxKey, token, { nx: true, ex: 60 })) === 'OK';
        await kv.del(nxKey).catch(() => undefined);

        // kv_hset / kv_hdel RPCs.
        const hashKey = `health:probe:hash:${tag}`;
        await kv.hset(hashKey, { f: token });
        const hash = await kv.hgetall<Record<string, unknown>>(hashKey);
        checks.hset = !!hash && hash.f === token;
        await kv.hdel(hashKey, 'f');
        checks.hdel = true;
        await kv.del(hashKey).catch(() => undefined);

        // A `save:`-prefixed key — the exact path /api/save/* and missions read.
        // It lives in the base store like everything else; the check names keep
        // their historical disk* spelling because monitors read them. The 60s
        // TTL means a failed del can't leave a permanent probe row sitting next
        // to real saves.
        const diskKey = `save:health-probe-${tag}`;
        await kv.set(diskKey, { probe: token }, { ex: 60 });
        checks.diskWrite = true;
        const disk = await kv.get<{ probe?: string }>(diskKey);
        checks.diskRead = !!disk && disk.probe === token;
        await kv.del(diskKey).catch(() => undefined);

        const { isSnapshotMarkerFresh, readSnapshotSuccessMarker } = await import('./api/cron/snapshot-saves.js');
        const marker = await readSnapshotSuccessMarker();
        const fresh = isSnapshotMarkerFresh(marker);
        const backup = {
            completedAt: marker?.completedAt,
            ageMs: marker?.completedAt ? Math.max(0, Date.now() - marker.completedAt) : undefined,
            fresh,
        };
        if (process.env.REQUIRE_FRESH_BACKUP === '1') checks.backupFresh = fresh;

        const ok = Object.values(checks).every(Boolean);
        return { ok, checks, latencyMs: Date.now() - t0, saveStore, backup };
    } catch (err) {
        return { ok: false, checks, latencyMs: Date.now() - t0, saveStore, error: (err as Error).message };
    }
}

app.get(['/health/db', '/api/health/db'], async (req, res) => {
    await sendDeepHealth(req, res);
});

// Runtime capacity metrics: event-loop utilization and delay, process CPU,
// memory, DB pool occupancy and socket count (api/_runtime-metrics.ts). Same
// token as the deep probe, but it never touches storage, so a load-test sampler
// can poll it every few seconds without adding DB load. Each read covers the
// interval since the previous read.
const _runtimeSampler = runtimeMetricsSampler();
app.get(['/health/runtime', '/api/health/runtime'], (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!enforceRateLimit(req, res, 'runtime-health', 60, 60_000)) return;
    if (!deepHealthAuthorized(req)) {
        res.status(401).json({ ok: false, error: 'Deep health token required.' });
        return;
    }
    res.json({
        ok: true,
        runtime: _runtimeSampler.snapshot({
            pool: storagePoolStats,
            sockets: () => getIo()?.engine.clientsCount ?? 0,
            onlinePlayers: () => onlineStore.size(),
        }),
        requestMetrics: readRequestMetrics(),
        // Live game-load counters: saves, world fan-out, locks, roster, fenced storage (api/_game-metrics.ts).
        gameMetrics: readGameMetrics(),
        // Save-split phase 0: sampled save field sizes and writer touches (api/save/_save-field-metrics.ts).
        saveFields: readSaveFieldMetrics(),
        ..._BUILD_INFO,
    });
});

// Normalize a possibly-array header to a single string (Express can hand
// back string[] for repeated headers).
function headerValue(h: string | string[] | undefined): string {
    if (Array.isArray(h)) return h[0] ?? '';
    return h ?? '';
}

// Internal restart endpoint. The process drains and exits non-zero, and
// Railway's ON_FAILURE restart policy starts a fresh container (on the retired
// cPanel host, Passenger respawned the worker on any exit).
//
// Auth hardening (see "Route parity + deployment safety" handoff):
//   • Only a DEDICATED `RESTART_TOKEN` opens it. The old fallback to
//     KV_PROXY_TOKEN (a secret that also guarded the retired cPanel KV proxy)
//     was removed 2026-11-18: one leaked internal token no longer restarts the
//     game. Unset or a placeholder value disables the route (401); Railway's own
//     Restart still works, so nothing depends on it being configured.
//   • Constant-time compare via safeEqual (no early-exit timing leak).
//   • Array-header safe (headerValue) — repeated headers no longer bypass the
//     `!==` check by arriving as an array.
//   • Small in-memory throttle + audit logging blunt brute-force guessing.
//     The throttle counts FAILED attempts per client IP (clientIp(), the same
//     Cloudflare/Railway-aware resolver as the rate limiter), so a guesser
//     cannot lock the operator out by burning a single global budget, and a
//     successful call is never counted. A spoofed X-Forwarded-For first entry
//     no longer picks the logged/throttled address either.
//
// The token is still sent in the existing `x-kv-token` header (also accepts
// `x-restart-token`) so no CORS change is needed — restart is an operational
// server-to-server call, never a browser request.
const OPERATOR_RESTART_EXIT_CODE = 75;
const RESTART_MAX_ATTEMPTS = 5;
const RESTART_WINDOW_MS = 60_000;
// Bound on distinct IPs tracked, so a spray of spoofed/rotating sources cannot
// grow this map without limit. Past the bound, the oldest entry is evicted.
const RESTART_MAX_TRACKED_IPS = 1_000;
const restartFailures = new Map<string, number[]>();   // ip -> epoch-ms of recent FAILED attempts
let warnedRestartDisabled = false;

function recentRestartFailures(ipKey: string, now: number): number[] {
    const recent = (restartFailures.get(ipKey) ?? []).filter((t) => now - t < RESTART_WINDOW_MS);
    if (recent.length) restartFailures.set(ipKey, recent);
    else restartFailures.delete(ipKey);
    return recent;
}

function recordRestartFailure(ipKey: string, now: number): void {
    const recent = recentRestartFailures(ipKey, now);
    restartFailures.delete(ipKey);   // re-insert so Map order tracks recency
    restartFailures.set(ipKey, [...recent, now]);
    while (restartFailures.size > RESTART_MAX_TRACKED_IPS) {
        const oldest = restartFailures.keys().next().value;
        if (oldest === undefined) break;
        restartFailures.delete(oldest);
    }
}

app.post(['/restart', '/api/restart'], (req, res) => {
    const now = Date.now();
    const ipKey = clientIp(req) || 'unknown';
    const ip = safeLogValue(ipKey, 96);

    const failures = recentRestartFailures(ipKey, now);
    if (failures.length >= RESTART_MAX_ATTEMPTS) {
        console.warn(`[restart] RATE-LIMITED — ${failures.length} failed attempts in ${RESTART_WINDOW_MS}ms from ${ip}`); // lgtm[js/log-injection]
        res.status(429).json({ error: 'too many restart attempts' });
        return;
    }

    const dedicated = process.env.RESTART_TOKEN;
    const expected = dedicated && !isPlaceholderSecret(dedicated) ? dedicated : undefined;
    if (!expected && !warnedRestartDisabled) {
        warnedRestartDisabled = true;
        console.warn('[restart] RESTART_TOKEN is unset or a placeholder: /restart is disabled. Use Railway\'s Restart instead.');
    }

    const provided = headerValue(req.headers['x-restart-token']) || headerValue(req.headers['x-kv-token']);
    if (!expected || !provided || !safeEqual(provided, expected)) {
        recordRestartFailure(ipKey, now);
        console.warn(`[restart] DENIED from ${ip} at ${new Date(now).toISOString()}`); // lgtm[js/log-injection]
        res.status(401).json({ error: 'invalid restart token' });
        return;
    }

    console.log(`[restart] AUTHORIZED from ${ip} at ${new Date(now).toISOString()} (prevCommit ${_BUILD_INFO.commit})`); // lgtm[js/log-injection]
    res.json({ ok: true, restarting: true, prevCommit: _BUILD_INFO.commit });
    // Let THIS response flush, then drain any OTHER in-flight requests before
    // exiting. The old hard process.exit(0) severed concurrent requests — on
    // cPanel a save-read proxied here mid-restart came back as a Passenger 502.
    // Exit NON-zero: Railway's restartPolicyType is ON_FAILURE (railway.json),
    // which restarts a container only after a non-zero exit, so a clean 0 left
    // the game down until someone redeployed by hand. 75 is EX_TEMPFAIL.
    // Each such exit spends one of the deployment's 10 on-failure restarts
    // (restartPolicyMaxRetries), so for a routine restart prefer Railway's own
    // Restart/Redeploy; keep this endpoint for scripted recovery.
    setTimeout(() => gracefulShutdown(OPERATOR_RESTART_EXIT_CODE, 'operator restart'), 250);
});

// Register the explicit list through the same dual-path adapter.
registerApiRoutes(route);

// NOTE: Route parity is guarded by `server-routes.test.ts`, which fails
// `npm test` if the client calls an /api path that isn't registered here, or if
// an api/** handler file is never wired in. There is no folder-convention
// auto-routing (Vercel is retired) — add the route AND its import in server-api-routes.ts when you
// add a client-facing endpoint; do not rely on this comment alone.

// ─── Static files (React SPA) ─────────────────────────────────────────────────
// STATIC_DIR env var overrides the default so the same compiled server.js works
// both in the repo (shinobij.client/dist) and in a manual cPanel upload (public/).
// SEO / canonical-domain files. These must be registered before express.static
// and the SPA fallback so crawlers do not receive index.html for robots/sitemap.
app.get('/robots.txt', (_req, res) => {
    res.type('text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(robotsTxt());
});

app.get('/sitemap.xml', (_req, res) => {
    res.type('application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(sitemapXml());
});

// Responsible-disclosure contact (RFC 9116). Served at the well-known path plus
// a root alias. Expires is stamped ~1 year out on each request so the file never
// goes stale. Registered before express.static / SPA fallback so it isn't
// shadowed by index.html.
app.get(['/.well-known/security.txt', '/security.txt'], (_req, res) => {
    res.type('text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    res.send(
        `Contact: mailto:support@shinobijourney.com\n` +
        `Expires: ${expires}\n` +
        `Preferred-Languages: en\n` +
        `Canonical: https://shinobijourney.com/.well-known/security.txt\n` +
        `Policy: https://shinobijourney.com/notices\n`,
    );
});

// Digital Asset Links — proves this domain authorises the Android app, which is
// what lets the Play Store TWA run WITHOUT a browser URL bar. Registered here,
// before express.static and the SPA fallback, for the same reason security.txt
// is: the catch-all would otherwise answer with index.html, and a 200 of HTML
// is the classic silent TWA failure — verification fails, the app still runs,
// and it just shows the address bar forever.
//
// Env-driven because the fingerprint only exists AFTER the first Play upload:
//   ANDROID_APP_PACKAGE             e.g. com.shinobijourney.app
//   ANDROID_APP_SHA256_FINGERPRINTS comma-separated uppercase hex, colon-grouped
//
// Supply MORE THAN ONE fingerprint when they differ — during closed testing the
// Play App Signing cert and your local upload/debug cert are different keys, and
// listing only one leaves the other build unverified.
function androidAssetLinks(): unknown[] {
    const pkg = String(process.env.ANDROID_APP_PACKAGE ?? '').trim();
    const fingerprints = String(process.env.ANDROID_APP_SHA256_FINGERPRINTS ?? '')
        .split(',')
        .map((fp) => fp.trim().toUpperCase())
        .filter(Boolean);
    if (!pkg || fingerprints.length === 0) return [];
    return [{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
            namespace: 'android_app',
            package_name: pkg,
            sha256_cert_fingerprints: fingerprints,
        },
    }];
}
app.get('/.well-known/assetlinks.json', (_req, res) => {
    const statements = androidAssetLinks();
    if (statements.length === 0) {
        // 404 rather than an empty `[]`: an empty statement list is a VALID
        // document meaning "this domain authorises no app", which reads as a
        // deliberate deny. A 404 says "not set up yet", which is the truth.
        res.status(404).json({ error: 'assetlinks-not-configured' });
        return;
    }
    res.type('application/json');
    // 5 minutes, not an hour.
    //
    // Android does not read this file directly — it asks Google's Digital Asset
    // Links service, which caches OUR response for exactly as long as this
    // header says. At max-age=3600 a fingerprint correction took an hour to take
    // effect, and there is no way to purge that cache: no dashboard button, no
    // API. During setup that reads as "the fix did not work", because
    // reinstalling the app changes nothing while the upstream answer is stale.
    //
    // The file is a few hundred bytes and is fetched by Google's crawler rather
    // than by players, so the shorter TTL costs a handful of requests an hour and
    // buys back an hour of false debugging every time a key changes.
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(JSON.stringify(statements));
});

const staticDir = process.env.STATIC_DIR ?? join(__dirname, '..', 'shinobij.client', 'dist');
// Read once: the deployed dist does not change for the life of the process.
const isHashedAsset = createHashedAssetTest(staticDir);

// Cache-Control for static assets. Cloudflare (the edge cache in front of
// Railway) only caches what the origin marks cacheable, so without these
// headers edge caching is a near no-op. Two rules:
//   • Content-hashed bundle files (e.g. index-a1b2c3d4.js) are immutable — a
//     content change yields a new filename — so cache them for a year. This is
//     what lets the heavy JS/CSS/img bytes serve from the edge instead of the
//     Railway origin (the only metered-egress tier).
//   • index.html must NEVER be cached: it's the chunk map. A stale index.html
//     pins old hashed <script> URLs that 404 after a deploy — the exact cause
//     of the post-deploy white screen (also guarded now by the ErrorBoundary).
// Content-hashed bundle output. Everything Vite emits under the build's assets/
// dir is content-hashed (e.g. index-D5HRMFzs.js, react-vendor-B5ZEWdOX.js,
// 001-5JXH1tsk.png) — a content change yields a new filename — so it's safe to
// cache for a year, immutable. This is what lets the heavy JS/CSS/img bytes (the
// ~2 MB main bundle, the ~521 KB CSS, every lazy chunk) serve from the edge cache
// instead of the Railway origin (the only metered-egress tier).
//   We match BOTH the assets/ dir AND Vite's hash signature (an exactly-8-char
//   base64 token after the final hyphen). The old `\.[0-9a-f]{8,}\.` pattern
//   assumed a dot-separated lowercase-hex hash and so NEVER matched Vite's real
//   `name-HASH.ext` base64 output — these bundles were silently served max-age=0
//   (revalidated against origin on every load). The dir+hash pair also correctly
//   EXCLUDES verbatim public files that happen to live under assets/ (e.g.
//   public/assets/dungeon/atlas-floor.png), which are fixed-name and must stay on
//   the revalidating media rule below.
//   A name that only LOOKS hashed (`kunai-steel-v3.webp`: a Vite hash may contain
//   `-`) must also be a file Vite emitted; see api/_static-hashed-assets.ts.
// Fixed-name media copied verbatim from the client's public/ dir (pet-poses,
// badges, music, sfx, sector-map, arena floors, favicon, dungeon tiles, …). These
// keep their original, reusable names, so they must NOT be immutable: an in-place
// art overwrite would otherwise pin the stale version forever (the same trap that
// keeps index.html uncached). Without an explicit header they fall back to
// express.static's default max-age=0, which makes Cloudflare revalidate against
// the Railway origin on essentially every battle / profile open — the single
// biggest in-session re-fetch cost (pet poses alone are ~31 MB). Give them a
// 1-week cache + a day of stale-while-revalidate: served from the edge, but
// self-healing within a week if art changes. The bulk asset (pet poses) is
// additionally ?v=POSE_ASSET_V cache-busted client-side, so a pose re-clean
// changes the URL and never waits on this TTL. JS/CSS/JSON are excluded here so no
// chunk map or data manifest can go stale.
// 3D model payloads (glb/gltf + their sidecar buffers and compressed textures)
// were missing here, so every pet/arena model served max-age=0 and Cloudflare
// revalidated against the Railway origin on each load — by far the largest
// re-fetched payload in the build (~621 MB of GLBs). They are fixed-name like
// the rest of this group, and the roster URLs additionally carry a ?v= revision
// (ROSTER_MODEL_ASSET_REVISION), so a week of edge cache is safe and a model
// swap that bumps the revision is picked up immediately.
const _STATIC_MEDIA_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|ico|mp3|ogg|wav|woff2?|ttf|otf|glb|gltf|bin|ktx2|basis|hdr)$/i;
const _STATIC_ASSET_URL_RE = /^\/(?:assets|badges|music|sfx|sector-map|scenes)\/.+\.[a-z0-9]+$/i;
// Any request for a file with a real asset extension, wherever it lives
// (/pet-models/roster/*.glb, /combat-vfx/*.webp, /hush/*, …). Client routes never
// carry a file extension, so matching on extension alone cannot shadow one.
const _ASSET_EXT_URL_RE = /\.(?:js|mjs|css|map|json|png|jpe?g|webp|gif|svg|avif|ico|mp3|ogg|wav|woff2?|ttf|otf|glb|gltf|bin|ktx2|basis|hdr)$/i;

app.use((req, res, next) => {
    if (shouldRedirectToCanonical(req.headers.host, req.path)) {
        res.redirect(301, canonicalRedirectLocation(req.originalUrl));
        return;
    }
    if (isLegacyDuplicateHost(req.headers.host)) {
        res.setHeader('X-Robots-Tag', 'noindex');
    }
    next();
});

// Prerendered legal pages (privacy, terms, …). These are client-side routes, so
// the SPA fallback below answers them with a shell containing no policy text —
// which is what anything that does not execute JavaScript would receive at the
// privacy policy URL published on the OAuth consent screen. build-client.mjs
// writes a static copy of each page into dist/prerendered/ at build time.
//
// The directory listing IS the allowlist: a slug is served here only because a
// file for it exists, so this cannot be coaxed into reading arbitrary paths, and
// a build that skipped the prerender step falls through to the SPA fallback and
// behaves exactly as it did before. Read once at boot — dist only changes on
// deploy, and a deploy always restarts the process.
const _prerenderedPages = new Map<string, Buffer>();
try {
    const dir = join(staticDir, 'prerendered');
    for (const file of readdirSync(dir)) {
        if (file.endsWith('.html')) _prerenderedPages.set(file.slice(0, -'.html'.length), readFileSync(join(dir, file)));
    }
} catch {
    // No prerendered output in this build; the SPA fallback still serves these paths.
}

app.get('/:slug', (req, res, next) => {
    const page = _prerenderedPages.get(req.params.slug);
    if (!page) { next(); return; }
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(page);
});

// Refreshed base weapon and armor pictures were renamed and the old files deleted.
// An old name still requested from somewhere (an admin override, a custom item, a tab
// opened before the deploy) lands on the new picture, not a broken image.
app.get(/^\/items\/([^/]+)$/, (req, res, next) => {
    const renamed = Object.hasOwn(LEGACY_ITEM_ART, req.params[0]) ? LEGACY_ITEM_ART[req.params[0]] : undefined;
    if (!renamed) { next(); return; }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.redirect(302, `/items/${renamed}`);
});

// A fight sealed before the hound was repainted still carries its first portrait URL.
app.get('/portraits/cinematic/coast/brinejaw-v1.webp', (_req, res) => {
    res.redirect(302, '/portraits/cinematic/coast/brinejaw-v2.webp');
});

// Open settlement tabs can still request the former local starter poses.
for (const kind of ['starter-one', 'starter-two']) {
    app.get('/coast-map/residents/' + kind + '.webp', (_req, res) => {
        res.redirect(302, worldStandingFigureUrl(kind));
    });
}

// Old open tabs and saved image overrides keep working after the duplicate
// Chronicle files are removed. Only known catalog identities can redirect.
app.get(/^\/chronicle\/(?:cards|figures)\//, chronicleLegacyArtRedirect);

app.use(petModelDelivery(staticDir));
app.use(journeyMapWebp(staticDir));
app.use(express.static(staticDir, {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
        } else if (/[\\/]boot-watchdog\.js$/.test(filePath)) {
            // A blocking <head> script, fixed-name and loosely coupled to index.html
            // (audit L7). It used express.static's max-age=0, so every page load waited
            // on a revalidation round trip before anything painted. Five minutes fresh,
            // then a day stale-while-revalidate: after a deploy a page may run the
            // previous watchdog once, which only matters for its hero preload URL.
            res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
        } else if (isHashedAsset(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (_STATIC_MEDIA_RE.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
        }
    },
}));

// If a browser has an old Vite chunk URL after a deploy, do not let the SPA
// fallback serve index.html at that .js/.css URL. Module scripts require a JS
// MIME type; caching HTML under a chunk URL strands players until the bad cache
// entry expires. Real client routes still fall through to the SPA fallback.
app.get(_STATIC_ASSET_URL_RE, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).type('text/plain').send('Static asset not found');
});

// Same guard, widened to ANY asset extension outside those directories — most
// importantly /pet-models/**/*.glb. A missing model previously fell through to
// the SPA fallback and came back as index.html with HTTP 200; the GLTF loader
// then choked on HTML, which surfaces as a hung or crashed 3D scene rather than
// a plain missing asset. A 404 lets the caller fall back cleanly.
app.get(_ASSET_EXT_URL_RE, (req, res, next) => {
    // Never shadow the API's own 404 (which answers JSON) — every real handler
    // is registered above this, so anything left under /api belongs to that path.
    if (/^\/api(?:\/|$)/.test(req.path)) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).type('text/plain').send('Static asset not found');
});

// SPA fallback — any non-API path serves index.html so React Router handles it.
// no-cache so a deploy never serves a stale chunk map (matches express.static above).
app.all(/^\/api(?:\/|$)/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'API route not found.' });
});

// The deployed SPA is immutable for the lifetime of the process. Read it at
// boot so a missing file cannot trigger repeated disk reads on public routes.
const indexHtml = (() => {
    try { return readFileSync(join(staticDir, 'index.html')); }
    catch { return null; }
})();
app.get(/(.*)/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    if (indexHtml) res.type('html').send(indexHtml);
    else res.status(404).type('text/plain').send('Game client build unavailable');
});

// ─── Error handler ────────────────────────────────────────────────────────────

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const reqId = (req as Request & { id?: string }).id ?? '-';
    if (isMalformedJsonBodyError(err, req.body)) {
        if (!res.headersSent) {
            res.status(400).json({ error: MALFORMED_JSON_BODY_ERROR, requestId: reqId });
        }
        return;
    }
    if (isOversizedBodyError(err)) {
        if (!res.headersSent) {
            res.status(413).json({ error: 'Request body too large.', requestId: reqId });
        }
        return;
    }

    // Keep request-controlled values out of the format-string position. Some
    // loggers interpret percent directives in their first argument.
    console.error(
        '[server error]',
        '[req]',
        safeLogValue(reqId, 128),
        safeLogValue(req.method, 16),
        safeLogValue(req.path, 512),
        safeLogValue(err instanceof Error ? (err.stack ?? err.message) : err, 2_000), // lgtm[js/log-injection]
    );
    // Every route() handler error funnels here via next(err), so this is the one
    // place that sees them all. Report before responding; never let a reporting
    // failure mask the 500. No-op when Sentry is disabled (SENTRY_DSN unset).
    if (Sentry) {
        captureExpressException(Sentry, req, err);
    }
    if (!res.headersSent) {
        // Echo the correlation id so a player can quote it in a bug report and an
        // admin can grep the exact server log line.
        res.status(500).json(publicErrorPayload(err, reqId));
    }
});

// ─── Start ────────────────────────────────────────────────────────────────────

const PORT = Number(process.env.PORT ?? 3000);

// Phusion Passenger sets the PORT env var automatically.
// When running locally, defaults to 3000.
export const server = createServer(app);
_httpServer = server; // expose to gracefulShutdown (drain-before-exit on restart/crash)
// Phase 2/Step 3: attach the Socket.IO realtime layer to the SAME HTTP server
// (registers the sweep→presence:gone listener). No-op when DISABLE_REALTIME=1;
// the client then falls back to the HTTP heartbeat. Done before startGameLoop
// so the sweep listener is registered before the first tick.
attachSocketServer(server);
server.listen(PORT, () => {
    console.log(`ShinobiX API listening on port ${PORT}`);
    // SESSION_SECRET is optional by design — without it, token issuing/verifying is
    // disabled and auth transparently falls back to verifying the password on every
    // request (see api/_auth.ts). That fallback works, but it is MUCH more expensive
    // (a scrypt hash per authenticated request instead of an HMAC compare) and it
    // silently un-does the token-first model. It is never the intended production
    // state, and a missing value is invisible until the site is slow under load, so
    // say so loudly at boot rather than leaving it to be discovered in an incident.
    if (!String(process.env.SESSION_SECRET ?? '').trim()) {
        console.error(
            '[startup] SESSION_SECRET is NOT set. Session tokens are disabled and every '
            + 'authenticated request will re-verify the password with scrypt. Set it in the '
            + 'Railway environment and redeploy.',
        );
    }
    // A secret that is set but weak (short, still the .env.example placeholder,
    // or shared between roles) is just as invisible. Names only, never values.
    for (const warning of weakSecretWarnings()) console.error(`[startup] ${warning}`);
    // Nothing storage-related is awaited before the port binds: /health must not
    // flap on a database blip, so Railway keeps the deploy. The cost is that a
    // wrong DATABASE_URL / PG_SSL boots "healthy" while every gameplay request
    // fails, and the first explicit signal used to be the 03:00 snapshot finding
    // zero saves. One read here says so in the deploy log instead.
    // A transient refusal is not that: during Railway's container swap the old
    // container still holds its pooler sessions, and EMAXCONNSESSION used to be
    // reported here as a configuration fault that "needs a redeploy". Re-check
    // those (the same classifier the startup jobs retry on) before alarming.
    const probeStorage = (attempt: number): void => void kv.get('startup:storage-probe').then(
        () => console.log(`[startup] storage reachable${attempt > 1 ? ` (attempt ${attempt})` : ''}`),
        (err: unknown) => {
            if (attempt < 4 && startupFailureKind(err) === 'transient') {
                console.warn(`[startup] storage busy at boot (attempt ${attempt}), re-checking in 30s:`, safeLogValue(err));
                setTimeout(() => probeStorage(attempt + 1), 30_000).unref();
                return;
            }
            console.error(
                '[startup] STORAGE UNREACHABLE: every save, login and reward request will fail until '
                + 'DATABASE_URL / PG_SSL are fixed and the service is redeployed:', safeLogValue(err),
            );
        },
    );
    probeStorage(1);
    // Tebex: a storefront with a public token but no webhook secret shows prices
    // and takes money, then refuses every delivery webhook (api/tebex/webhook.ts
    // fails closed on an empty secret). That is a paid purchase nobody receives.
    if (String(process.env.TEBEX_PUBLIC_TOKEN ?? '').trim() && !String(process.env.TEBEX_WEBHOOK_SECRET ?? '').trim()) {
        console.error(
            '[startup] Tebex is CONFIGURED BUT CANNOT DELIVER PURCHASES: TEBEX_PUBLIC_TOKEN is set and '
            + 'TEBEX_WEBHOOK_SECRET is not, so every payment webhook is refused.',
        );
    }
    // Google sign-in fails in ways the operator never sees: a redirect URI that
    // does not match the Cloud Console entry exactly produces a
    // `redirect_uri_mismatch` on GOOGLE's page, in front of the player. Say so
    // at boot instead. Silence here means either "fully configured" or
    // "deliberately not configured", both fine.
    if (String(process.env.GOOGLE_CLIENT_ID ?? '').trim()) {
        const redirectProblem = googleRedirectUriProblem();
        if (redirectProblem) {
            console.error(`[startup] Google sign-in is CONFIGURED BUT DISABLED: ${redirectProblem}`);
        } else if (!String(process.env.SESSION_SECRET ?? '').trim()) {
            console.error(
                '[startup] Google sign-in is CONFIGURED BUT DISABLED: it needs SESSION_SECRET. A Google '
                + 'account has no password to fall back on, so one created without session tokens could '
                + 'never be signed into again.',
            );
        } else if (process.env.DISABLE_GOOGLE_AUTH === '1') {
            console.warn('[startup] Google sign-in is configured but switched off via DISABLE_GOOGLE_AUTH=1.');
        }
    }
    // Rehydrate the online roster the previous process handed over, so a deploy does
    // not present an empty world for a beat. Rows past the offline window are dropped
    // on restore, and a live heartbeat always wins, so this can only ever add players
    // who were genuinely online seconds ago.
    if (presenceStateJobsDisabled()) {
        console.log('[presence] presence snapshots and game loop disabled via DISABLE_PRESENCE_STATE_JOBS=1');
    } else {
        void restorePresenceSnapshot()
            .then((restored) => { if (restored > 0) console.log(`[presence] restored ${restored} online player(s) across restart`); })
            .catch(() => undefined);
        startPresenceSnapshots();
        // Phase 2: start the 1s in-memory presence/game tick (single instance).
        startGameLoop();
    }
    // The always-on server runs the daily save-snapshot backup itself.
    // No-op if DISABLE_SNAPSHOT_CRON=1.
    startSnapshotCron();
    // Cinderhold (Push 2): its shinobi stand in the world and the server plays
    // their seat in any duel a player starts. Live gameplay, not a scheduled
    // job, so only DISABLE_NPC_VILLAGE=1 turns it off.
    startNpcPresence();
    startNpcDuelDriver();
    startNpcCardDuelDriver();
    // Push 4b: Cinderhold's side of a five-day village war (its stronghold
    // defenders, shrine holders, strikes, field orders and peace answers).
    startNpcVillageCampaign();
    // Cinderhold's three clans in a clan war (queue answers, shrine holders,
    // pet and card seats); api/_npc-clan-war-campaign.ts.
    startNpcClanWarCampaign();
    // A Cinderhold shinobi a player beat may come looking for them (limited:
    // once per player a day, within 10 levels, never in their home block);
    // api/_npc-hunt.ts.
    startNpcHunts();
    _stopTournamentClock = startTournamentClock();
    // War-map territory self-seed. Every deploy (and the coming account wipe)
    // must not depend on an operator remembering an admin seed call: the seeder
    // only fills sectors with NO owner (a conquered sector is never touched,
    // and a second run seeds 0), so booting is a safe time to run it. Fire-and-
    // forget — a storage blip here must not affect startup, and the admin
    // `seed` action remains as the manual re-run path.
    if (villageWarMapEnabled()) {
        void startTerritoryInitialization();
    }
    // Grandfather every existing clan's hall tier once (docs/clan-objectives-plan.md, D1).
    void startClanHallTierInitialization();
});

export default app;
