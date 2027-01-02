/*
 * Ranked 2v2 — duo formation and duo-vs-duo matchmaking.
 *
 * You pair with ONE other player, then the pair queues together and is matched
 * against another pair. That ordering is the whole point of the mode: teams are
 * a fact of who chose to play together, never a fairness shuffle, so a duo's
 * result is genuinely theirs.
 *
 * DIVISION OF LABOUR. This module owns only the pairing and the queue. The fight
 * runs on the same four-player N-actor session every other 2v2 uses — the
 * canonical 12x10 PvP grid, the shared jutsu resolver, the same AP/round budget
 * — and the rating is applied by `_ranked-2v2-settlement.ts`. Nothing here and
 * nothing in api/towers/_pvp-* writes a rating, which is what keeps the open
 * Team Arena structurally unrated while sharing the engine.
 *
 * DURABILITY. Every mutation runs under a fail-closed lock on the row it edits.
 * A duo is a durable record with its own TTL, so a dropped browser cannot strand
 * a partner: the record expires, and either member can leave at any time.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { safeName } from '../_utils.js';
import { DEFAULT_RANKED_RATING } from '../_ranked-rating.js';
import { rankedLevelEligible, RANKED_MIN_LEVEL } from '../../shared/ranked-eligibility.js';
import { claimTowerBattleLeases, releaseTowerBattleLeases, towerBattleLeaseForMember } from '../towers/_battle-lease.js';
import {
    createTowerPvpMatch,
    TOWER_PVP_ID,
    type StoredTowerPvpMatch,
    type TowerPvpFighterSeed,
} from '../towers/_pvp-session.js';
import { loadTowerPvpFighter, readTowerPvpMatch, writeTowerPvpMatch } from '../towers/_pvp-store.js';

export const RANKED_2V2_QUEUE_KEY = 'ranked-2v2:queue';
export const RANKED_2V2_QUEUE_LOCK = 'ranked-2v2:queue-lock';
export const duoKey = (duoId: string) => `ranked-2v2:duo:${duoId}`;
export const duoPlayerKey = (slug: string) => `ranked-2v2:player:${safeName(slug)}`;
export const duoMatchKey = (slug: string) => `ranked-2v2:match:${safeName(slug)}`;

export const RANKED_2V2_DUO_ID = /^r2v2-[a-f0-9]{32}$/;
/** A duo outlives a page reload but not an abandoned session. */
export const DUO_TTL_SECONDS = 2 * 60 * 60;
/** A queued entry older than this is an abandoned tab, not a waiting player. */
export const QUEUE_TTL_MS = 5 * 60_000;
const MATCH_POINTER_TTL_SECONDS = 24 * 60 * 60;

/** Widen the acceptable rating gap the longer a duo has waited. */
const RATING_WINDOW_BASE = 120;
const RATING_WINDOW_PER_SECOND = 20;

export type Ranked2v2Member = {
    slug: string;
    displayName: string;
    rating: number;
    /** The inviter is accepted on creation; the invitee must opt in. */
    accepted: boolean;
};

export type StoredRanked2v2Duo = {
    id: string;
    members: Ranked2v2Member[];
    status: 'forming' | 'ready' | 'queued' | 'matched' | 'closed';
    createdAt: number;
    updatedAt: number;
    expiresAt: number;
    /** Set once matchmaking publishes a match for this duo. */
    matchId?: string;
};

export type Ranked2v2QueueEntry = {
    duoId: string;
    slugs: string[];
    /** Team rating = the mean of both members. */
    rating: number;
    joinedAt: number;
};

export type Ranked2v2Result<T> =
    | { ok: true; value: T }
    | { ok: false; status: number; code: string; error: string };

const fail = (status: number, code: string, error: string): Ranked2v2Result<never> =>
    ({ ok: false, status, code, error });

export function duoRating(duo: Pick<StoredRanked2v2Duo, 'members'>): number {
    if (!duo.members.length) return DEFAULT_RANKED_RATING;
    const total = duo.members.reduce((sum, member) => sum + member.rating, 0);
    return Math.round(total / duo.members.length);
}

