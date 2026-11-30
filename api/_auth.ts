/**
 * Shared authentication helpers.
 *
 * Two trust levels:
 *   - player:  x-player-token, or x-player-name + x-player-password, must verify
 *   - admin:   a signed x-admin-token, or x-admin-password matching
 *              ADMIN_PASSWORD (full) or ADMIN_CONTENT_PASSWORD (content), under
 *              a per-IP failed-guess budget
 *
 * Most game-mutating endpoints accept either a player or the FULL admin; the
 * content role is admitted only where a handler opts in (authedPlayerOrAdmin). Personal-economy endpoints may
 * intentionally require the player's own credential instead of an admin shortcut.
 */

import { timingSafeEqual, createHmac } from 'crypto';
import { verifyPlayerPassword } from './player-auth.js';
import { safeName } from './_utils.js';
import { getActiveBan } from './admin/moderation.js';
import { kv } from './_storage.js';
import { allow, hasBudget } from './_ratelimit.js';
import { clientIp } from './_client-ip.js';
import { recordAdminAuthAudit, type AdminCredentialVia } from './_admin-audit.js';
import { disconnectPlayerSockets } from './_realtime/notify.js';
import { isNpcAccount } from '../shared/npc-village-roster.js';

type ReqLike = { headers: Record<string, string | string[] | undefined>; ip?: string; socket?: { remoteAddress?: string } };

/**
 * Failed password verifications allowed per IP per window on the generic auth path.
 *
 * Sized so honest traffic never notices while an attacker is stopped after a handful
 * of scrypt runs. In-memory and per-instance, which is exact here: Railway runs a
 * single replica, and the point is protecting THIS process's event loop.
 */
const PASSWORD_FAIL_LIMIT = 12;
const PASSWORD_FAIL_WINDOW_MS = 5 * 60_000;

/**
 * ALL password verifications (success or failure) allowed per IP per window, but
 * only while session tokens are enabled.
 *
 * Charging failures alone left a hole: an attacker with one real account could
 * send its CORRECT password in `x-player-password` at ~40 req/s and stall the
 * single event loop on scryptSync (reproduced locally 2026-10-01: /health p99
 * 17 ms -> 3.7 s). With SESSION_SECRET set, honest clients authenticate by token
 * and reach this path only for rare explicit actions (account deletion), so a
 * per-IP cap on every attempt never touches them. The attempt is charged BEFORE
 * verifying, so a concurrent burst cannot slip past the peek while it awaits
 * storage. When SESSION_SECRET is unset this path carries all traffic, so the cap
 * does not apply there (see the failed-only budget below).
 */
export const PASSWORD_ATTEMPT_LIMIT = 20;
const PASSWORD_ATTEMPT_WINDOW_MS = 60_000;

function headerString(req: ReqLike, key: string): string {
    const v = req.headers[key.toLowerCase()];
    if (Array.isArray(v)) return v[0] ?? '';
    return v ?? '';
}

/**
 * Constant-time comparison of two strings. Both sides are zero-padded to the
 * longer length and always compared in full, so there is no early return on a
 * length mismatch: the time taken follows the longer input (which a caller
 * controls), not the secret's length. The lengths are checked after the compare.
 * No hashing: a fast hash over a password is exactly what CodeQL's
 * insufficient-password-hash rule (rightly) rejects.
 */
export function safeEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a, 'utf8'), bb = Buffer.from(b, 'utf8');
    const size = Math.max(ba.length, bb.length, 1);
    const pa = Buffer.alloc(size), pb = Buffer.alloc(size);
    ba.copy(pa); bb.copy(pb);
    const same = timingSafeEqual(pa, pb);
    return same && ba.length === bb.length;
}

// ─── Revocable player session tokens ──────────────────────────────────────────
//
// The per-request scrypt password verify (~100ms of blocking CPU, see
// player-auth.ts) is too expensive for every heartbeat / move / save. A token
// replaces that work with an HMAC check plus one lightweight shared-epoch read.
//
// New token format: v2.<name>.<expEpochMs>.<sessionEpoch>.<sig>
//   sig = HMAC-SHA256(SESSION_SECRET, "<name>.<expEpochMs>.<sessionEpoch>")
// Legacy v1 tokens remain valid only while the account epoch is still zero.
// The epoch is shared revocation state; passwords are never stored in it.
// The existing per-request ban check remains an independent immediate gate.
//
// SESSION_SECRET is a master key: anyone holding it can forge a token for any
// player. It MUST be a high-entropy env var set on Railway (and in a local
// .env for development), and never committed. If unset, token issuing/verifying is disabled
// and the system transparently falls back to the password path (no outage,
// just no speedup until the secret is configured).

