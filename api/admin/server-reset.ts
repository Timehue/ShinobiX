import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv, type KvLike } from '../_storage.js';
import { cors } from '../_utils.js';
import { randomUUID } from 'node:crypto';
import { adminAuditIdentity, isFullAdmin, rotatePlayerSessionEpoch } from '../_auth.js';
import { recordAudit, type AuditEntry } from '../_audit.js';
import { adminActorLabel } from '../_admin-audit.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { RESERVED_USERNAMES } from '../player-auth.js';
import { bumpImageVersion } from '../_image-version.js';
import { copyImageToR2, forgetImageLists, legacyHashWriteEnabled, perImageKey } from '../images.js';
import { deletePlayerFirstPactState } from '../_delete-player-account.js';
import { readKvProjection } from '../_storage-projection.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { detachDoomedModelAccounts, withModelReset } from '../avatar-model/_reset.js';
import { modelResetKey, type ModelReset } from '../avatar-model/_owner.js';
import { clanBossEnabled, villageWarMapEnabled } from '../_release-flags.js';
import { seedHomeSectorOwnership } from '../world-state.js';
import { runClanBossWeekly } from '../cron/_clan-boss-weekly.js';
import { seedNpcVillage } from '../_npc-village-seed.js';
import { ensureNpcPetScaling } from '../_npc-village-scaling.js';
import { isNpcPossessed } from '../_npc-possession.js';
import { equipmentWithoutClanScroll } from '../clan/_clan-scroll-uses.js';
import {
    cancelOrParkSubscription,
    isSubscriptionCancelConfigured,
    subscriptionReferenceFromSave,
    type CancelOutcome,
} from '../tebex/_cancel-subscription.js';

/*
 * ── Full server reset — PRESERVE-LIST model ──────────────────────────────────
 *
 * This used to be an allow-list of WIPE_PATTERNS: "delete anything matching
 * these ~40 globs". That model rots silently. Every new subsystem invents a key
 * namespace, nobody remembers to add it here, and the pattern list falls behind
 * the codebase with no test able to notice — the only guard was a test that
 * checked the list against ITSELF. An audit of the live store on 2026-09-03
 * found ~795 live rows that a "full reset" left behind: every player's
 * `legacy:*` progression, their `ledger:currency:*` rows, permanent
 * `tower-firstclear:*` receipts (so a returning player could never earn a first
 * clear again), `petladder:*:def:*` ghost defence teams, clan-boss history for
 * clans that had just been deleted, and the `era:`/`econ:`/`war:eco:` world
 * aggregates.
 *
 * So the model is inverted. Everything in the store is per-era world/player
 * state and gets wiped UNLESS it matches PRESERVE_PATTERNS below. A namespace
 * added tomorrow is therefore reset by DEFAULT; the only list that must stay
 * accurate is the short, stable one describing the admin's own work, and that
 * list is verified by `POST { dryRun: true }` before any destructive run.
 *
 * The trade is deliberate: the old failure mode leaked a player's old life into
 * the new world with no signal. This one can only ever delete something the
 * admin still wanted — which the dry run shows them first, and which
 * `save-snapshot:*` (preserved) can restore.
 */

// Usernames whose account and per-player side-car state survive a full reset.
// Sourced from the same RESERVED_USERNAMES set that gates registration, so
// adding a new protected account is a one-line change in player-auth.ts.
const PROTECTED_NAMES = Array.from(RESERVED_USERNAMES); // already lowercase
const PROTECTED_NAME_SET = new Set(PROTECTED_NAMES);

/**
 * Keys that survive a full reset. Matching is lowercase; a trailing `*` is a
 * prefix match, anything else is an exact key.
 *
 * Read this as "the admin's work + the infrastructure a reset must not break".
 * Everything absent from this list is per-era state and is deleted.
 */
