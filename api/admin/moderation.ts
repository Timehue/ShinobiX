import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { isPublicVisitorIp, trustedVisitorIp } from '../_client-ip.js';
import { withKvLock } from '../_lock.js';
import { VILLAGE_CHAT_TTL_SECONDS, villageChatKey } from '../village/_chat-key.js';
import { withoutKvLeaseContext } from '../_kv-lock-context.js';
import { runBackgroundWork } from '../_background-work.js';
import { onlineStore } from '../_realtime/online-store.js';
import { disconnectPlayerSockets } from '../_realtime/notify.js';
import { kickVillageChat } from '../_realtime/notify.js';
import { safeLogValue } from '../_safe-log.js';
import { releasePermanentlyBannedStanding } from './_permanent-ban-release.js';
import { listTebexReversals } from '../tebex/_reversal.js';

// ─── Moderation key model ─────────────────────────────────────────────────────
//
//   mod:ban:<lowercase-name>       — { until, reason, by, at, permanent? }
//   mod:silence:<lowercase-name>   — { until, reason, by, at }
//   mod:ip-v2:<lowercase-name>     — { lastIp, ips: string[], lastSeenAt }
//   mod:by-ip-v2:<ip>              — names seen on a trusted visitor IP
//   mod:audit                      — append-only log capped at 200 entries
//
// All `mod:*` keys are excluded from server-reset wipes so punishments and
// IP linkage survive a full reset.

export type BanRecord = {
    until: number;           // ms epoch; 0/Infinity if permanent
    reason: string;
    by: string;              // admin name or "admin" for password auth
    at: number;              // ms epoch when ban issued
    permanent?: boolean;
};

export type SilenceRecord = {
    until: number;
    reason: string;
    by: string;
    at: number;
};

export type IpRecord = {
    lastIp: string;
    ips: string[];
    lastSeenAt: number;
};

export type FpRecord = {
    lastFp: string;
    fps: string[];
    lastSeenAt: number;
};

export type AuditEntry = {
    ts: number;
    actor: string;           // admin who took the action
    action: 'ban' | 'unban' | 'silence' | 'unsilence' | 'kick' | 'delete-chat-message';
    target: string;
    detail?: string;
};

const BAN_KEY_PREFIX = 'mod:ban:';
const SILENCE_KEY_PREFIX = 'mod:silence:';
// Legacy mod:ip/mod:by-ip rows can contain Railway proxy addresses. Keep them
// as history but do not use them to link players in new moderation lookups.
const IP_KEY_PREFIX = 'mod:ip-v2:';
const BY_IP_KEY_PREFIX = 'mod:by-ip-v2:';
const FP_KEY_PREFIX = 'mod:fp:';
const BY_FP_KEY_PREFIX = 'mod:by-fp:';
const AUDIT_KEY = 'mod:audit';

// IP / fingerprint linkage retention. Every write of a forward row
// (`mod:ip-v2:<name>`, `mod:fp:<name>`) or a reverse index
// (`mod:by-ip-v2:<ip>`, `mod:by-fp:<fp>`) re-stamps a 90-day expiry, so an
// account that keeps playing keeps its linkage and one that stops playing has
// its IP history age out (docs/DATA_RETENTION_POLICY.md). The legacy
// `mod:ip:*` / `mod:by-ip:*` rows are no longer written or read here; they are
// left to the account-deletion and guest-sweep cleanups rather than a bulk
// DELETE, which has filled the prod disk before.
export const MOD_LINKAGE_TTL_SECONDS = 90 * 24 * 60 * 60;

// Audit log retention. Was 200 entries (≈ 1–2 weeks for a small live game),
// which made post-incident forensic review impossible. 5000 covers months
// of moderation activity at typical volumes and is still well under the KV
// 10 MB value size cap.
const MAX_AUDIT_ENTRIES = 5000;
const MAX_IPS_PER_ACCOUNT = 25;
const MAX_NAMES_PER_IP = 50;
const MAX_FPS_PER_ACCOUNT = 10;
const MAX_NAMES_PER_FP = 50;
// Reject fingerprints that don't match the expected hex format / length.
// Stops the header from being abused to dump arbitrary garbage into KV.
const FP_PATTERN = /^[0-9a-f]{16,64}$/;