const TOKEN_VERSION = 'v2';
const GOOGLE_TOKEN_VERSION = 'v3';
const LEGACY_TOKEN_VERSION = 'v1';
// 24h. Survives any single PvP fight (≤15min sessions) with margin; the client
// silently re-mints from the stored password on the rare expiry-mid-session.
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/** Unknown/unset configuration never activates issuance or password setup. */
export function googleProofRolloutPhase(env: NodeJS.ProcessEnv = process.env): 'prepare' | 'issue' | 'enforce' | 'drain' {
    const phase = env.GOOGLE_SESSION_PROOF_PHASE;
    return phase === 'issue' || phase === 'enforce' || phase === 'drain' ? phase : 'prepare';
}

function sessionSecret(): string | null {
    const s = process.env.SESSION_SECRET;
    return s && s.length > 0 ? s : null;
}

/**
 * Whether session tokens can be issued and verified at all.
 *
 * Password accounts do not care — they fall back to the password path. But a
 * passwordless account (Google sign-in, guest) has *nothing* to fall back to:
 * created while this is false, it would 401 on every authenticated request
 * forever. Those creation paths must refuse up front rather than mint an
 * account nobody can ever enter.
 */
export function playerSessionsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
    const s = env.SESSION_SECRET;
    return !!s && s.length > 0;
}

function b64url(s: string): string {
    return Buffer.from(s, 'utf8').toString('base64url');
}
function unb64url(s: string): string {
    return Buffer.from(s, 'base64url').toString('utf8');
}

function signToken(canonicalName: string, expMs: number, sessionEpoch: number, secret: string): string {
    return createHmac('sha256', secret)
        .update(`${canonicalName}.${expMs}.${sessionEpoch}`)
        .digest('base64url');
}

function signLegacyToken(canonicalName: string, expMs: number, secret: string): string {
    return createHmac('sha256', secret)
        .update(`${canonicalName}.${expMs}`)
        .digest('base64url');
}

/** Shared storage key for an account's revocable session epoch. */
export function playerSessionEpochKey(name: string): string {
    return `auth-session:${safeName(name)}`;
}

function parseSessionEpoch(value: unknown): number {
    if (value === null || value === undefined) return 0;
    const epoch = Number(value);
    if (!Number.isSafeInteger(epoch) || epoch < 0) {
        throw new Error('Invalid player session epoch.');
    }
    return epoch;
}

/*
 * Session-epoch cache (owner-approved 2026-11-29, full-game audit P2).
 *
 * Every token-authenticated request read `auth-session:<name>` from Postgres,
 * uncached: at 200 players that was 200+ reads a second before any handler
 * work. Railway runs ONE process, and the only production writer of the epoch
 * is rotatePlayerSessionEpoch below, which updates this cache the moment it
 * rotates. So a revocation (sign-out of other devices, password change, ban
 * follow-up, account deletion, guest sweep) still takes effect at once here.
 *
 * The accepted risk: during a deploy overlap a SECOND process may serve a
 * revoked token for up to SESSION_EPOCH_CACHE_MS. Storage errors still fail
 * closed (nothing is cached on a failed read).
 *
 * A read that started before a rotation must not write the old epoch back after
 * it, so each rotation bumps a per-name generation that a pending read checks.
 *
 * Off inside the node:test runner (it sets NODE_TEST_CONTEXT in every test
 * process) and under NODE_ENV=test, unless SHINOBIX_SESSION_EPOCH_CACHE=1: many
 * security tests write the epoch row directly and expect the very next request
 * to see it. api/_auth-epoch-cache.test.ts turns it on and pins its behaviour.
 */
export const SESSION_EPOCH_CACHE_MS = 10_000;
const epochCache = new Map<string, { epoch: number; at: number }>();
const epochRotations = new Map<string, number>();
const epochCacheEnabled = () => process.env.SHINOBIX_SESSION_EPOCH_CACHE === '1'
    || (!process.env.NODE_TEST_CONTEXT && process.env.NODE_ENV !== 'test');
const EPOCH_CACHE_MAX = 20_000;

/** Read the current per-account epoch. Missing keys are legacy epoch 0. */
export async function readPlayerSessionEpoch(name: string): Promise<number> {
    if (!epochCacheEnabled()) return parseSessionEpoch(await kv.get<unknown>(playerSessionEpochKey(name)));
    const key = safeName(name), now = Date.now(), hit = epochCache.get(key);
    if (hit && now >= hit.at && now - hit.at < SESSION_EPOCH_CACHE_MS) return hit.epoch;
    const generation = epochRotations.get(key) ?? 0;
    const epoch = parseSessionEpoch(await kv.get<unknown>(playerSessionEpochKey(name)));
    if ((epochRotations.get(key) ?? 0) === generation) {
        if (epochCache.size >= EPOCH_CACHE_MAX) epochCache.clear();
        epochCache.set(key, { epoch, at: now });
    }
    return epoch;
}

/** Tests only. */
export function __resetSessionEpochCacheForTests(): void { epochCache.clear(); epochRotations.clear(); }