export const PRESERVE_PATTERNS: readonly string[] = [
    // ── Uploaded images (avatars, pets, weapons, jutsu, items, cards,
    //    bloodlines, AIs, event/VN pages, shrine art, world-map landmarks,
    //    leader portraits) and their manifests + cache-busting versions.
    // NOTE the two entries: `shared:images` is "ima", not "img", so it is NOT
    // covered by `shared:img*`. Losing that one blob would lose the image set.
    'shared:images*',
    'shared:img*',                      // shared:img:, shared:imgfields:, shared:imgver:
    'asset:*',                          // asset:meta:<id> — the asset registry's metadata layer
    'img-owner:*',                      // per-image ownership records
    'image-registry',
    // NOTE: `shared:village-war:*` and `shared:sector-war*` are NOT images —
    // they are live war state and are deliberately NOT preserved here.

    // ── Admin-authored game content.
    'save:admin1',                      // exact slots (isAdminContentSlot) — NOT a `save:admin` prefix,
    'save:admin2',                      // which would also spare a player who registered "adminx".
    'admin:*',                          // admin:approvedBloodlines / admin:approvedItems
    'shared:ai-profiles*',              // legacy authored AI content
    'shared:legacy-defs',               // authored legacy definitions
    'game:village-leadership-images',   // Village Leaders tab config (names + portraits)
    'game:weekly-boss-override',        // admin's chosen weekly boss
    // The Dojo Circuit on/off switch: full-admin-only, the same gate as the
    // weekly-boss override (api/game-state.ts fullAdminOnlyKinds). EXACT key —
    // the Circuit's `state` (entrants, attempts, history) and `archive:*`
    // (past events and their champions) are previous-era world state and are
    // wiped. Losing the switch would silently turn the Circuit off.
    'game:dojo-circuit:enabled',
    // Permanent forged/named-item DEFINITIONS. Keyed by item id, not by player,
    // so they cannot be scoped to a protected account — and a protected account
    // that keeps its save would otherwise be left holding gear whose definition
    // no longer resolves (PvP silently drops unresolvable items). Orphaned defs
    // for deleted players are inert rows, so preserving all of them is the
    // cheap side of that trade.
    'forged-item:*',
    'named-forge:*',

    // ── Backups and restore machinery. The whole point of a reset being
    //    survivable.
    'save-snapshot:*',
    // Clan and admin-content snapshots (api/cron/snapshot-saves.ts).
    'save-snapshot-shared:*',
    'backup:*',
    'maxout-backup:*',

    // ── Save-deletion fences. These are the high-water marks that stop a
    //    deleted save being resurrected by an in-flight client write
    //    (api/save/[name].ts playerSaveDeletionFenceKey). Wiping them would
    //    WEAKEN the reset, not clean it.
    'save-delete-version:*',

    // ── Session epochs. Rotated (not deleted) by this handler: a missing epoch
    //    reads as zero and could revive an old epoch-0 token whose password row
    //    is already gone.
    'auth-session:*',

    // Avatar files and provider bills outlive the saves. Detach doomed owners
    // before the sweep and retain the queues and evidence needed for erasure.
    'avatar-model:*',
    'cron:lease:avatar-model-*',

    // ── Moderation and safety. Bans, ban indexes, the player report queue and
    //    the custom-title review log are the admin's work and must outlive any
    //    world. Same for the IP/fingerprint trail that ban-evasion detection
    //    reads.
    'mod:*',
    'reports:queue',
    'titles:custom-log',
    'player-ip:*',
    'player-fp:*',

    // ── Records. Audit logs, historical analytics rollups, and real-money
    //    payment state.
    'audit:*',
    'beta:metrics:*',                   // daily rollups; the per-player `beta:funnel:*` NX gates are wiped
                                        // so the new era's players count as fresh crossings
    'tebex:*',

    // ── Scheduler leases. Wiping these would let an already-completed weekly /
    //    daily job run a second time immediately after the reset.
    'cron:lease:*',
];

/**
 * Namespaces that are wiped even when the key names a protected account. These
 * hold live session / lock / presence state, where preserving a row for a
 * protected account would leave a ghost (a phantom presence entry, a lock
 * nobody holds, a pending challenge to a player who no longer exists).
 */