export function duoIsQueueable(duo: StoredRanked2v2Duo): boolean {
    return duo.members.length === 2 && duo.members.every(member => member.accepted);
}

function ratingWindow(entry: Ranked2v2QueueEntry, now: number): number {
    return RATING_WINDOW_BASE + Math.max(0, (now - entry.joinedAt) / 1_000) * RATING_WINDOW_PER_SECOND;
}

/**
 * BOTH duos must accept the gap. A pair that has waited a long time widens only
 * its own tolerance, so a freshly-queued duo is never dragged into a mismatch by
 * someone else's patience.
 */
export function duosPairable(a: Ranked2v2QueueEntry, b: Ranked2v2QueueEntry, now: number): boolean {
    if (a.duoId === b.duoId) return false;
    // A player cannot face themselves through a second account in the same match.
    if (a.slugs.some(slug => b.slugs.includes(slug))) return false;
    const gap = Math.abs(a.rating - b.rating);
    return gap <= ratingWindow(a, now) && gap <= ratingWindow(b, now);
}

export function pruneQueue(value: unknown, now: number): Ranked2v2QueueEntry[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value.filter((raw): raw is Ranked2v2QueueEntry => {
        const entry = raw as Partial<Ranked2v2QueueEntry>;
        const duoId = String(entry?.duoId ?? '');
        const joinedAt = Number(entry?.joinedAt);
        if (!RANKED_2V2_DUO_ID.test(duoId) || seen.has(duoId)) return false;
        if (!Array.isArray(entry?.slugs) || entry.slugs.length !== 2) return false;
        if (!Number.isFinite(joinedAt) || joinedAt > now + 60_000 || now - joinedAt >= QUEUE_TTL_MS) return false;
        seen.add(duoId);
        return true;
    });
}

/** Longest-waiting first, so nobody starves behind a churn of new arrivals. */
export function selectOpponentDuo(
    joiner: Ranked2v2QueueEntry,
    waiting: readonly Ranked2v2QueueEntry[],
    now: number,
): Ranked2v2QueueEntry | null {
    return [...waiting]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .find(candidate => duosPairable(joiner, candidate, now)) ?? null;
}

async function loadDuo(duoId: string): Promise<StoredRanked2v2Duo | null> {
    if (!RANKED_2V2_DUO_ID.test(duoId)) return null;
    return kv.get<StoredRanked2v2Duo>(duoKey(duoId));
}

async function saveDuo(duo: StoredRanked2v2Duo, now: number): Promise<StoredRanked2v2Duo> {
    const ttl = Math.max(1, Math.ceil((duo.expiresAt - now) / 1_000));
    const next = { ...duo, updatedAt: now };
    if (await kv.set(duoKey(next.id), next, { ex: ttl }) === null) throw new Error('Ranked duo write rejected.');
    return next;
}

export async function duoForPlayer(slugInput: string): Promise<StoredRanked2v2Duo | null> {
    const slug = safeName(slugInput);
    if (!slug) return null;
    const duoId = await kv.get<string>(duoPlayerKey(slug));
    if (!duoId) return null;
    const duo = await loadDuo(duoId);
    if (!duo || duo.status === 'closed' || duo.expiresAt <= Date.now() || !duo.members.some(member => member.slug === slug)) return null;
    return duo;
}

async function ratingFor(slug: string): Promise<{ rating: number; level: number; displayName: string; incapacitated: boolean } | null> {
    const save = await kv.get<Record<string, unknown>>(`save:${slug}`);
    const character = save?.character as Record<string, unknown> | undefined;
    if (!character) return null;
    const rating = Number(character.ranked2v2Rating);
    return {
        rating: Number.isFinite(rating) ? rating : DEFAULT_RANKED_RATING,
        level: Math.floor(Number(character.level ?? 0)) || 0,
        displayName: String(character.name ?? slug).slice(0, 40),
        incapacitated: isIncapacitated(character),
    };
}