/** Atomically revoke existing tokens and return the new epoch. */
export async function rotatePlayerSessionEpoch(name: string): Promise<number> {
    const key = safeName(name);
    // Invalidate before the write too: a request racing the increment must not
    // keep serving the old epoch from the cache.
    epochRotations.set(key, (epochRotations.get(key) ?? 0) + 1);
    epochCache.delete(key);
    const epoch = await kv.incr(playerSessionEpochKey(name));
    const parsed = parseSessionEpoch(epoch);
    epochRotations.set(key, (epochRotations.get(key) ?? 0) + 1);
    if (epochCacheEnabled()) epochCache.set(key, { epoch: parsed, at: Date.now() });
    // Every rotation revokes old tokens; close the live sockets too, or one
    // opened with a revoked token keeps working (see disconnectPlayerSockets).
    // Deferred a tick so the caller's reply, which carries the new token,
    // usually lands before the client's reconnect asks for it.
    setTimeout(() => disconnectPlayerSockets(name), 250).unref?.();
    return parsed;
}

/**
 * Mint a session token for an already-authenticated player. The caller is
 * responsible for having verified the password (player-auth.ts does this once
 * at login/register/change). Returns null when SESSION_SECRET is unset so
 * callers can simply omit the token and let clients keep using the password.
 *
 * `name` is canonicalized (lowercased/trimmed) so the token always encodes the
 * same identity string that authedPlayer would otherwise return.
 */
export function issuePlayerToken(
    name: string,
    ttlMs: number = TOKEN_TTL_MS,
    sessionEpoch = 0,
): string | null {
    const secret = sessionSecret();
    if (!secret) return null;
    const canonical = safeName(name);
    if (!canonical || !Number.isSafeInteger(sessionEpoch) || sessionEpoch < 0) return null;
    const expMs = Date.now() + ttlMs;
    const sig = signToken(canonical, expMs, sessionEpoch, secret);
    return `${TOKEN_VERSION}.${b64url(canonical)}.${expMs}.${sessionEpoch}.${sig}`;
}

/** Only the completed Google claim/signup paths may mint this proof. */
export function issueGooglePlayerToken(name: string, sessionEpoch = 0, authenticatedAt = Date.now()): string | null {
    const phase = googleProofRolloutPhase();
    if (phase === 'prepare' || phase === 'drain') return issuePlayerToken(name, undefined, sessionEpoch);
    const secret = sessionSecret();
    const canonical = safeName(name);
    if (!secret || !canonical || !Number.isSafeInteger(sessionEpoch) || sessionEpoch < 0
        || !Number.isSafeInteger(authenticatedAt) || authenticatedAt <= 0) return null;
    const expMs = Date.now() + TOKEN_TTL_MS;
    const claims = `${GOOGLE_TOKEN_VERSION}.${b64url(canonical)}.${expMs}.${sessionEpoch}.${authenticatedAt}`;
    return `${claims}.${createHmac('sha256', secret).update(claims).digest('base64url')}`;
}

/** A verified timestamp belongs to this credential, never another device. */
export async function googlePlayerTokenAuthenticatedAt(token: string): Promise<number | null> {
    if (token.split('.')[0] !== GOOGLE_TOKEN_VERSION || !await verifyPlayerToken(token)) return null;
    return Number(token.split('.')[4]);
}

/**
 * Verify a session token. Returns the canonical player name on success, or
 * null if the token is missing/malformed/expired/forged/revoked, shared
 * storage is unavailable, or SESSION_SECRET is unset. Uses no scrypt.
 *
 * Does NOT check bans — authedPlayer applies the existing getActiveBan() gate
 * after this returns, so a token alone can never bypass a ban.
 */
export async function verifyPlayerToken(token: string): Promise<string | null> {
    const secret = sessionSecret();
    if (!secret) return null;
    if (!token) return null;
    const parts = token.split('.');
    const version = parts[0];
    if (version !== TOKEN_VERSION && version !== LEGACY_TOKEN_VERSION && version !== GOOGLE_TOKEN_VERSION) return null;
    if (version === GOOGLE_TOKEN_VERSION && parts.length !== 6) return null;
    if (version === TOKEN_VERSION && parts.length !== 5) return null;
    if (version === LEGACY_TOKEN_VERSION && parts.length !== 4) return null;

    const nameB64 = parts[1];
    const expStr = parts[2];
    const sessionEpoch = version !== LEGACY_TOKEN_VERSION ? Number(parts[3]) : 0;
    const sig = parts[parts.length - 1];
    if (version === GOOGLE_TOKEN_VERSION && (!Number.isSafeInteger(Number(parts[4])) || Number(parts[4]) <= 0)) return null;
    let canonical: string;
    try {
        canonical = unb64url(nameB64);
    } catch {
        return null;
    }
    if (!canonical || canonical !== safeName(canonical)) return null;
    const expMs = Number(expStr);
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return null;
    if (!Number.isSafeInteger(sessionEpoch) || sessionEpoch < 0) return null;
    // Recompute the signature and constant-time compare. safeEqual handles
    // length mismatch without leaking via timing.
    const expected = version === GOOGLE_TOKEN_VERSION
        ? createHmac('sha256', secret).update(parts.slice(0, 5).join('.')).digest('base64url')
        : version === TOKEN_VERSION
        ? signToken(canonical, expMs, sessionEpoch, secret)
        : signLegacyToken(canonical, expMs, secret);
    if (!safeEqual(sig, expected)) return null;

    // Fail closed on storage errors. Reading the epoch on every token-authenticated
    // request is what makes credential mutations revoke sessions immediately.
    try {
        const currentEpoch = await readPlayerSessionEpoch(canonical);
        if (currentEpoch !== sessionEpoch) return null;
        // Legacy v1 tokens predate epochs, so also require the auth record to
        // exist. Credential mutations still rotate epoch 0 immediately; this
        // extra check covers legacy rows removed by older administrative code.
        if (version === LEGACY_TOKEN_VERSION && !await kv.get<unknown>(`auth:${canonical}`)) return null;
        return canonical;
    } catch {
        return null;
    }
}