export const EPHEMERAL_PREFIXES: readonly string[] = [
    'presence:',
    'challenges:',
    'challenge-outgoing:',
    'chat:',
    'pvp:',
    'lock:',
    'battle-lock:',
    'admin-lock:',
    'reset-signal:',
    'rl:',
    'ratelimit:',
    'heal-signal:',
    'training-active:',
    'training-token:',
    'pet-encounter-active:',
    'pet-encounter-request:',
    'pet-encounter-attempt:',
];

function matchesPattern(lowerKey: string, pattern: string): boolean {
    if (pattern.endsWith('*')) return lowerKey.startsWith(pattern.slice(0, -1));
    return lowerKey === pattern;
}

/**
 * True when `key` names a protected account in any of its colon segments —
 * `save:rill`, `auth:rill`, `story:rill`, `ledger:currency:rill`,
 * `legacy:stats:rill`, `tower-firstclear:rill:7`, `weekly-board:rill:w138`…
 *
 * Segment-wise rather than prefix-wise because per-player side-car keys put the
 * player name in a different position in every namespace. A composite segment
 * like `dm:thread:dopey|rill` deliberately does NOT match: that thread's other
 * participant is gone, so the thread goes with them.
 */
export function isProtectedAccountKey(key: string): boolean {
    return key.toLowerCase().split(':').some((segment) => PROTECTED_NAME_SET.has(segment));
}

/** True when `key` survives a full reset. */
export function isPreservedKey(key: string): boolean {
    const lower = key.toLowerCase();
    // In-flight avatar erasure and publication retain their existing leases.
    if (lower.startsWith('lock:avatar-model:')) return true;
    if (EPHEMERAL_PREFIXES.some((prefix) => lower.startsWith(prefix))) return false;
    if (PRESERVE_PATTERNS.some((pattern) => matchesPattern(lower, pattern))) return true;
    return isProtectedAccountKey(lower);
}

/**
 * Back-compat wrapper for the original narrow predicate (save/auth/story/
 * first-pact rows of a protected account). `isPreservedKey` is the one the
 * handler uses.
 */
export function isProtectedKey(key: string): boolean {
    const lower = key.toLowerCase();
    if (!/^(save|auth|story|first-pact):/.test(lower)) return false;
    return PROTECTED_NAME_SET.has(lower.slice(lower.indexOf(':') + 1));
}

export function authNamesRequiringRevocation(authKeys: readonly string[]): string[] {
    // `auth:` and not `auth-google:` / `auth-recovery:` / `auth-session:` —
    // a LIKE scan stops at the colon, so the prefix test already separates them.
    return authKeys
        .filter((key) => key.toLowerCase().startsWith('auth:') && !isPreservedKey(key))
        .map((key) => key.slice('auth:'.length))
        .filter(Boolean);
}

/**
 * Grouping label for the dry-run report: the leading namespace segment.
 *
 * Deliberately just the first segment. A heuristic that also kept the second
 * cannot tell a sub-namespace (`ledger:currency:…`) from a player name
 * (`tower-firstclear:dopey:…`), and guessing wrong turns the report into one
 * row per player — the opposite of a summary.
 */
export function namespaceOf(key: string): string {
    const head = key.split(':')[0];
    return head || key;
}

export function summarizeByNamespace(keys: readonly string[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const key of keys) {
        const ns = namespaceOf(key.toLowerCase());
        out[ns] = (out[ns] ?? 0) + 1;
    }
    return out;
}

// Villages with NPC Kage + 3 Elders configured on the Village Leaders admin tab.
// Images live in game:village-leadership-images (preserved through resets).
// After wiping, we copy each one into its own image row under the ids
// leader:{village}:kage and leader:{village}:elder:{0|1|2}, so portraits load
// instantly for every client without each one having to re-fetch the
// leadership blob. (Before the shared-row split they went into the
// shared:imgfields:misc hash; the rollback lever still writes that too.)
const KAGE_VILLAGES = [
    'Stormveil Village',
    'Ashen Leaf Village',
    'Frostfang Village',
    'Moonshadow Village',
] as const;