/** Players can pair while recovering. Entering combat requires two healthy partners. */
async function admissible(slug: string, stage: 'invite' | 'queue' = 'invite'): Promise<Ranked2v2Result<{ rating: number; displayName: string }>> {
    const profile = await ratingFor(slug);
    if (!profile) return fail(404, 'save-not-found', 'That shinobi has no save.');
    if (!rankedLevelEligible(profile.level)) {
        return fail(403, 'ranked-level-locked', `Both partners must reach level ${RANKED_MIN_LEVEL} to enter ranked.`);
    }
    if (stage === 'queue' && profile.incapacitated) {
        return fail(409, 'hospitalized', 'Both partners must recover before entering ranked battles.');
    }
    return { ok: true, value: { rating: profile.rating, displayName: profile.displayName } };
}

/** Opposite invitations must reserve both accounts in the same order. */
function withInviteLocks<T>(actor: string, target: string, invite: () => Promise<T>): Promise<T> {
    const [first, second] = actor < target ? [actor, target] as const : [target, actor] as const;
    return withKvLock(duoPlayerKey(first), () =>
        withKvLock(duoPlayerKey(second), invite, { failClosed: true }), { failClosed: true });
}

/** Every member must be able to find the new record before it becomes playable. */
async function publishIndexed(keys: string[], id: string, ex: number, publish: () => Promise<void>): Promise<void> {
    try {
        const writes = await Promise.allSettled(keys.map(key => kv.set(key, id, { ex })));
        for (const write of writes) {
            if (write.status === 'rejected') throw write.reason;
            if (write.value === null) throw new Error('Ranked duo index write rejected.');
        }
        await publish();
    } catch (error) {
        // Wait for all writes before unwinding. A newer invitation or battle owns its own index.
        await Promise.allSettled(keys.map(key => kv.delIfEqual(key, id)));
        throw error;
    }
}

/** Invite one partner. The inviter is accepted on creation; the invitee opts in. */
export async function inviteRanked2v2Partner(input: {
    actor: string;
    target: string;
}): Promise<Ranked2v2Result<StoredRanked2v2Duo>> {
    const actor = safeName(input.actor);
    const target = safeName(input.target);
    if (!actor || !target) return fail(400, 'invalid-player', 'Choose a valid partner.');
    if (actor === target) return fail(400, 'invalid-target', 'You cannot partner with yourself.');

    const mine = await admissible(actor);
    if (!mine.ok) return mine;
    const theirs = await admissible(target);
    if (!theirs.ok) return theirs;

    return withInviteLocks(actor, target, async () => {
        const existing = await duoForPlayer(actor);
        if (existing) return fail(409, 'already-partnered', 'Leave your current duo first.');
        const targetDuo = await duoForPlayer(target);
        if (targetDuo) return fail(409, 'target-busy', 'That shinobi is already in a duo.');

        const now = Date.now();
        const duo: StoredRanked2v2Duo = {
            id: `r2v2-${randomUUID().replaceAll('-', '')}`,
            members: [
                { slug: actor, displayName: mine.value.displayName, rating: mine.value.rating, accepted: true },
                { slug: target, displayName: theirs.value.displayName, rating: theirs.value.rating, accepted: false },
            ],
            status: 'forming',
            createdAt: now,
            updatedAt: now,
            expiresAt: now + DUO_TTL_SECONDS * 1_000,
        };
        await publishIndexed([duoPlayerKey(actor), duoPlayerKey(target)], duo.id, DUO_TTL_SECONDS, async () => {
            if (await kv.set(duoKey(duo.id), duo, { ex: DUO_TTL_SECONDS }) === null) throw new Error('Ranked invitation write rejected.');
        });
        return { ok: true as const, value: duo };
    });
}