// ─── Sliding token refresh ────────────────────────────────────────────────────
//
// Tokens used to be minted ONLY by player-auth (register / login / password
// change). Because the client is token-first and purges the stored password the
// moment a token exists, a player had no way to re-mint one — so every session
// hit a hard 24h wall and the client had to show a "session timed out, re-enter
// your password" modal. That fired for anyone who came back the next day, which
// is pure friction for an ordinary, still-authenticated player.
//
// Instead we slide the window: when a request arrives with a still-valid token
// that is past the halfway point of its life, we mint a replacement and hand it
// back on a response header. The client swaps it in transparently. An ACTIVE
// player therefore never expires; the 24h TTL now measures *inactivity*, which
// is what it was always meant to mean.
//
// Security is unchanged. The refresh is only issued for a token that fully
// verifies (signature + expiry + current session epoch + SESSION_SECRET), so it
// grants nothing a plain request with that same token could not already do; it
// cannot resurrect an expired, forged, or epoch-revoked token; and the new token
// carries the SAME session epoch, so a password change or admin revocation still
// kills the whole chain instantly.
export const PLAYER_TOKEN_REFRESH_HEADER = 'x-player-token-refresh';

/** Refresh once a token is this far through its life (0.5 → past the halfway point). */
const REFRESH_AFTER_FRACTION = 0.5;

/**
 * Cheap, signature-free structural parse of a token's expiry and epoch. Used to
 * decide whether a refresh is even worth attempting, so the common case (a token
 * with plenty of life left) costs a string split and nothing else — no HMAC and
 * no storage read. NEVER treat the result as authenticated: only
 * verifyPlayerToken establishes trust.
 */
function peekTokenClaims(token: string): { expMs: number; sessionEpoch: number } | null {
    if (!token) return null;
    const parts = token.split('.');
    const version = parts[0];
    if ((version === TOKEN_VERSION && parts.length === 5) || (version === GOOGLE_TOKEN_VERSION && parts.length === 6)) {
        const expMs = Number(parts[2]);
        const sessionEpoch = Number(parts[3]);
        if (!Number.isFinite(expMs) || !Number.isSafeInteger(sessionEpoch) || sessionEpoch < 0) return null;
        return { expMs, sessionEpoch };
    }
    if (version === LEGACY_TOKEN_VERSION && parts.length === 4) {
        const expMs = Number(parts[2]);
        if (!Number.isFinite(expMs)) return null;
        return { expMs, sessionEpoch: 0 };
    }
    return null;
}

/**
 * Given the token on an incoming request, return a freshly minted replacement
 * when the current one is valid but past its refresh threshold — otherwise null
 * (nothing to do). Best-effort by design: every failure path returns null and
 * the request proceeds on the existing token exactly as before.
 *
 * An already-EXPIRED token is never refreshed. That case is a genuine session
 * end and still requires a real login.
 */
export async function maybeRefreshPlayerToken(token: string): Promise<string | null> {
    if (!sessionSecret()) return null;
    const claims = peekTokenClaims(token);
    if (!claims) return null;
    const remainingMs = claims.expMs - Date.now();
    // Dead already, or still comfortably fresh — no refresh in either case.
    if (remainingMs <= 0) return null;
    // Drain exchanges even fresh v3 sessions for old-compatible v2. Still verify
    // expiry, signature and epoch below; this never renews Google proof.
    const drainGoogleProof = googleProofRolloutPhase() === 'drain' && token.split('.')[0] === GOOGLE_TOKEN_VERSION;
    if (!drainGoogleProof && remainingMs > TOKEN_TTL_MS * REFRESH_AFTER_FRACTION) return null;
    // Only now do the real work: full verification (HMAC + epoch read + ban-free
    // identity). This is the sole gate on issuing the replacement.
    const canonical = await verifyPlayerToken(token);
    if (!canonical) return null;
    // A Cinderhold NPC token is an admin possession lease (api/admin/npc-possess.ts)
    // that must end when the lease does. Never slide it into a 24h session.
    if (isNpcAccount(canonical)) return null;
    // verifyPlayerToken already proved the stored epoch equals the token's, so
    // reuse the parsed value rather than paying for a second storage read.
    return issuePlayerToken(canonical, undefined, claims.sessionEpoch);
}

