import { clanBareSlug, safeName } from '../_utils.js';

/*
 * Pure succession logic for a clan losing its founder — extracted so the choice
 * can be unit-tested without KV, auth or locks (same split as _kick-core.ts).
 *
 * WHY THIS EXISTS
 *
 * `founderName` could previously only change by admin action, and leaving a clan
 * was a client-orchestrated flow whose roster write was explicitly best-effort.
 * So a founder who quit left a clan that no remaining member could dissolve,
 * re-doctrine, or distribute the seal pool from — while it could still hold
 * territory, a treasury and war commitments nobody could wind down. The clan's
 * own UI warned about it ("leaving doesn't transfer ownership") because there
 * was no mechanism, not because anyone wanted that outcome.
 *
 * The genre settled this a long time ago: online games ship automatic
 * guild-master replacement, or an explicit transfer plus an inactivity path.
 * Nobody leaves a guild permanently headless.
 *
 * WHY IT IS COMPUTED, NEVER CLAIMED
 *
 * The successor is derived deterministically from the roster the server already
 * holds. There is no "claim leadership" call to race, so the pass is idempotent
 * and there is no hostile-takeover surface: a member cannot make themselves
 * eligible except by being in the clan longer than everyone senior to them.
 */

/** Leadership preference, lowest first. Roles come from `roleOverrides`. */
const ROLE_RANK: Record<string, number> = { Leader: 0, Officer: 1 };
const DEFAULT_ROLE_RANK = 2;

export type ClanSuccessionRecord = {
    name?: string;
    founderName?: string;
    members?: Array<Record<string, unknown>>;
    roleOverrides?: Record<string, string>;
    /** Server-stamped join times by slug (api/_clan-save-validate.ts). */
    memberJoinedAt?: Record<string, number>;
};

export type ClanSuccession =
    | { kind: 'succeeded'; successorSlug: string; successorName: string; nextFounderName: string }
    /** Nobody is left — the caller should leave `founderName` as-is (an empty clan has nothing to administer). */
    | { kind: 'clan-empty' }
    /** The departing player was not the founder; ownership is untouched. */
    | { kind: 'not-founder' };

function memberSlug(member: Record<string, unknown>): string {
    return safeName(String(member?.name ?? ''));
}

/**
 * Tenure for the tie-break. The roster row's own `joinedAt` is client-written
 * (the clan save validator passes roster rows through), so any member could
 * backdate it and jump the queue. The server-stamped `memberJoinedAt` map is the
 * authority whenever the record has one; every validated clan write stamps it,
 * so only a record that was never written since that stamp shipped falls back
 * to the roster field.
 */
function joinedAtOf(member: Record<string, unknown>, serverJoinedAt: Record<string, number> | null): number {
    const source = serverJoinedAt ? serverJoinedAt[memberSlug(member)] : member?.joinedAt;
    const raw = Math.floor(Number(source ?? 0));
    // A missing or malformed timestamp must not win the tie-break by sorting as
    // 0 ("joined at the dawn of time"), so it sorts LAST among real timestamps.
    return Number.isFinite(raw) && raw > 0 ? raw : Number.MAX_SAFE_INTEGER;
}

/**
 * Choose who inherits a clan whose founder is leaving.
 *
 * Order: declared leadership rank (Leader, then Officer, then ordinary member)
 * as a PREFERENCE, then longest tenure, then slug — a total order, so the same
 * roster always yields the same successor no matter how many times this runs.
 *
 * Rank is a preference and not a gate on purpose: a clan whose only remaining
 * members are ordinary members must still get an owner, otherwise the exact
 * headless state this fixes just returns with extra steps.
 */