/**
 * Re-seed Kage AND Elder portraits from the preserved
 * game:village-leadership-images key into each portrait's own image row
 * (`shared:img:leader:…`), so the NPC Kage / Elders show up correctly the moment
 * a player visits the Town Hall after a reset — no waiting for cache hydration.
 * The actual NPC NAMES come from the hardcoded villageLeadership map on the
 * client; this step is just for portraits. Returns how many it wrote.
 */
export async function reseedLeaderPortraits(
    store: Pick<KvLike, 'get' | 'set' | 'hset'> = kv,
    bump: (cat: string) => Promise<void> = (cat) => bumpImageVersion(cat),
): Promise<number> {
    // The leadership blob has two shapes in the wild: `{ images: { ... } }`
    // (the wrapped form persisted via persistSharedGameState) and the
    // bare `{ [village]: { kage, elders } }` form (older direct writes).
    // Accept both.
    type VillageLeaders = { kage?: string; elders?: string[] };
    type LeadershipBlob =
        | { images?: Record<string, VillageLeaders> }
        | Record<string, VillageLeaders>;
    const raw = await store.get<LeadershipBlob>('game:village-leadership-images');
    const images: Record<string, VillageLeaders> =
        (raw && typeof raw === 'object' && 'images' in raw && raw.images && typeof raw.images === 'object')
            ? raw.images as Record<string, VillageLeaders>
            : (raw as Record<string, VillageLeaders>) ?? {};

    const imgPayload: Record<string, string> = {};
    for (const village of KAGE_VILLAGES) {
        const v = images[village];
        if (!v) continue;
        if (v.kage) imgPayload[`leader:${village}:kage`] = v.kage;
        const elders = Array.isArray(v.elders) ? v.elders : [];
        for (let i = 0; i < Math.min(3, elders.length); i++) {
            const elderImg = elders[i];
            if (elderImg) imgPayload[`leader:${village}:elder:${i}`] = elderImg;
        }
    }
    const count = Object.keys(imgPayload).length;
    if (count === 0) return 0;
    // The image's own row lists and serves it. Before the shared-row split this
    // went only into the misc hash, so /api/img, which reads the row first, could
    // keep serving an older portrait. The rollback lever keeps the old hash write
    // too.
    for (const [imageId, image] of Object.entries(imgPayload)) await store.set(perImageKey(imageId), image);
    if (legacyHashWriteEnabled()) await store.hset('shared:imgfields:misc', imgPayload);
    forgetImageLists('leader', { legacyRows: true });
    forgetImageLists('misc', { legacyRows: true });
    // /api/img redirects to R2 when it holds a copy, so R2 must hold these
    // bytes, or no copy, before the bumps below send clients to new versions.
    await Promise.all(Object.entries(imgPayload).map(([imageId, image]) => copyImageToR2(imageId, image)));
    // Reseeded portraits are new bytes behind existing ids, so the immutable
    // /api/img URLs holding the old ones have to retire (api/_image-version.ts).
    // They are served as the `leader` category, and older copies still sit in the
    // `misc` hash that the leader manifest also reads, so both counters move.
    await bump('leader');
    await bump('misc');
    return count;
}

// Delete in batches rather than one request per key. kv.del takes varargs and
// chunks internally; a per-key Promise.all fired thousands of key deletes at a
// 15-connection pool.
const DELETE_CHUNK = 200;
/*
 * The store scan. `*` alone is enough on Railway, where `kv` IS the base store.
 * It is NOT enough if the (currently dormant) cPanel disk overlay is ever
 * re-enabled for a rollback: the routing wrapper picks a backend by PATTERN, and
 * a bare `*` matches no disk-routed prefix, so it would resolve to the base
 * store only and a "full reset" would silently leave every player save behind.
 * Scanning the disk-routed prefixes explicitly and unioning makes this correct
 * under either topology, at the cost of two extra reads.
 */
const SCAN_PATTERNS = ['*', 'save:*', 'shared:*'] as const;
// How many sample keys the response carries. The full list can be ~10k entries
// on a live store, which is a multi-megabyte response nobody reads.
const DELETED_SAMPLE_CAP = 200;

const FIRST_PACT_PREFIX = 'first-pact:';
// Each locked First Pact delete is ~4 store requests (acquire, delete, release),
// so run them a few at a time rather than all at once against the pool.
const FIRST_PACT_CONCURRENCY = 16;