// ─── Admin session tokens (Phase 4 hardening) ─────────────────────────────────
//
// The admin panel used to attach the reusable ADMIN_PASSWORD to EVERY request
// while the operator was signed in (`x-admin-password`), so the plaintext admin
// password rode every admin API call. A short-lived signed session token
// replaces that: the login endpoint mints it once, the client sends
// `x-admin-token`, and isAdmin/isFullAdmin verify it statelessly.
//
// Token: av2.<role>.<expMs>.<epoch>.<sig>
//   role  = 'full' (ADMIN_PASSWORD) | 'content' (ADMIN_CONTENT_PASSWORD)
//   sig   = HMAC-SHA256(ADMIN_SESSION_SECRET, "admin-v2|<role>.<expMs>.<epoch>")
//   epoch = process.env.ADMIN_SESSION_EPOCH (default '0') — bump it (redeploy)
//           to revoke every outstanding admin token at once; rotating
//           ADMIN_SESSION_SECRET also revokes all tokens immediately.
//
// INERT WITHOUT THE SECRET: if ADMIN_SESSION_SECRET is unset, minting and
// verifying both no-op and the password path is unchanged — zero behaviour
// change until an operator configures the secret. Verification is stateless (no
// KV) so isFullAdmin/isAdmin stay synchronous for their many call sites.
export type AdminRole = 'full' | 'content';
// av2: the signed message gained a domain prefix (see signAdminToken). Bumping
// the version means every av1 token is refused outright — the operator signs
// into the admin panel once more after this deploy, and nothing else changes.
const ADMIN_TOKEN_VERSION = 'av2';
// 12h — shorter than the 24h player token because admin is more sensitive.
const ADMIN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Values that ship in `.env.example`. A deployment still holding one of these
 * has no secret at all, so they are treated exactly like an unset variable:
 * the credential fails closed instead of accepting a password anyone can read
 * in the repository.
 */
export function isPlaceholderSecret(value: string | undefined | null): boolean {
    if (!value) return false;
    const v = value.trim().toLowerCase();
    return v.startsWith('change-me') || v === 'changeme' || v === 'password' || v === 'admin';
}

/**
 * Boot-time report of secrets that are set but weak. Logged by server.ts, never
 * fatal: refusing to boot over a short SESSION_SECRET would turn a hardening
 * nudge into an outage. The two cases that ARE dangerous fail closed where the
 * secret is used instead — placeholder admin passwords (adminPasswordRole) and a
 * shared admin/player session secret (adminSessionSecret).
 */
export function weakSecretWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
    const warnings: string[] = [];
    const checks: Array<[string, number]> = [
        ['SESSION_SECRET', 32],
        ['ADMIN_SESSION_SECRET', 32],
        ['ADMIN_PASSWORD', 16],
        ['ADMIN_CONTENT_PASSWORD', 16],
    ];
    for (const [key, minLength] of checks) {
        const value = env[key];
        if (!value) continue;
        if (isPlaceholderSecret(value)) warnings.push(`${key} is still the .env.example placeholder; it is refused until replaced.`);
        else if (value.length < minLength) warnings.push(`${key} is shorter than ${minLength} characters; use a long random value.`);
    }
    if (env.ADMIN_SESSION_SECRET && env.ADMIN_SESSION_SECRET === env.SESSION_SECRET) {
        warnings.push('ADMIN_SESSION_SECRET equals SESSION_SECRET; admin session tokens are disabled until it is changed.');
    }
    if (env.ADMIN_PASSWORD && env.ADMIN_PASSWORD === env.ADMIN_CONTENT_PASSWORD) {
        warnings.push('ADMIN_CONTENT_PASSWORD equals ADMIN_PASSWORD, so the content role is indistinguishable from full admin.');
    }
    return warnings;
}

let warnedSharedAdminSecret = false;
function adminSessionSecret(): string | null {
    const s = process.env.ADMIN_SESSION_SECRET;
    if (!s || s.length === 0 || isPlaceholderSecret(s)) return null;
    // A player token signs "<name>.<exp>.<epoch>", and before av2 an admin token
    // signed "<role>.<exp>.<epoch>" — the same shape. With one shared secret, a
    // player who registered the name `full` held a valid full-admin signature.
    // The domain prefix closes that, and refusing the shared secret outright
    // keeps a future format change from quietly reopening it.
    if (s === process.env.SESSION_SECRET) {
        if (!warnedSharedAdminSecret) {
            warnedSharedAdminSecret = true;
            console.error('[auth] ADMIN_SESSION_SECRET equals SESSION_SECRET — admin session tokens are DISABLED until it is changed.');
        }
        return null;
    }
    return s;
}
function adminSessionEpoch(): string {
    const e = process.env.ADMIN_SESSION_EPOCH;
    return e && e.length > 0 ? e : '0';
}
function signAdminToken(role: AdminRole, expMs: number, epoch: string, secret: string): string {
    return createHmac('sha256', secret).update(`admin-v2|${role}.${expMs}.${epoch}`).digest('base64url');
}