function normalizeName(name: string): string {
    // Canonicalize to the same safeName slug used for the player's save/auth
    // identity, so ban/silence/IP/fp keys line up with the identity returned by
    // authedPlayer — otherwise a name with stripped chars (e.g. a space) would
    // be banned under one key but checked under another, evading the ban.
    return safeName(name);
}

function banKey(name: string): string { return `${BAN_KEY_PREFIX}${normalizeName(name)}`; }
function silenceKey(name: string): string { return `${SILENCE_KEY_PREFIX}${normalizeName(name)}`; }
function ipKey(name: string): string { return `${IP_KEY_PREFIX}${normalizeName(name)}`; }
function byIpKey(ip: string): string { return `${BY_IP_KEY_PREFIX}${ip}`; }
function fpKey(name: string): string { return `${FP_KEY_PREFIX}${normalizeName(name)}`; }
function byFpKey(fp: string): string { return `${BY_FP_KEY_PREFIX}${fp}`; }

/** Returns the active ban record, or null if none / expired. */
export async function getActiveBan(name: string): Promise<BanRecord | null> {
    if (!name) return null;
    const rec = await kv.get<BanRecord>(banKey(name));
    if (!rec) return null;
    if (rec.permanent) return rec;
    if (rec.until <= Date.now()) {
        await kv.del(banKey(name)).catch(() => 0);
        return null;
    }
    return rec;
}

/** Returns the active silence record, or null if none / expired. */
export async function getActiveSilence(name: string): Promise<SilenceRecord | null> {
    if (!name) return null;
    const rec = await kv.get<SilenceRecord>(silenceKey(name));
    if (!rec) return null;
    if (rec.until <= Date.now()) {
        await kv.del(silenceKey(name)).catch(() => 0);
        return null;
    }
    return rec;
}

/**
 * The 403 body every surface returns to a silenced author. The message itself
 * says when the silence ends and the reason staff recorded (the DSA Art. 17
 * statement of reasons), so every chat shows both through the error text it
 * already displays. `silence` keeps the raw record for clients that format it.
 */
export function silenceRefusal(rec: SilenceRecord): { error: string; silence: { until: number; reason: string } } {
    const reason = String(rec.reason ?? '').trim();
    const ends = new Date(rec.until).toUTCString().replace(/:\d\d GMT$/, ' UTC');
    return {
        error: `You are silenced until ${ends}.${reason ? ` Reason: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}` : ''}`
            + ' To appeal, write to support@shinobijourney.com.',
        silence: { until: rec.until, reason: rec.reason },
    };
}

/** Extract the client browser fingerprint from the x-client-fp header. */
export function clientFpFrom(req: VercelRequest): string {
    const raw = req.headers['x-client-fp'];
    const s = (Array.isArray(raw) ? raw[0] : raw) ?? '';
    const trimmed = String(s).trim().toLowerCase();
    if (!trimmed || !FP_PATTERN.test(trimmed)) return '';
    return trimmed;
}

/**
 * Return only an address verified as the visitor's, never a proxy fallback.
 * See `api/_client-ip.ts` for the Railway and Cloudflare trust boundaries.
 */
export function clientIpFrom(req: VercelRequest): string {
    return trustedVisitorIp(req) ?? 'unknown';
}

/**
 * Record that `name` was just observed with browser fingerprint `fp`.
 * Mirrors recordClientIp but for fingerprints, which survive VPNs.
 * Safe to call on every heartbeat / login.
 *
 * Fast path: if the fingerprint hasn't changed since the last call AND the
 * reverse index already lists this name, we skip both writes entirely. This
 * is the case ~99% of the time (fingerprints don't change every 2s), and it
 * drops the heartbeat write count by 80%.
 */
export function recordClientFingerprint(name: string, fp: string): Promise<void> {
    return withoutKvLeaseContext(() => runBackgroundWork(() => recordClientFingerprintCore(name, fp)))
        .then(() => undefined);
}