/** `first-pact:<slug>` progress rows (not `first-pact-standing-receipt:`). */
export function isFirstPactStateKey(key: string): boolean {
    return key.toLowerCase().startsWith(FIRST_PACT_PREFIX);
}

/**
 * Delete the doomed keys in the only order that is safe.
 *
 * First Pact progress lives outside `save:<slug>` and is written read-modify-
 * write under its own story lock (api/first-pact/_state.ts). A bare delete in
 * the sweep would race an in-flight First Pact write, which could re-create
 * the row after the save it belongs to is gone. So those rows go FIRST, each
 * under that lock and fail-closed (deletePlayerFirstPactState): a contended
 * lock throws here, aborting the reset while every save still exists, and the
 * same reset can simply be retried without leaving a split account.
 *
 * The sweep that follows still includes the First Pact keys. For a row the
 * locked pass removed it is a no-op; for one a writer queued on that lock
 * re-created in the meantime, it is what keeps the row from outliving its save.
 */
export async function deleteDoomedKeys(
    doomed: readonly string[],
    deleteFirstPact: (name: string) => Promise<string | null> = deletePlayerFirstPactState,
    deleteBatch: (keys: string[]) => Promise<unknown> = (keys) => kv.del(...keys),
): Promise<void> {
    const firstPactNames = doomed
        .filter(isFirstPactStateKey)
        .map((key) => key.slice(FIRST_PACT_PREFIX.length));
    for (let i = 0; i < firstPactNames.length; i += FIRST_PACT_CONCURRENCY) {
        await Promise.all(firstPactNames.slice(i, i + FIRST_PACT_CONCURRENCY).map((name) => deleteFirstPact(name)));
    }
    for (let i = 0; i < doomed.length; i += DELETE_CHUNK) {
        await deleteBatch(doomed.slice(i, i + DELETE_CHUNK));
    }
}

/**
 * What a protected (admin) account keeps through a reset: its progress, gear
 * and currency. What it loses: every tie to the old world's clans and village
 * leadership (owner ruling 2026-10-29: "reserve Rill … but remove him from any
 * Kage/Elder/Anbu role").
 *
 * The seats themselves are wiped with the store (`village:kage:*`,
 * `village:elder-council:*`, `game:village-state:*`), so the Town Hall falls
 * back to the NPC Acting Kage Council and NPC elders. These save fields are
 * what would put the account straight back into a seat or a dead clan:
 * - clan membership points at a clan the sweep deleted;
 * - this month's PvP kills auto-seat the earned Anbu (earnedHushCandidates);
 * - elder win days feed the next elder election;
 * - guard duty and the monthly clan counters belong to the old roster.
 * Explicit nulls, like clan/leave.ts: dropping a key would let the save merger
 * keep the stored value.
 */
export function stripWorldStanding(character: Record<string, unknown>): Record<string, unknown> {
    // The clan's scrolls went with the clan, so the Scroll slot empties too.
    const equipment = equipmentWithoutClanScroll(character);
    return {
        ...character,
        ...(equipment ? { equipment } : {}),
        clan: null,
        clanFounder: false,
        clanUpgradeLevels: null,
        clanDoctrine: null,
        clanBeastBoost: null,
        guardQueued: false,
        elderWinDays: [],
        elderFocus: null,
        monthlyPvpKills: 0,
        clanBattleContrib: 0,
        clanEventContrib: 0,
        clanMissionContrib: 0,
    };
}

/** Apply stripWorldStanding to every protected account that kept a save. */
export async function stripProtectedAccountsStanding(
    names: readonly string[] = PROTECTED_NAMES,
    mutate: (name: string, fn: (character: Record<string, unknown>) => Record<string, unknown>) => Promise<boolean> =
        async (name, fn) => {
            const out = await mutatePlayerSave(name, ({ character }) => ({ ok: true, value: true, character: fn(character) }));
            return out.ok;
        },
): Promise<string[]> {
    const stripped: string[] = [];
    for (const name of names) {
        try {
            if (await mutate(name, stripWorldStanding)) stripped.push(name);
        } catch (err) {
            // A protected account with no save (never played) has nothing to strip.
            console.warn(`[admin/server-reset] could not strip standing for ${name}:`, (err as Error).message);
        }
    }
    return stripped;
}