/** Mint a short-lived admin session token. null when ADMIN_SESSION_SECRET is unset. */
export function issueAdminToken(role: AdminRole, ttlMs: number = ADMIN_TOKEN_TTL_MS): string | null {
    const secret = adminSessionSecret();
    if (!secret) return null;
    const expMs = Date.now() + ttlMs;
    const epoch = adminSessionEpoch();
    return `${ADMIN_TOKEN_VERSION}.${role}.${expMs}.${epoch}.${signAdminToken(role, expMs, epoch, secret)}`;
}

/** Verify an admin session token → its role, or null. Stateless; no KV; no scrypt. */
export function verifyAdminToken(token: string): AdminRole | null {
    const secret = adminSessionSecret();
    if (!secret || !token) return null;
    const parts = token.split('.');
    if (parts.length !== 5 || parts[0] !== ADMIN_TOKEN_VERSION) return null;
    const role = parts[1];
    if (role !== 'full' && role !== 'content') return null;
    const expMs = Number(parts[2]);
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return null;
    const epoch = parts[3];
    if (epoch !== adminSessionEpoch()) return null; // revoked by an epoch bump
    if (!safeEqual(parts[4], signAdminToken(role, expMs, epoch, secret))) return null;
    return role;
}

/**
 * When true (ADMIN_STRICT_TOKEN_ONLY=1), the reusable-password path on
 * isAdmin/isFullAdmin is REJECTED — only a signed admin token is accepted. This
 * is the token-only end state; the operator flips it once the client is issuing
 * tokens. Default OFF (password still accepted) so enabling admin sessions can
 * never lock a single-operator deployment out mid-migration.
 */
function strictAdminTokenOnly(): boolean {
    return process.env.ADMIN_STRICT_TOKEN_ONLY === '1';
}

/**
 * Verify the request carries FULL admin authority (Admin 1 only): a signed
 * 'full' admin session token (`x-admin-token`), or — unless strict-token-only is
 * on — the reusable ADMIN_PASSWORD (`x-admin-password`, constant-time compare).
 *
 * Use this for the destructive / sensitive endpoints Admin 2 must NOT reach:
 * player management, moderation, server reset, KV migration. Other admin
 * endpoints use `isAdmin()` which accepts either role.
 */
export function isFullAdmin(req: ReqLike): boolean {
    if (verifyAdminToken(headerString(req, 'x-admin-token')) === 'full') return true;
    return adminPasswordRole(req) === 'full';
}

/**
 * Failed `x-admin-password` guesses allowed per IP per window.
 *
 * The admin password used to be checked on EVERY route — any gameplay endpoint
 * that falls back to admin, and several admin routes with no limiter — so the
 * login route's 20-per-15-minutes budget was bypassed by simply not using the
 * login route: thousands of guesses a second, answered 401 or 200. The budget is
 * charged here, at the one place the header is compared, so no route can forget
 * it. Once spent, even the CORRECT password is refused from that address until
 * the window rolls over, which is what makes guessing pointless. An operator who
 * mistypes a dozen times waits a quarter of an hour; nobody else notices.
 *
 * In-memory and per-instance, like the player password budget above: Railway
 * runs a single replica, and this check must stay synchronous for its many
 * call sites.
 */
export const ADMIN_PASSWORD_FAIL_LIMIT = 10;
const ADMIN_PASSWORD_FAIL_WINDOW_MS = 15 * 60_000;
// One request can reach isAdmin/isFullAdmin several times (adminRole calls both,
// save handlers check each). Charge a wrong header once per request, not per call.
const chargedAdminFailures = new WeakSet<object>();

function adminPasswordRole(req: ReqLike): AdminRole | null {
    if (strictAdminTokenOnly()) return null;
    const provided = headerString(req, 'x-admin-password');
    if (!provided) return null;
    const adminFailKey = `adminpw-fail:${clientIp(req) ?? 'unknown'}`;
    if (!hasBudget(adminFailKey, ADMIN_PASSWORD_FAIL_LIMIT)) return null;
    const full = process.env.ADMIN_PASSWORD;
    const content = process.env.ADMIN_CONTENT_PASSWORD;
    // Compare against both before branching, so the answer's timing does not
    // reveal which password (if either) is configured.
    const fullMatch = !!full && !isPlaceholderSecret(full) && safeEqual(provided, full);
    const contentMatch = !!content && !isPlaceholderSecret(content) && safeEqual(provided, content);
    if (fullMatch) return 'full';
    if (contentMatch) return 'content';
    if (!chargedAdminFailures.has(req)) {
        chargedAdminFailures.add(req);
        allow(adminFailKey, ADMIN_PASSWORD_FAIL_LIMIT, ADMIN_PASSWORD_FAIL_WINDOW_MS);
        // Audit trail only, once per charged request, never awaited: this
        // check is synchronous and its answer must not depend on the log.
        // The guessed value is never passed along.
        void recordAdminAuthAudit({
            outcome: 'failure',
            source: 'password-header',
            ip: clientIp(req),
            lockedOut: !hasBudget(adminFailKey, ADMIN_PASSWORD_FAIL_LIMIT),
        });
    }
    return null;
}