async function recordClientFingerprintCore(name: string, fp: string): Promise<void> {
    if (!name || !fp || !FP_PATTERN.test(fp)) return;
    const n = normalizeName(name);
    try {
        const existing = await kv.get<FpRecord>(fpKey(n));
        const noopForward = existing?.lastFp === fp && Date.now() - (existing?.lastSeenAt ?? 0) < 10 * 60_000;
        if (noopForward) {
            // Forward record is fresh and unchanged. Cheap reverse-index check:
            // only touch by-fp if our name isn't already in it.
            const ipList = await kv.get<string[]>(byFpKey(fp));
            if (Array.isArray(ipList) && ipList.includes(n)) return;
        }

        const fps = existing?.fps ?? [];
        const nextFps = [fp, ...fps.filter(x => x !== fp)].slice(0, MAX_FPS_PER_ACCOUNT);
        const forward: FpRecord = { lastFp: fp, fps: nextFps, lastSeenAt: Date.now() };
        const ipList = await kv.get<string[]>(byFpKey(fp));
        const names = Array.isArray(ipList) ? ipList : [];
        const nextNames = [n, ...names.filter(x => x !== n)].slice(0, MAX_NAMES_PER_FP);
        await Promise.all([
            kv.set(fpKey(n), forward, { ex: MOD_LINKAGE_TTL_SECONDS }),
            kv.set(byFpKey(fp), nextNames, { ex: MOD_LINKAGE_TTL_SECONDS }),
        ]);
    } catch {
        // Best-effort — never break the calling handler.
    }
}

/**
 * Record that `name` was just observed coming from `ip`. Updates both
 * mod:ip-v2:<name> (forward lookup) and mod:by-ip-v2:<ip> (reverse index).
 * Safe to call on every heartbeat / login.
 *
 * Fast path: if the IP hasn't changed since the last call AND the reverse
 * index already lists this name, we skip both writes. Players sit on one IP
 * for hours at a time, so this short-circuits ~99% of heartbeat writes.
 */
export function recordClientIp(name: string, ip: string): Promise<void> {
    return withoutKvLeaseContext(() => runBackgroundWork(() => recordClientIpCore(name, ip)))
        .then(() => undefined);
}

async function recordClientIpCore(name: string, ip: string): Promise<void> {
    if (!name || !ip || !isPublicVisitorIp(ip)) return;
    const n = normalizeName(name);
    try {
        const existing = await kv.get<IpRecord>(ipKey(n));
        const noopForward = existing?.lastIp === ip && Date.now() - (existing?.lastSeenAt ?? 0) < 10 * 60_000;
        if (noopForward) {
            // Forward record is fresh and unchanged. Cheap reverse-index check:
            // only touch by-ip if our name isn't already in it.
            const ipList = await kv.get<string[]>(byIpKey(ip));
            if (Array.isArray(ipList) && ipList.includes(n)) return;
        }

        const ips = existing?.ips ?? [];
        const nextIps = [ip, ...ips.filter(x => x !== ip)].slice(0, MAX_IPS_PER_ACCOUNT);
        const forward: IpRecord = { lastIp: ip, ips: nextIps, lastSeenAt: Date.now() };
        const ipList = await kv.get<string[]>(byIpKey(ip));
        const names = Array.isArray(ipList) ? ipList : [];
        const nextNames = [n, ...names.filter(x => x !== n)].slice(0, MAX_NAMES_PER_IP);
        await Promise.all([
            kv.set(ipKey(n), forward, { ex: MOD_LINKAGE_TTL_SECONDS }),
            kv.set(byIpKey(ip), nextNames, { ex: MOD_LINKAGE_TTL_SECONDS }),
        ]);
    } catch {
        // IP tracking is best-effort — never break the calling handler.
    }
}

// Heartbeat re-check throttle. Every heartbeat (each online player every ~20 s)
// used to call both recorders above, and each one paid two reads (forward row
// plus reverse index) just to find nothing had changed. That is ~40 reads/s at
// 200 players, and the 10 s `mod:*` read cache never helps because the beat is
// slower than it. The same (player, ip) or (player, fp) pair is now re-checked at
// most once per window, as api/_player-ips.ts already does for its stamps.
// Moderation semantics are unchanged: a NEW ip or fp is a new memo key and is
// recorded on the very beat it appears, the recorders still decide what is
// written, and a restart clears the memo (more checks, never fewer). Only the
// already-recorded pair's `lastSeenAt` refresh can trail by up to one window.
// Login, recovery and Google sign-in keep calling the recorders directly.
const HEARTBEAT_OBSERVATION_RECHECK_MS = 5 * 60_000;
const lastHeartbeatObservation = new Map<string, number>();