/** A paid supporter subscription on a save this reset is about to delete. */
export type DoomedSubscription = { slug: string; reference: string };

export type SubscriptionCancelReport = {
    cancelled: string[];
    parked: Array<{ slug: string; reason: string }>;
};

const SAVE_READ_CHUNK = 200;
// Each cancellation is one HTTPS call to Tebex with a 10 s timeout.
const SUBSCRIPTION_CANCEL_CONCURRENCY = 8;

/**
 * The paid Tebex subscriptions carried by saves this reset will delete.
 *
 * The recurring-payment reference lives only in the save
 * (`character.patreon.userId`), so it has to be read before the sweep. Only
 * that one field is read: saves can be large, and the dry run reads it too.
 * Admin comps and inactive flags have no payment behind them and are skipped
 * by subscriptionReferenceFromSave.
 */
export async function findDoomedSubscriptions(
    doomed: readonly string[],
    readFlags: (saveKeys: string[]) => Promise<Array<Record<string, unknown> | null>> =
        (saveKeys) => readKvProjection(kv, saveKeys, { patreon: ['character', 'patreon'] }),
): Promise<DoomedSubscription[]> {
    const saveKeys = doomed.filter((key) => key.toLowerCase().startsWith('save:'));
    const found: DoomedSubscription[] = [];
    for (let i = 0; i < saveKeys.length; i += SAVE_READ_CHUNK) {
        const chunk = saveKeys.slice(i, i + SAVE_READ_CHUNK);
        const rows = await readFlags(chunk);
        chunk.forEach((key, j) => {
            const reference = subscriptionReferenceFromSave({ character: { patreon: rows[j]?.patreon } });
            if (reference) found.push({ slug: key.slice('save:'.length), reference });
        });
    }
    return found;
}

/**
 * Cancel every doomed subscription before anything is deleted. This is what
 * account deletion already does (api/_delete-player-account.ts), applied to
 * every account at once.
 *
 * Cancel rather than carry over: the reset deletes the account itself (the
 * save, `auth:*` and `auth-google:*`), so nothing is left to carry the
 * subscription TO. Tebex renewals find their player by the name sealed into the
 * original basket. An uncancelled subscription would therefore keep billing,
 * and its next renewal would hand the perks to whoever registers that name next.
 *
 * Fail-open, like account deletion: a failure is parked in
 * `tebex:orphaned-subscriptions` (preserved by `tebex:*`) and reported, never
 * fatal. Aborting instead would leave subscriptions already cancelled on saves
 * that were never deleted.
 */