/**
 * For audit records only: the verified admin role on this request and which
 * credential carried it. Never use it to decide access; that is adminRole /
 * isAdmin / isFullAdmin.
 */
export function adminAuditIdentity(req: ReqLike): { role: AdminRole | null; via: AdminCredentialVia | null } {
    const role = adminRole(req);
    if (!role) return { role: null, via: null };
    const via: AdminCredentialVia = verifyAdminToken(headerString(req, 'x-admin-token')) === role ? 'token' : 'password';
    return { role, via };
}

/**
 * Verify the request carries A valid admin authority — full OR content — via a
 * signed admin session token (`x-admin-token`) or, unless strict-token-only is
 * on, either admin password (`x-admin-password`). Use for endpoints BOTH admin
 * roles may call (content curation). For the restricted set use `isFullAdmin()`.
 */
export function isAdmin(req: ReqLike): boolean {
    const tokenRole = verifyAdminToken(headerString(req, 'x-admin-token'));
    if (tokenRole === 'full' || tokenRole === 'content') return true;
    return adminPasswordRole(req) !== null;
}

/**
 * The verified admin role on this request ('full' | 'content'), or null. Derived
 * from the same token/password checks as isAdmin/isFullAdmin — so audit code can
 * record the actor's role from the VERIFIED credential instead of trusting a
 * body-supplied `actor`.
 */
export function adminRole(req: ReqLike): AdminRole | null {
    if (isFullAdmin(req)) return 'full';
    if (isAdmin(req)) return 'content';
    return null;
}

/**
 * Verify the request carries valid player credentials.
 * Returns the canonical lowercased name on success, null on failure.
 *
 * Accepts (in priority order):
 *   - x-player-token (preferred)        — revocable HMAC session token, no
 *     scrypt and one shared epoch read. Minted at login (see
 *     issuePlayerToken). This is the fast path that keeps the single-core
 *     cPanel host from spending ~100ms of scrypt on every authed request.
 *   - x-player-name + x-player-password — the original password path. Still
 *     fully supported: used at first login (before a token exists), by older
 *     cached clients, and as the silent-refresh fallback when a token expires.
 *   - x-player-password only when the route already implies a name
 *     (caller passes `nameFromRoute`).
 *
 * The active-ban gate is applied identically to BOTH paths, so a token can
 * never let a banned account act — exactly matching the password behavior.
 */
export async function authedPlayer(
    req: ReqLike,
    nameFromRoute?: string,
): Promise<string | null> {
    try {
        // ── Fast path: revocable token (no scrypt; one epoch read) ─────────
        const token = headerString(req, 'x-player-token');
        if (token) {
            const rawTokenName = await verifyPlayerToken(token);
            if (rawTokenName) {
                // Normalize to the safeName slug so the returned identity always
                // equals the storage-key form (covers any legacy token minted
                // before the canonicalization was unified).
                const tokenName = safeName(rawTokenName);
                // If the route/header names an explicit player, the token must
                // match it — a valid token for player A cannot act as player B.
                // Canonicalize via safeName so a display name with spaces /
                // stripped chars compares equal to the slug encoded in the token.
                const claimed = safeName(headerString(req, 'x-player-name') || nameFromRoute || '');
                if (claimed && claimed !== tokenName) return null;
                // Same ban gate as the password path — bans bite immediately.
                const ban = await getActiveBan(tokenName);
                if (ban) return null;
                return tokenName;
            }
            // Token present but invalid/expired: fall through to the password
            // path so a stale token alone doesn't block a request that also
            // carries a valid password (and the client can re-mint).
        }

        // ── Slow path: scrypt password verify ──────────────────────────────
        const headerName = headerString(req, 'x-player-name');
        const pw = headerString(req, 'x-player-password');
        if (!pw) return null;
        const name = headerName || nameFromRoute || '';
        if (!name) return null;
        const canonical = safeName(name);

        // Cap FAILED verifies per IP before spending any CPU.
        //
        // verifyPlayerPassword runs scryptSync — ~100ms of fully blocking,
        // single-threaded work. This path had no limiter of its own, so ~10 requests
        // per second from one address saturated the event loop and stalled every other
        // player's heartbeat and autosave behind it. Anyone could trigger it with a
        // real player name and any wrong password.
        //
        // Only FAILURES are charged. A legitimate client sends a correct password, so
        // it never approaches the budget — which matters because when SESSION_SECRET is
        // unset this path carries ALL traffic (the documented token-less fallback), and
        // charging every attempt would throttle honest play. An attacker's attempts all
        // fail, so they hit the cap after a few tries and every request after that is
        // rejected without running scrypt at all.
        //
        // That alone does not stop an attacker who owns an account and sends its
        // CORRECT password, so while tokens are enabled every attempt is also charged
        // to PASSWORD_ATTEMPT_LIMIT per IP, before verifying.
        const failKey = `authpw-fail:${clientIp(req) ?? 'unknown'}`;
        if (!hasBudget(failKey, PASSWORD_FAIL_LIMIT)) return null;
        const attemptKey = `authpw-attempt:${clientIp(req) ?? 'unknown'}`;
        if (playerSessionsEnabled() && !allow(attemptKey, PASSWORD_ATTEMPT_LIMIT, PASSWORD_ATTEMPT_WINDOW_MS).ok) {
            return null;
        }
        if (!(await verifyPlayerPassword(canonical, pw))) {
            allow(failKey, PASSWORD_FAIL_LIMIT, PASSWORD_FAIL_WINDOW_MS);
            return null;
        }
        // Banned players authenticate but lose access. authedPlayer is the
        // single chokepoint for every player-only endpoint, so this one check
        // freezes the account out of every game action until the ban lifts.
        const ban = await getActiveBan(canonical);
        if (ban) return null;
        return canonical;
    } catch {
        return null;
    }
}