export async function acceptRanked2v2Invite(actorInput: string): Promise<Ranked2v2Result<StoredRanked2v2Duo>> {
    const actor = safeName(actorInput);
    const current = await duoForPlayer(actor);
    if (!current) return fail(404, 'no-duo', 'You have no pending duo invitation.');
    return withKvLock(duoKey(current.id), async () => {
        const duo = await loadDuo(current.id);
        if (!duo || duo.status === 'closed') return fail(404, 'no-duo', 'That duo no longer exists.');
        const member = duo.members.find(entry => entry.slug === actor);
        if (!member) return fail(403, 'not-a-member', 'You are not in that duo.');
        if (member.accepted) return { ok: true as const, value: duo };
        if (duo.status !== 'forming') return fail(409, 'duo-locked', 'That duo is already in a match or queue.');
        member.accepted = true;
        const next = await saveDuo({ ...duo, status: duoIsQueueable(duo) ? 'ready' : 'forming' }, Date.now());
        return { ok: true as const, value: next };
    }, { failClosed: true });
}

/** A queue row can outlive a duo that was near the end of its two-hour lifetime. */
async function stillPaired(entry: Ranked2v2QueueEntry, now: number): Promise<boolean> {
    const duo = await loadDuo(entry.duoId);
    if (!duo || duo.expiresAt <= now || (duo.status !== 'ready' && duo.status !== 'queued')
        || !duoIsQueueable(duo) || entry.slugs.some((slug, i) => duo.members[i]?.slug !== slug)) return false;
    const owners = await Promise.all(entry.slugs.map(slug => kv.get<string>(duoPlayerKey(slug))));
    return owners.every(owner => owner === duo.id);
}

async function removeWaitingDuo(duoId: string): Promise<void> {
    const queue = pruneQueue(await kv.get(RANKED_2V2_QUEUE_KEY), Date.now()).filter(entry => entry.duoId !== duoId);
    if (queue.length) await kv.set(RANKED_2V2_QUEUE_KEY, queue, { ex: 15 * 60 });
    else await kv.del(RANKED_2V2_QUEUE_KEY);
}

/** Leave or disband. Always available so a partner can never be trapped. */
export async function leaveRanked2v2Duo(actorInput: string): Promise<Ranked2v2Result<null>> {
    const actor = safeName(actorInput);
    const current = await duoForPlayer(actor);
    if (!current) return { ok: true, value: null };
    await withKvLock(RANKED_2V2_QUEUE_LOCK, async () => {
        await removeWaitingDuo(current.id);
        await withKvLock(duoKey(current.id), async () => {
            const duo = await loadDuo(current.id);
            if (!duo) return;
            // A one-person duo cannot queue. Close it before another admission sees it.
            await saveDuo({ ...duo, status: 'closed' }, Date.now());
            for (const member of duo.members) await kv.delIfEqual(duoPlayerKey(member.slug), duo.id);
        }, { failClosed: true });
    }, { failClosed: true });
    return { ok: true, value: null };
}