/** Exported for deterministic tests (time injected). True = re-check now. */
export function _shouldRecheckHeartbeatObservation(memoKey: string, now: number): boolean {
    const last = lastHeartbeatObservation.get(memoKey);
    if (last !== undefined && now - last < HEARTBEAT_OBSERVATION_RECHECK_MS) return false;
    lastHeartbeatObservation.set(memoKey, now);
    if (lastHeartbeatObservation.size > 5000) {
        for (const [key, at] of lastHeartbeatObservation) {
            if (now - at >= HEARTBEAT_OBSERVATION_RECHECK_MS * 2) lastHeartbeatObservation.delete(key);
        }
    }
    return true;
}

/** Test-only: forget every heartbeat observation. */
export function _resetHeartbeatObservationMemo(): void {
    lastHeartbeatObservation.clear();
}

/**
 * The heartbeat's fire-and-forget IP + fingerprint capture, throttled per
 * (player, value) pair. Never blocks or fails the heartbeat.
 */
export function recordHeartbeatObservation(name: string, ip: string, fp: string, now = Date.now()): Promise<void> {
    const n = normalizeName(name);
    if (!n) return Promise.resolve();
    const pending: Promise<void>[] = [];
    if (ip && _shouldRecheckHeartbeatObservation(`ip\u0000${n}\u0000${ip}`, now)) pending.push(recordClientIp(name, ip));
    if (fp && _shouldRecheckHeartbeatObservation(`fp\u0000${n}\u0000${fp}`, now)) pending.push(recordClientFingerprint(name, fp));
    return Promise.all(pending).then(() => undefined);
}

async function appendAudit(entry: AuditEntry): Promise<void> {
    try {
        // Lock so two simultaneous mod actions don't overwrite each other in
        // the audit blob. Audit log is small + low-volume so the lock contention
        // cost is essentially zero.
        await withKvLock(AUDIT_KEY, async () => {
            const existing = (await kv.get<AuditEntry[]>(AUDIT_KEY)) ?? [];
            const next = [entry, ...existing].slice(0, MAX_AUDIT_ENTRIES);
            await kv.set(AUDIT_KEY, next);
        });
    } catch {
        // best-effort
    }
}

// Moderation is FULL-admin only (Admin 1). Content admins (Admin 2) must NOT
// be able to ban/silence players or wipe chat. Delegate to the shared
// isFullAdmin() so this endpoint stays in lockstep with the canonical role
// split in _auth.ts instead of re-implementing a bespoke password check.
//
// The body-password path was removed: accepting the admin password in the
// request body risks it being captured in request logs / proxies / the
// browser's network panel. The header (x-admin-password) is the single
// supported channel, matching every other admin endpoint.
function isAdminAuth(req: VercelRequest): boolean {
    return isFullAdmin(req);
}