/**
 * Verify a password outside authedPlayer under the SAME per-IP budgets: every
 * attempt is charged before scrypt runs, and a failure is charged to the
 * failed-verify budget. For rare explicit actions (deleting another player's
 * legacy save with their password), so the attempt cap applies whether or not
 * tokens are enabled. Returns false when over budget, without running scrypt.
 */
export async function verifyPlayerPasswordBudgeted(req: ReqLike, name: string, password: string): Promise<boolean> {
    const ip = clientIp(req) ?? 'unknown';
    const budgetKey = `authpw-fail:${ip}`;
    if (!hasBudget(budgetKey, PASSWORD_FAIL_LIMIT)) return false;
    if (!allow(`authpw-attempt:${ip}`, PASSWORD_ATTEMPT_LIMIT, PASSWORD_ATTEMPT_WINDOW_MS).ok) return false;
    if (await verifyPlayerPassword(name, password)) return true;
    allow(budgetKey, PASSWORD_FAIL_LIMIT, PASSWORD_FAIL_WINDOW_MS);
    return false;
}

/**
 * Convenience: require *either* a valid player auth or FULL admin auth.
 * Returns { admin: true } or { admin: false, name } on success, null on failure.
 *
 * `{ admin: true }` means "may act as any player" — almost every gameplay
 * handler follows it with `!identity.admin && identity.name !== body.playerName`
 * — so by default only the FULL admin earns it. The content admin (Admin 2) used
 * to pass here too, which let ADMIN_CONTENT_PASSWORD move any player's currency,
 * drain clan treasuries and open a realtime socket as anyone, all while the save
 * route carefully held that role to the admin1/admin2 slots. The few handlers
 * that serve content curation opt back in with `allowContentAdmin` and keep
 * their own role checks (isFullAdmin / adminSaveTargetAllowed).
 */
export async function authedPlayerOrAdmin(
    req: ReqLike,
    nameFromRoute?: string,
    opts: { allowContentAdmin?: boolean } = {},
): Promise<{ admin: true } | { admin: false; name: string } | null> {
    // Player identity takes PRECEDENCE over admin. A request that carries BOTH a
    // valid player login AND admin credentials (e.g. an admin-build client that
    // attaches x-admin-password to every request while the operator is signed in
    // as their own player) resolves to the PLAYER — so player-only actions like
    // travel/combat work for them instead of being rejected as "admin can't play".
    // This grants NO extra privilege: a player identity is strictly narrower than
    // admin (it can only act as itself), and admin-only surfaces gate on
    // isAdmin()/isFullAdmin() directly, so they are unaffected. Falls back to admin
    // only when there is no valid player login on the request.
    const name = await authedPlayer(req, nameFromRoute);
    if (name) return { admin: false, name };
    if (opts.allowContentAdmin ? isAdmin(req) : isFullAdmin(req)) return { admin: true };
    return null;
}

/**
 * Match a body-supplied name against the authed identity. Used to prevent
 * a player from acting as someone else even when they have a valid login.
 *
 * Returns true if:
 *   - identity is admin (the full admin, or the content admin on a handler
 *     that opted it in — see authedPlayerOrAdmin), OR
 *   - the authed player name (canonicalized) matches `bodyName` (canonicalized)
 */
export function bodyNameMatchesAuth(
    identity: { admin: true } | { admin: false; name: string },
    bodyName: string | undefined | null,
): boolean {
    if (identity.admin) return true;
    if (!bodyName) return false;
    // identity.name is the safeName slug (see authedPlayer), so compare the
    // body name through the same canonicalizer.
    return identity.name === safeName(bodyName);
}