async function publishRanked2v2Match(
    amber: Ranked2v2QueueEntry,
    violet: Ranked2v2QueueEntry,
    now: number,
): Promise<StoredTowerPvpMatch | 'opponent-unavailable' | 'joiner-unavailable' | null> {
    const members = [...amber.slugs, ...violet.slugs];
    // Ranked Format: maxed stats + neutral legendary gear + each fighter's own
    // chosen weapon, exactly like ranked 1v1 (api/pvp/_ranked-format.ts).
    // Consumables ON via a fixed neutral kit — a rated fight costs what a
    // rated fight costs, but never depends on who happened to stock potions.
    const seeds = await Promise.all(members.map(slug => loadTowerPvpFighter(slug, { consumables: true, rankedFormat: true })));
    const unavailable = (seed: TowerPvpFighterSeed | null) => !seed || !rankedLevelEligible(seed.character.level);
    if (seeds.slice(0, amber.slugs.length).some(unavailable)) return 'joiner-unavailable';
    if (seeds.slice(amber.slugs.length).some(unavailable)) return 'opponent-unavailable';

    const matchId = `tpvp-${randomUUID().replaceAll('-', '')}`;
    if (!TOWER_PVP_ID.test(matchId)) throw new Error('Invalid generated ranked 2v2 match ID.');
    const lease = await claimTowerBattleLeases({ runId: matchId, members, mode: 'ranked-2v2' });
    if (!lease.ok) return null;

    let match: StoredTowerPvpMatch;
    try {
        match = createTowerPvpMatch({
            matchId,
            fighters: seeds as TowerPvpFighterSeed[],
            seed: randomInt(1, 0x7fff_ffff),
            now,
            teams: { amber: amber.slugs, violet: violet.slugs },
            binding: {
                kind: 'ranked-2v2',
                amberDuoId: amber.duoId,
                violetDuoId: violet.duoId,
                // Ratings are sealed at match time so a rating that moves during
                // the fight cannot change what this match is worth.
                amberRating: amber.rating,
                violetRating: violet.rating,
            },
        });
        await publishIndexed(members.map(duoMatchKey), matchId, MATCH_POINTER_TTL_SECONDS, () => writeTowerPvpMatch(match));
    } catch (error) {
        await releaseTowerBattleLeases(matchId, members).catch(() => undefined);
        throw error;
    }

    // The published match and all four player indexes now own admission. The duo
    // status is a projection. A failed refresh must not release leases or leave a
    // team in the queue after the battle has already been made playable.
    await Promise.allSettled([amber, violet].map(async entry => {
        const duo = await loadDuo(entry.duoId);
        if (duo) await saveDuo({ ...duo, status: 'matched', matchId }, now);
    }));
    return match;
}

export type Ranked2v2QueueState =
    | { state: 'idle' }
    | { state: 'queued'; position: number; waiting: number; rating: number }
    | { state: 'matched'; matchId: string };

/** Queue the caller's duo. Either member may queue; both are pulled in. */
export async function queueRanked2v2(actorInput: string): Promise<Ranked2v2Result<Ranked2v2QueueState>> {
    const actor = safeName(actorInput);
    const duo = await duoForPlayer(actor);
    if (!duo) return fail(404, 'no-duo', 'Pair with a partner before queueing.');
    if (!duoIsQueueable(duo)) return fail(409, 'duo-incomplete', 'Your partner has not accepted yet.');
    if (duo.status === 'matched' && duo.matchId) return { ok: true, value: { state: 'matched', matchId: duo.matchId } };

    // A duo can outlive a save restore or level correction. Recheck both
    // partners when they actually request ranked admission.
    for (const member of duo.members) {
        const admitted = await admissible(member.slug, 'queue');
        if (!admitted.ok) return admitted;
    }

    // A member already in ANY other battle cannot be pulled into a rated match.
    for (const member of duo.members) {
        const lease = await towerBattleLeaseForMember(member.slug);
        if (lease) return fail(409, 'member-busy', 'A partner is already in another battle.');
    }

    type Published =
        | { queued: Ranked2v2QueueState }
        | { matched: string }
        | { unavailable: true };
    const published = await withKvLock<Published>(RANKED_2V2_QUEUE_LOCK, async () => {
        const now = Date.now();
        let waiting = pruneQueue(await kv.get(RANKED_2V2_QUEUE_KEY), now);
        const already = waiting.find(entry => entry.duoId === duo.id);
        const joiner: Ranked2v2QueueEntry = {
            duoId: duo.id,
            slugs: duo.members.map(member => member.slug),
            rating: duoRating(duo),
            joinedAt: already?.joinedAt ?? now,
        };
        // Admission may have waited for a partner to leave or for a match to publish.
        if (!await stillPaired(joiner, now)) return { unavailable: true };
        waiting = waiting.filter(entry => entry.duoId !== duo.id);
        let opponent = selectOpponentDuo(joiner, waiting, now);
        while (opponent) {
            // The joining duo takes amber. An injured or disbanded opponent
            // loses its queue place, not the healthy duo's chance to play.
            const match = await stillPaired(opponent, now)
                ? await publishRanked2v2Match(joiner, opponent, now)
                : 'opponent-unavailable';
            const opponentId = opponent.duoId;
            if (match !== 'joiner-unavailable') waiting = waiting.filter(entry => entry.duoId !== opponentId);
            if (match === 'opponent-unavailable') {
                opponent = selectOpponentDuo(joiner, waiting, now);
                continue;
            }
            if (waiting.length) await kv.set(RANKED_2V2_QUEUE_KEY, waiting, { ex: 15 * 60 });
            else await kv.del(RANKED_2V2_QUEUE_KEY);
            if (!match || match === 'joiner-unavailable') return { unavailable: true };
            return { matched: match.matchId };
        }

        const next = [...waiting, joiner];
        await kv.set(RANKED_2V2_QUEUE_KEY, next, { ex: 15 * 60 });
        return { queued: { state: 'queued', position: next.length, waiting: next.length, rating: joiner.rating } };
    }, { failClosed: true });

    if ('queued' in published) return { ok: true, value: published.queued };
    if ('matched' in published) return { ok: true, value: { state: 'matched', matchId: published.matched } };
    return fail(409, 'member-unavailable', 'A fighter could not be sealed for ranked. Try again.');
}