function durationMs(d: unknown): number {
    if (d === 'permanent') return Number.POSITIVE_INFINITY;
    const days = Number(d);
    if (!Number.isFinite(days) || days <= 0) return 0;
    return Math.floor(days) * 24 * 60 * 60 * 1000;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    // Light rate-limit to stop accidental hammering.
    if (!enforceRateLimit(req, res, 'admin-moderation', 60, 60_000)) return;

    if (!isAdminAuth(req)) {
        return res.status(401).json({ error: 'Admin authentication required.' });
    }

    try {
        if (req.method === 'GET') {
            // Return the full mod state: active bans, active silences, audit log.
            const [banKeys, silKeys, audit] = await Promise.all([
                kv.keys(`${BAN_KEY_PREFIX}*`),
                kv.keys(`${SILENCE_KEY_PREFIX}*`),
                kv.get<AuditEntry[]>(AUDIT_KEY),
            ]);
            const [banVals, silVals] = await Promise.all([
                banKeys.length ? kv.mget<BanRecord[]>(...banKeys) : Promise.resolve([]),
                silKeys.length ? kv.mget<SilenceRecord[]>(...silKeys) : Promise.resolve([]),
            ]);
            const now = Date.now();
            const bans = banKeys
                .map((k, i) => ({ name: k.slice(BAN_KEY_PREFIX.length), record: banVals[i] }))
                .filter(b => b.record && (b.record.permanent || b.record.until > now));
            const silences = silKeys
                .map((k, i) => ({ name: k.slice(SILENCE_KEY_PREFIX.length), record: silVals[i] }))
                .filter(s => s.record && s.record.until > now);
            // Tebex refunds and chargebacks (api/tebex/_reversal.ts), including
            // any Shards already spent: the owner's freeze-or-ban queue. A
            // failure here must not blank the rest of the panel.
            const paymentReversals = await listTebexReversals().catch((error) => {
                console.error('[moderation] payment reversals unavailable', (error as Error)?.message);
                return null;
            });
            return res.status(200).json({
                bans,
                silences,
                audit: Array.isArray(audit) ? audit : [],
                paymentReversals: paymentReversals ?? [],
                ...(paymentReversals === null ? { paymentReversalsUnavailable: true } : {}),
            });
        }

        if (req.method !== 'POST') return res.status(405).end();

        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        const { kind, target, reason, days, actor } = body as {
            kind?: string;
            target?: string;
            reason?: string;
            days?: number | 'permanent';
            actor?: string;
        };

        const actorName = (typeof actor === 'string' && actor.trim()) ? actor.trim() : 'admin';
        const targetName = typeof target === 'string' ? normalizeName(target) : '';

        if (kind === 'ban') {
            if (!targetName) return res.status(400).json({ error: 'Missing target.' });
            const dur = durationMs(days);
            if (dur === 0) return res.status(400).json({ error: 'Invalid duration.' });
            const permanent = dur === Number.POSITIVE_INFINITY;
            const rec: BanRecord = {
                until: permanent ? 0 : Date.now() + dur,
                reason: (reason ?? '').slice(0, 500),
                by: actorName,
                at: Date.now(),
                permanent,
            };
            await kv.set(banKey(targetName), rec);
            // Also clear active presence + any auth header session won't help, so
            // the player will be kicked on next auth check.
            onlineStore.remove(targetName);
            // An open socket would otherwise put the banned player straight back
            // in the world on its next presence frame; its reconnect is refused
            // at the handshake, which checks the ban.
            disconnectPlayerSockets(targetName);
            // A permanent ban also releases the seats, clan and listings the
            // player held (owner ruling 2026-11-04). A timed ban never does.
            const release = permanent ? await releasePermanentlyBannedStanding(targetName) : null;
            if (release?.failures.length) console.warn('[moderation] permanent ban release incomplete:', safeLogValue(release.failures));
            await appendAudit({
                ts: Date.now(),
                actor: actorName,
                action: 'ban',
                target: targetName,
                detail: permanent ? 'permanent' : `${Math.round(dur / 86400000)}d — ${rec.reason}`,
            });
            return res.status(200).json({ ok: true, ban: rec, ...(release ? { released: release.released, releaseFailures: release.failures } : {}) });
        }

        if (kind === 'unban') {
            if (!targetName) return res.status(400).json({ error: 'Missing target.' });
            await kv.del(banKey(targetName));
            await appendAudit({
                ts: Date.now(),
                actor: actorName,
                action: 'unban',
                target: targetName,
            });
            return res.status(200).json({ ok: true });
        }

        if (kind === 'silence') {
            if (!targetName) return res.status(400).json({ error: 'Missing target.' });
            const dur = durationMs(days);
            if (dur === 0 || dur === Number.POSITIVE_INFINITY) {
                return res.status(400).json({ error: 'Silence requires a finite duration in days.' });
            }
            const rec: SilenceRecord = {
                until: Date.now() + dur,
                reason: (reason ?? '').slice(0, 500),
                by: actorName,
                at: Date.now(),
            };
            await kv.set(silenceKey(targetName), rec);
            await appendAudit({
                ts: Date.now(),
                actor: actorName,
                action: 'silence',
                target: targetName,
                detail: `${Math.round(dur / 86400000)}d — ${rec.reason}`,
            });
            return res.status(200).json({ ok: true, silence: rec });
        }

        if (kind === 'unsilence') {
            if (!targetName) return res.status(400).json({ error: 'Missing target.' });
            await kv.del(silenceKey(targetName));
            await appendAudit({
                ts: Date.now(),
                actor: actorName,
                action: 'unsilence',
                target: targetName,
            });
            return res.status(200).json({ ok: true });
        }

        if (kind === 'kick') {
            // Force-kick: clear presence + active PvP session pointers. The player
            // stays logged in but is dropped from active state.
            if (!targetName) return res.status(400).json({ error: 'Missing target.' });
            onlineStore.remove(targetName);
            await kv.set(`reset-signal:${targetName}`, { reason: 'admin-kick', at: Date.now() }, { ex: 60 }).catch(() => null);
            await appendAudit({
                ts: Date.now(),
                actor: actorName,
                action: 'kick',
                target: targetName,
                detail: typeof reason === 'string' ? reason.slice(0, 200) : undefined,
            });
            return res.status(200).json({ ok: true });
        }

        if (kind === 'ip-lookup' || kind === 'lookup') {
            if (!targetName) return res.status(400).json({ error: 'Missing target.' });

            const [ipRec, fpRec] = await Promise.all([
                kv.get<IpRecord>(ipKey(targetName)),
                kv.get<FpRecord>(fpKey(targetName)),
            ]);

            // Build per-IP reverse listings (capped at 10 IPs to bound work).
            const ipReverse = ipRec?.ips?.length
                ? await Promise.all(
                    ipRec.ips.slice(0, 10).map(ip => kv.get<string[]>(byIpKey(ip)).then(list => ({ ip, names: list ?? [] })))
                  )
                : [];
            const linkedByIpSet = new Set<string>();
            const perIp: Array<{ ip: string; names: string[] }> = [];
            for (const { ip, names } of ipReverse) {
                const others = names.filter(n => n !== targetName);
                perIp.push({ ip, names: others });
                others.forEach(n => linkedByIpSet.add(n));
            }

            // Same for fingerprints. The fp signal survives VPNs, so a match
            // here is much stronger evidence of the same person than a shared IP.
            const fpReverse = fpRec?.fps?.length
                ? await Promise.all(
                    fpRec.fps.slice(0, 10).map(fp => kv.get<string[]>(byFpKey(fp)).then(list => ({ fp, names: list ?? [] })))
                  )
                : [];
            const linkedByFpSet = new Set<string>();
            const perFp: Array<{ fp: string; names: string[] }> = [];
            for (const { fp, names } of fpReverse) {
                const others = names.filter(n => n !== targetName);
                perFp.push({ fp, names: others });
                others.forEach(n => linkedByFpSet.add(n));
            }

            // Accounts linked by BOTH signals are almost certainly the same person.
            const linkedByBoth = Array.from(linkedByIpSet).filter(n => linkedByFpSet.has(n)).sort();

            return res.status(200).json({
                target: targetName,
                ipRecord: ipRec,
                fpRecord: fpRec,
                linkedByIp: Array.from(linkedByIpSet).sort(),
                linkedByFp: Array.from(linkedByFpSet).sort(),
                linkedByBoth,
                perIp,
                perFp,
                // Back-compat for older clients that still read `linked`.
                linked: Array.from(new Set([...linkedByIpSet, ...linkedByFpSet])).sort(),
            });
        }

        if (kind === 'snapshot') {
            // Curated read-only summary of a player's save for the Mod tab.
            // Excludes anything sensitive (no jutsu loadouts, no inventory) —
            // just the bits a mod needs to decide what action to take.
            if (!targetName) return res.status(400).json({ error: 'Missing target.' });
            const [save, ban, sil, presence] = await Promise.all([
                kv.get<Record<string, unknown>>(`save:${targetName}`),
                kv.get<BanRecord>(banKey(targetName)),
                kv.get<SilenceRecord>(silenceKey(targetName)),
                Promise.resolve(onlineStore.get(targetName)),
            ]);
            if (!save) return res.status(200).json({ target: targetName, exists: false });
            const ch = (save.character ?? {}) as Record<string, unknown>;
            const created = save.createdAt ?? save.created ?? null;
            return res.status(200).json({
                target: targetName,
                exists: true,
                snapshot: {
                    level: Number(ch.level ?? 1),
                    village: String(ch.village ?? ''),
                    clan: String(ch.clan ?? ''),
                    specialty: String(ch.specialty ?? ''),
                    rank: String(ch.rank ?? ''),
                    ryo: Number(ch.ryo ?? 0),
                    xp: Number(ch.xp ?? 0),
                    totalPvpKills: Number(ch.totalPvpKills ?? 0),
                    totalAiKills: Number(ch.totalAiKills ?? 0),
                    hospitalized: Boolean(ch.hospitalized),
                    createdAt: created,
                    lastSeenAt: presence ? Number(presence.lastSeenAt ?? 0) : 0,
                    currentSector: presence ? Number(presence.sector ?? 0) : 0,
                    online: !!presence,
                },
                ban: ban && (ban.permanent || ban.until > Date.now()) ? ban : null,
                silence: sil && sil.until > Date.now() ? sil : null,
            });
        }

        if (kind === 'reverse-ip') {
            // Given a raw IP, return every account that has used it.
            const { ip } = body as { ip?: string };
            if (!ip || typeof ip !== 'string') return res.status(400).json({ error: 'Missing ip.' });
            const ipTrim = ip.trim();
            const names = (await kv.get<string[]>(byIpKey(ipTrim))) ?? [];
            return res.status(200).json({ ip: ipTrim, names: Array.isArray(names) ? names : [] });
        }

        if (kind === 'reverse-fp') {
            // Given a fingerprint hash, return every account that has used it.
            const { fp } = body as { fp?: string };
            if (!fp || typeof fp !== 'string' || !FP_PATTERN.test(fp.trim().toLowerCase())) {
                return res.status(400).json({ error: 'Missing or malformed fingerprint hash.' });
            }
            const norm = fp.trim().toLowerCase();
            const names = (await kv.get<string[]>(byFpKey(norm))) ?? [];
            return res.status(200).json({ fp: norm, names: Array.isArray(names) ? names : [] });
        }

        if (kind === 'fetch-village-chat') {
            // Return the current chat backlog for a village so the mod can
            // see context before acting. Same source as the player-facing
            // chat endpoint — just exposed under admin auth for moderation.
            const { village } = body as { village?: string };
            if (!village) return res.status(400).json({ error: 'Missing village.' });
            const chatKey = villageChatKey(village);
            const messages = (await kv.get<Array<{ author: string; text: string; ts: number; rank?: string; level?: number }>>(chatKey)) ?? [];
            return res.status(200).json({ village, messages: Array.isArray(messages) ? messages : [] });
        }

        if (kind === 'delete-chat-message') {
            // Remove a single message from a village chat. The chat blob is the
            // full message array — we filter out one by author+ts. Wrap the
            // read/filter/write under the same lock api/village/chat.ts uses
            // so a concurrent legitimate chat append doesn't race-lose its
            // new message to our admin delete.
            const { village, author, ts } = body as { village?: string; author?: string; ts?: number };
            if (!village || !author || !Number.isFinite(ts)) {
                return res.status(400).json({ error: 'Missing village, author, or ts.' });
            }
            const chatBlobKey = villageChatKey(village);
            await withKvLock(chatBlobKey, async () => {
                const list = (await kv.get<Array<{ author: string; ts: number }>>(chatBlobKey)) ?? [];
                const next = list.filter(m => !(m.author === author && m.ts === ts));
                // Same TTL as every other writer: this rewrite resets the
                // expiry of the WHOLE transcript, not just the deleted line.
                await kv.set(chatBlobKey, next, { ex: VILLAGE_CHAT_TTL_SECONDS });
            });
            // Open taverns drop the removed line now, not on their next reconcile poll.
            kickVillageChat(village, Date.now());
            await appendAudit({
                ts: Date.now(),
                actor: actorName,
                action: 'delete-chat-message',
                target: normalizeName(author),
                detail: `village=${village}`,
            });
            return res.status(200).json({ ok: true });
        }

        return res.status(400).json({ error: 'Unknown kind.' });
    } catch (err) {
        console.error('[admin/moderation]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