export function resolveClanSuccession(
    clanRec: ClanSuccessionRecord,
    departingSlug: string,
): ClanSuccession {
    const founderSlug = safeName(String(clanRec.founderName ?? ''));
    if (!founderSlug || founderSlug !== departingSlug) return { kind: 'not-founder' };

    const overrides = (clanRec.roleOverrides ?? {}) as Record<string, string>;
    const rankFor = (member: Record<string, unknown>): number => {
        const raw = String(member?.name ?? '');
        // roleOverrides is keyed by DISPLAY name, so look it up both ways rather
        // than assuming the caller normalized it.
        const role = overrides[raw] ?? overrides[safeName(raw)] ?? '';
        return ROLE_RANK[role] ?? DEFAULT_ROLE_RANK;
    };

    const candidates = (Array.isArray(clanRec.members) ? clanRec.members : [])
        .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
        .filter((m) => memberSlug(m) && memberSlug(m) !== departingSlug);

    if (!candidates.length) return { kind: 'clan-empty' };

    const serverJoinedAt = clanRec.memberJoinedAt && typeof clanRec.memberJoinedAt === 'object' && !Array.isArray(clanRec.memberJoinedAt)
        ? clanRec.memberJoinedAt : null;
    const successor = candidates.slice().sort((a, b) =>
        rankFor(a) - rankFor(b)
        || joinedAtOf(a, serverJoinedAt) - joinedAtOf(b, serverJoinedAt)
        || memberSlug(a).localeCompare(memberSlug(b)))[0];

    const successorName = String(successor.name ?? '');
    return {
        kind: 'succeeded',
        successorSlug: memberSlug(successor),
        successorName,
        nextFounderName: successorName,
    };
}

/** Permanent bans release leadership but retain roster membership. All founder
 * departures must exclude those retained members; timed bans remain eligible.
 * A failed read aborts the caller's locked change rather than electing blindly.
 *
 * A roster row whose player now belongs to ANOTHER clan is excluded too: joining
 * a clan does not require leaving the old roster first, so such a "ghost" could
 * otherwise inherit a clan they have already left. A member whose own save shows
 * no clan stays eligible, because an accepted join request only reaches the
 * player's save the next time they open the Clan Hall. */
export async function resolveEligibleClanSuccession(
    clanRec: ClanSuccessionRecord, departingSlug: string,
): Promise<ClanSuccession> {
    if (safeName(String(clanRec.founderName ?? '')) !== departingSlug) return { kind: 'not-founder' };
    const { kv } = await import('../_storage.js');
    const { readKvProjection } = await import('../_storage-projection.js');
    const candidates = (Array.isArray(clanRec.members) ? clanRec.members : [])
        .filter(member => member && typeof member === 'object' && memberSlug(member) && memberSlug(member) !== departingSlug);
    const bans = candidates.length
        ? await kv.mget<({ permanent?: boolean } | null)[]>(...candidates.map(member => `mod:ban:${memberSlug(member)}`))
        : [];
    const ownSlug = clanBareSlug(String(clanRec.name ?? ''));
    const homes = candidates.length && ownSlug
        ? await readKvProjection(kv, candidates.map(member => `save:${memberSlug(member)}`), { clan: ['character', 'clan'] })
        : [];
    const members = candidates.filter((_member, index) => {
        if (bans[index]?.permanent) return false;
        const home = clanBareSlug(String(homes[index]?.clan ?? ''));
        return !home || home === ownSlug;
    });
    return resolveClanSuccession({ ...clanRec, members }, departingSlug);
}

/**
 * The roster with `departingSlug` removed and, when they were the founder, the
 * successor's stale role override dropped (they are the founder now — leaving a
 * `Leader` override on them would show two ranks at once).
 */
export function applyClanSuccession(
    clanRec: ClanSuccessionRecord,
    departingSlug: string,
    succession: ClanSuccession,
): { members: Array<Record<string, unknown>>; roleOverrides: Record<string, string>; founderName: string } {
    const members = (Array.isArray(clanRec.members) ? clanRec.members : [])
        .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
        .filter((m) => memberSlug(m) !== departingSlug);

    const roleOverrides: Record<string, string> = { ...(clanRec.roleOverrides ?? {}) };
    for (const key of Object.keys(roleOverrides)) {
        if (safeName(key) === departingSlug) delete roleOverrides[key];
        if (succession.kind === 'succeeded' && safeName(key) === succession.successorSlug) delete roleOverrides[key];
    }

    const founderName = succession.kind === 'succeeded'
        ? succession.nextFounderName
        : String(clanRec.founderName ?? '');

    return { members, roleOverrides, founderName };
}