export async function unqueueRanked2v2(actorInput: string): Promise<Ranked2v2Result<null>> {
    const actor = safeName(actorInput);
    const duo = await duoForPlayer(actor);
    if (!duo) return { ok: true, value: null };
    await withKvLock(RANKED_2V2_QUEUE_LOCK, async () => {
        await removeWaitingDuo(duo.id);
        if (duo.status === 'queued') await withKvLock(duoKey(duo.id), async () => {
            const current = await loadDuo(duo.id);
            if (current?.status === 'queued') await saveDuo({ ...current, status: 'ready' }, Date.now());
        }, { failClosed: true });
    }, { failClosed: true });
    return { ok: true, value: null };
}

export type Ranked2v2Status = {
    duo: StoredRanked2v2Duo | null;
    queue: Ranked2v2QueueState;
    match: StoredTowerPvpMatch | null;
};

/** One poll answering every question the panel asks. */
export async function ranked2v2Status(actorInput: string): Promise<Ranked2v2Status> {
    const actor = safeName(actorInput);
    const duo = await duoForPlayer(actor);
    const matchId = await kv.get<string>(duoMatchKey(actor));
    const match = matchId ? await readTowerPvpMatch(matchId) : null;
    if (match && match.status !== 'done' && match.status !== 'cancelled') {
        return { duo, queue: { state: 'matched', matchId: match.matchId }, match };
    }
    if (!duo) return { duo: null, queue: { state: 'idle' }, match };
    const waiting = pruneQueue(await kv.get(RANKED_2V2_QUEUE_KEY), Date.now());
    const index = waiting.findIndex(entry => entry.duoId === duo.id);
    const entry = index >= 0 ? waiting[index] : undefined;
    return {
        duo,
        queue: entry
            ? { state: 'queued', position: index + 1, waiting: waiting.length, rating: entry.rating }
            : { state: 'idle' },
        match,
    };
}

/** Release a settled match's pointers so the duo can queue again. */
export async function clearRanked2v2Match(match: StoredTowerPvpMatch): Promise<void> {
    const binding = match.binding;
    if (binding?.kind !== 'ranked-2v2') return;
    for (const duoId of [binding.amberDuoId, binding.violetDuoId]) {
        await withKvLock(duoKey(duoId), async () => {
            const duo = await loadDuo(duoId);
            if (duo?.status === 'matched' && duo.matchId === match.matchId) {
                await saveDuo({ ...duo, status: 'ready', matchId: undefined }, Date.now());
            }
        }, { failClosed: true });
    }
    // Clear per-player pointers last. A failed duo update can then be retried
    // from the same match rather than leaving a hidden, unqueueable duo.
    await Promise.all(match.roster.map(member => kv.delIfEqual(duoMatchKey(member.slug), match.matchId)));
}