export async function cancelDoomedSubscriptions(
    subscriptions: readonly DoomedSubscription[],
    cancelOrPark: (slug: string, reference: string) => Promise<CancelOutcome> =
        (slug, reference) => cancelOrParkSubscription(slug, reference, fetch, 'server reset'),
): Promise<SubscriptionCancelReport> {
    const report: SubscriptionCancelReport = { cancelled: [], parked: [] };
    for (let i = 0; i < subscriptions.length; i += SUBSCRIPTION_CANCEL_CONCURRENCY) {
        const batch = subscriptions.slice(i, i + SUBSCRIPTION_CANCEL_CONCURRENCY);
        const outcomes = await Promise.all(batch.map(({ slug, reference }) => cancelOrPark(slug, reference)));
        outcomes.forEach((outcome, j) => {
            const { slug } = batch[j]!;
            if (outcome.ok) report.cancelled.push(slug);
            else report.parked.push({ slug, reason: outcome.reason });
        });
    }
    return report;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    // Rate-limit FIRST, before the password check — this bucket is what caps
    // admin-password guessing against this endpoint, so an unauthenticated
    // caller must spend budget to make an attempt. The dry run is charged the
    // same way and against the same bucket on purpose: giving previews a
    // roomier bucket would hand an attacker a roomier brute-force allowance,
    // since the flag is read from an unauthenticated body. 5/hour still covers
    // two full preview-then-reset cycles.
    if (!enforceRateLimit(req, res, 'admin-server-reset', 5, 60 * 60_000)) return;

    // Full admin (Admin 1) only — destructive endpoint. Admin password via
    // x-admin-password header (was body — see players.ts for the migration
    // rationale).
    if (!isFullAdmin(req)) {
        return res.status(401).json({ error: 'Unauthorized.' });
    }

    const body = (req.body ?? {}) as { dryRun?: unknown };
    const dryRun = body.dryRun === true;
    // Shared fields of this run's audit records; set once the destructive run
    // starts (a dry run changes nothing and records nothing).
    let resetAudit = null as (Omit<AuditEntry, 'ts' | 'action'> & { meta: Record<string, unknown> }) | null;

    try {
        const resetEpoch = dryRun ? null : await kv.get<ModelReset>(modelResetKey);
        // One scan of the whole store, partitioned by the preserve list. This
        // is what makes a new namespace reset by default.
        const scans = await Promise.all(SCAN_PATTERNS.map((pattern) => kv.keys(pattern)));
        const allKeys = Array.from(new Set(scans.flat()));
        const doomed: string[] = [];
        const preserved: string[] = [];
        for (const key of allKeys) (isPreservedKey(key) ? preserved : doomed).push(key);

        // Paid supporter subscriptions on the saves about to go. Read on the dry
        // run too, so the confirmation can name them. A read failure throws and
        // aborts here, before anything is deleted.
        const subscriptions = await findDoomedSubscriptions(doomed);

        if (dryRun) {
            return res.status(200).json({
                ok: true,
                dryRun: true,
                totalKeys: allKeys.length,
                deletedCount: doomed.length,
                preservedCount: preserved.length,
                wouldDeleteByNamespace: summarizeByNamespace(doomed),
                wouldPreserveByNamespace: summarizeByNamespace(preserved),
                subscriptionsToCancel: subscriptions.map((s) => s.slug),
                subscriptionCancelConfigured: isSubscriptionCancelConfigured(),
                deleted: doomed.slice(0, DELETED_SAMPLE_CAP),
                deletedTruncated: doomed.length > DELETED_SAMPLE_CAP,
            });
        }

        // Audit trail (logging only). `audit:*` is on the preserve list, so the
        // record survives the sweep it describes. Written BEFORE anything is
        // deleted, so a reset that dies half way still left a trace.
        const auditIdentity = adminAuditIdentity(req);
        resetAudit = {
            actor: adminActorLabel(auditIdentity.role),
            domain: 'admin',
            entityType: 'server',
            entityId: 'kv-store',
            meta: { role: auditIdentity.role, via: auditIdentity.via, resetId: randomUUID() },
        };
        await recordAudit({
            ...resetAudit,
            action: 'server-reset.start',
            after: summarizeByNamespace(doomed),
            meta: {
                ...resetAudit.meta,
                totalKeys: allKeys.length,
                deletedCount: doomed.length,
                preservedCount: preserved.length,
                subscriptionsToCancel: subscriptions.length,
            },
        });

        const authNames = authNamesRequiringRevocation(doomed);
        const subscriptionReport = await withModelReset(resetEpoch, async () => {
            await detachDoomedModelAccounts(doomed);
            const report = await cancelDoomedSubscriptions(subscriptions);
            // The rotated epochs survive deletion of the accounts.
            await Promise.all(authNames.map((name) => rotatePlayerSessionEpoch(name)));
            await deleteDoomedKeys(doomed);
            return report;
        });

        // The protected accounts keep their saves but leave every clan and
        // leadership seat behind, BEFORE the registry re-seed below reads them.
        const standingStripped = await stripProtectedAccountsStanding();

        // Re-seed registry entries for protected accounts that still have a
        // save blob so they show up in player lists immediately rather than
        // only after their next save. (`player:registry` itself is not
        // preserved, so the sweep above already removed it.)
        for (const name of PROTECTED_NAMES) {
            try {
                const saveBlob = await kv.get<Record<string, unknown>>(`save:${name}`);
                const char = (saveBlob?.character ?? null) as Record<string, unknown> | null;
                if (!char) continue;
                const registryEntry = {
                    name: String(char.name ?? name),
                    level: Number(char.level ?? 1),
                    village: String(char.village ?? ''),
                    specialty: String(char.specialty ?? ''),
                    lastSeenAt: Date.now(),
                };
                await kv.hset('player:registry', { [name]: registryEntry });
            } catch {
                // Non-fatal — protected account will re-register itself on next save.
            }
        }

        let leaderReseed = 0;
        try {
            leaderReseed = await reseedLeaderPortraits();
        } catch {
            // Non-fatal — portraits still load from game:village-leadership-images
            // via the per-client cache hydration on next /api/game-state fetch.
        }

        // The sweep above deleted every `world:territory:*` row and the current
        // `clan-boss:week:*`, and their seeders only run at process boot
        // (api/_startup-initialization.ts). A reset mid-process therefore left
        // every village's home sectors unowned and the Clan Boss week dark until
        // the next deploy or the 03:00 UTC pass. Both seeders are idempotent
        // (home sectors only fill where nothing owns them; the week spawn is
        // week-keyed), and a failure here is reported, not fatal.
        let homeSectorsSeeded = 0;
        let clanBossWeekSpawned: string | null = null;
        if (villageWarMapEnabled()) {
            try {
                homeSectorsSeeded = (await seedHomeSectorOwnership()).seeded;
            } catch (err) {
                console.error('[admin/server-reset] home sector re-seed failed:', err);
            }
        }
        if (clanBossEnabled()) {
            try {
                clanBossWeekSpawned = (await runClanBossWeekly()).spawned;
            } catch (err) {
                console.error('[admin/server-reset] clan boss week re-seed failed:', err);
            }
        }
        // Cinderhold's 30 NPC accounts are not on the preserve list: they are
        // rebuilt from shared/npc-village-roster.ts, here at once rather than at
        // the next boot or 03:00 UTC pass, so the village is never empty.
        let npcVillageSeeded = 0;
        if (process.env.DISABLE_NPC_VILLAGE !== '1') {
            try {
                await ensureNpcPetScaling();
                const seeded = await seedNpcVillage(Date.now(), (slug) => isNpcPossessed(slug));
                npcVillageSeeded = seeded.seeded.length + seeded.rescaled.length;
                if (seeded.failures.length) console.error('[admin/server-reset] npc village re-seed failures:', seeded.failures.join('; '));
            } catch (err) {
                console.error('[admin/server-reset] npc village re-seed failed:', err);
            }
        }

        await recordAudit({
            ...resetAudit,
            action: 'server-reset.complete',
            meta: {
                ...resetAudit.meta,
                deletedCount: doomed.length,
                sessionsRevoked: authNames.length,
                subscriptionsCancelled: subscriptionReport.cancelled.length,
                subscriptionsParked: subscriptionReport.parked.length,
                protectedStandingStripped: standingStripped,
            },
        });

        return res.status(200).json({
            ok: true,
            dryRun: false,
            totalKeys: allKeys.length,
            deletedCount: doomed.length,
            preservedCount: preserved.length,
            sessionsRevoked: authNames.length,
            subscriptionsCancelled: subscriptionReport.cancelled,
            subscriptionsParked: subscriptionReport.parked,
            deletedByNamespace: summarizeByNamespace(doomed),
            leadershipPortraitsReseeded: leaderReseed,
            homeSectorsSeeded,
            clanBossWeekSpawned,
            npcVillageSeeded,
            protectedStandingStripped: standingStripped,
            deleted: doomed.slice(0, DELETED_SAMPLE_CAP),
            deletedTruncated: doomed.length > DELETED_SAMPLE_CAP,
        });
    } catch (err) {
        console.error('[admin/server-reset]', err);
        // Only a run that got as far as its start record has a failure to log.
        if (resetAudit) {
            await recordAudit({
                ...resetAudit,
                action: 'server-reset.failed',
                meta: { ...resetAudit.meta, error: err instanceof Error ? err.name : 'error' },
            });
        }
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
