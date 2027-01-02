import { randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { readKvProjection } from '../_storage-projection.js';
import { clanBareSlug, clanRecordKey, safeName } from '../_utils.js';
import { SaveDebitRefusal, runSaveDebitSaga } from '../_save-debit-saga.js';
import { parseSettlementRequestId } from '../_settlement-receipts.js';
import { applyTreasuryDonation } from '../_treasury-donate.js';
import { clanLeadershipRole } from './_leadership.js';
import { cleanClanBlade, clanBladeView, clanSecondBladeAllowed } from './_clan-blade.js';
import { readClanRival, RIVAL_WINDOW_MS } from './_clan-rival.js';
import { clanBoostKey, type ClanBoost } from './_clan-boost.js';
import { getFloor, TAILED_BEAST_FLOOR_BASE } from '../towers/_floor-catalog.js';
import { beastSealView } from '../../shared/beast-seal.js';
import { TAILED_BEASTS } from '../../shared/tailed-beasts.js';
import { CLAN_SPIRIT_ART_PAINTED } from '../../shared/clan-spirit-art.js';
import { CLAN_JUTSU_ID } from '../../shared/clan-jutsu.js';
import { CLAN_SPIRIT_SCROLL_ID } from '../../shared/clan-spirits.js';
import {
    ACTIVE_WINDOW_MS, CLAN_OBJECTIVES, CLAN_OBJECTIVE_IDS, MAX_DONATION_PER_ACTION, RARE_DONATION_IDS,
    clanObjectiveBarSize, clanObjectiveMemberCap, clanObjectiveTier, donationPoints, isClanObjectiveId, isObjectiveDonationItem,
    type ClanObjectiveDef, type ClanObjectiveId, type ClanObjectiveMemberPoints, type ClanObjectiveRun, type ClanObjectiveView,
} from '../../shared/clan-objectives.js';

/*
 * Clan Objectives storage (docs/clan-objectives-plan.md).
 *
 *   clan-objective:<clanSlug>               → the clan's live run (one at a time)
 *   clan-objective-pts:<runId>:<memberSlug> → one member's points on that run
 *
 * Points live in a row per member, not on the clan record: activities settle
 * many times a minute across a clan, and each credit locks only the crediting
 * member's own row. A bar's total is the sum over the CURRENT roster, so a
 * member who leaves stops counting and a run id never carries to another clan.
 */

/*
 * Lifetimes. A run lives at most RUN_LIFETIME_MS from the day it was picked
 * (a won run only WON_RUN_KEEP_MS past its win, so the card does not sit on
 * "won" forever). A points row lives OBJECTIVE_POINTS_TTL_SEC from its last
 * credit, which is always after the run started, so a member's points always
 * outlive the run they count for and never expire under a live run.
 */
export const RUN_LIFETIME_MS = 40 * 24 * 60 * 60 * 1000;
export const WON_RUN_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const OBJECTIVE_POINTS_TTL_SEC = 45 * 24 * 60 * 60;
export const clanObjectiveKey = (clan: string) => `clan-objective:${clanBareSlug(clan)}`;

/** When a run's row expires: its lifetime from the pick, or a week after a win. */
export function runExpiresAt(run: Pick<ClanObjectiveRun, 'startedAt' | 'status' | 'wonAt'>, now: number): number {
    const lifetimeEnd = (Number(run.startedAt) || now) + RUN_LIFETIME_MS;
    return run.status === 'won' ? Math.min(lifetimeEnd, (Number(run.wonAt) || now) + WON_RUN_KEEP_MS) : lifetimeEnd;
}

/** Write the clan's run row with the TTL its state allows. Callers hold the run's lock. */
export async function writeClanObjectiveRun(run: ClanObjectiveRun, now: number): Promise<void> {
    const ex = Math.max(60, Math.ceil((runExpiresAt(run, now) - now) / 1000));
    await kv.set(clanObjectiveKey(run.clan), run, { ex });
}
export const clanObjectivePointsKey = (runId: string, member: string) => `clan-objective-pts:${runId}:${safeName(member)}`;

type ClanRecord = Record<string, unknown> & { name?: unknown; level?: unknown; members?: unknown; hallTier?: unknown };

export function rosterSlugs(record: ClanRecord | null | undefined): string[] {
    const members = Array.isArray(record?.members) ? record!.members as unknown[] : [];
    return [...new Set(members.map((entry) => safeName(String(typeof entry === 'string' ? entry
        : (entry as { name?: unknown } | null)?.name ?? ''))).filter(Boolean))];
}

/** A roster member who counts for the objective, with the save fields the callers need. */
export type EligibleMember = { slug: string; saveAt: number; level: number };

/**
 * The roster members who count for the objective: not permanently banned
 * (`mod:ban:<slug>` with `permanent`, api/admin/moderation.ts; a banned player
 * stays on the roster by owner ruling 2026-11-04) and not a "ghost" whose own
 * save names another clan (api/clan/_succession.ts resolveEligibleClanSuccession).
 * A member whose save shows no clan still counts: an accepted join reaches the
 * save only when they next open the Clan Hall. Two bounded reads for a roster
 * of at most ~50: one mget of ban rows, one projected read of the saves.
 */
export async function eligibleRoster(record: ClanRecord | null | undefined): Promise<EligibleMember[]> {
    const roster = rosterSlugs(record);
    if (!roster.length) return [];
    const own = clanBareSlug(String(record?.name ?? ''));
    const [bans, rows] = await Promise.all([
        kv.mget<({ permanent?: unknown } | null)[]>(...roster.map((slug) => `mod:ban:${slug}`)),
        readKvProjection(kv, roster.map((slug) => `save:${slug}`), {
            clan: ['character', 'clan'], saveAt: ['_saveAt'], level: ['character', 'level'],
        }),
    ]);
    const out: EligibleMember[] = [];
    roster.forEach((slug, index) => {
        if (bans[index]?.permanent) return;
        const row = rows[index] as { clan?: unknown; saveAt?: unknown; level?: unknown } | null | undefined;
        const home = clanBareSlug(String(row?.clan ?? ''));
        if (home && own && home !== own) return;
        out.push({ slug, saveAt: Number(row?.saveAt ?? 0) || 0, level: Number(row?.level ?? 0) || 0 });
    });
    return out;
}

export async function eligibleRosterSlugs(record: ClanRecord | null | undefined): Promise<string[]> {
    return (await eligibleRoster(record)).map((member) => member.slug);
}

/** Each roster member's display name, keyed by account slug. */
export function rosterDisplayNames(record: ClanRecord | null | undefined): Record<string, string> {
    const members = Array.isArray(record?.members) ? record!.members as unknown[] : [];
    const out: Record<string, string> = {};
    for (const entry of members) {
        const display = String(typeof entry === 'string' ? entry : (entry as { name?: unknown } | null)?.name ?? '').trim();
        const slug = safeName(display);
        if (slug && display && !Object.prototype.hasOwnProperty.call(out, slug)) out[slug] = display.slice(0, 40);
    }
    return out;
}

// The hall tier rules live in shared/clan-hall-tier.ts, so the Clan Boss
// rotation reads the same hall; re-exported here for existing callers.
import { HALL_TIER_LEVELS, HALL_TIER_NAMES, hallTierIndex, storedHallTier } from '../../shared/clan-hall-tier.js';
export { hallTierIndex, storedHallTier };

/**
 * An objective the clan cannot pick yet: its hall is too small, (Claim New
 * Ground) the next tier is not open, or (Avenge the Clan) no rival beat it lately.
 */
export function objectiveLocked(def: ClanObjectiveDef, record: ClanRecord | null | undefined, rival: string | null = null): boolean {
    return objectiveLockReason(def, record, rival) !== null;
}

/** Why the clan cannot pick this objective yet, as one sentence for the player, or null when it can. */
export function objectiveLockReason(def: ClanObjectiveDef, record: ClanRecord | null | undefined, rival: string | null = null): string | null {
    const tier = storedHallTier(record);
    if (def.hallTier > tier) {
        // Name the hall it needs and the way there: each Claim New Ground win
        // moves the hall up one tier, once the clan's level allows it (ruling D1).
        return `Needs the ${HALL_TIER_NAMES[def.hallTier]} (clan level ${HALL_TIER_LEVELS[def.hallTier]}). Each Claim New Ground win moves the hall up one tier.`;
    }
    if (def.unlock === 'next-hall-tier' && hallTierIndex(record?.level) <= tier) {
        const next = tier + 1;
        return next >= HALL_TIER_NAMES.length
            ? `Your clan already holds the ${HALL_TIER_NAMES[HALL_TIER_NAMES.length - 1]}, the highest hall.`
            : `Claim New Ground opens at clan level ${HALL_TIER_LEVELS[next]}, when the ${HALL_TIER_NAMES[next]} can be built.`;
    }
    if (def.unlock === 'rival' && !rival) {
        return 'Avenge the Clan opens after another clan beats yours in a clan war or takes your land.';
    }
    // Seal a Tailed Beast needs a beast to fight. The floors registered with the
    // beasts' painted art (owner ruling 2026-12-02); this guards their removal.
    if (def.unlock === 'beast' && !getFloor(TAILED_BEAST_FLOOR_BASE)) return 'The tailed beasts have not been sighted yet.';
    // The Summoning Contract opens with the spirits' painted art (owner ruling
    // 2026-12-03), so no clan wins spirits that would fight without bodies.
    if (def.unlock === 'spirits' && !CLAN_SPIRIT_ART_PAINTED) return 'The Summoning Contract opens when the clan spirits arrive.';
    return null;
}

export { RIVAL_WINDOW_MS };
/** The clan that most recently beat this one in a clan war or took its land, within the window. */
export async function latestRival(clan: string, now: number): Promise<string | null> {
    return readClanRival(clan, now);
}

/** Stamp the level's tier on every clan record that has none. Returns how many it stamped. */
export async function stampClanHallTiers(): Promise<number> {
    let stamped = 0;
    for (const key of await kv.keys('save:clan-*')) {
        const peek = await kv.get<ClanRecord>(key);
        if (!peek || typeof peek !== 'object' || Number.isInteger(Number(peek.hallTier)) && peek.hallTier !== undefined && peek.hallTier !== null) continue;
        await withKvLock(key, async () => {
            const current = await kv.get<ClanRecord>(key);
            if (!current || (current.hallTier !== undefined && current.hallTier !== null)) return;
            if (await kv.compareSet(key, current, { ...current, hallTier: hallTierIndex(current.level) })) stamped += 1;
        }, { failClosed: true });
    }
    return stamped;
}

/**
 * A won run whose members are not all paid yet. Runs won before the payout
 * was sealed on the run carry no `payout` and count as paid.
 */
export function runPayoutPending(run: ClanObjectiveRun | null | undefined): boolean {
    return !!run && run.status === 'won' && !!run.payout && !run.payout.paidAt;
}

export function cleanRun(value: unknown): ClanObjectiveRun | null {
    const run = value as ClanObjectiveRun | null;
    if (!run || typeof run !== 'object' || typeof run.runId !== 'string' || !isClanObjectiveId(run.objectiveId)) return null;
    return run;
}

// A short in-process cache: every activity credit reads the clan's run, and a
// run changes only when leadership picks or the finale is won (both evict).
const RUN_CACHE_MS = 10_000;
const runCache = new Map<string, { at: number; run: ClanObjectiveRun | null }>();
export function evictClanObjectiveCache(clan?: string): void {
    if (clan === undefined) runCache.clear();
    else runCache.delete(clanBareSlug(clan));
}

export async function loadClanObjectiveRun(clan: string, opts: { fresh?: boolean; now?: number } = {}): Promise<ClanObjectiveRun | null> {
    const slug = clanBareSlug(clan);
    if (!slug) return null;
    const now = opts.now ?? Date.now();
    const cached = runCache.get(slug);
    if (!opts.fresh && cached && now - cached.at < RUN_CACHE_MS) return cached.run;
    const run = cleanRun(await kv.get(clanObjectiveKey(slug)));
    runCache.set(slug, { at: now, run });
    return run;
}

export function cleanPoints(value: unknown, runId: string): ClanObjectiveMemberPoints | null {
    const row = value as ClanObjectiveMemberPoints | null;
    if (!row || typeof row !== 'object' || row.runId !== runId || !Array.isArray(row.bars)) return null;
    const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
    return {
        runId, clan: String(row.clan ?? ''),
        bars: [n(row.bars[0]), n(row.bars[1]), n(row.bars[2])],
        seen: Array.isArray(row.seen) ? row.seen.filter((id): id is string => typeof id === 'string') : [],
        daily: row.daily && typeof row.daily === 'object' ? row.daily : {},
        updatedAt: n(row.updatedAt),
    };
}

/** The donate saga's credit (api/_save-debit-kinds.ts): pure, clamps to the member cap. */
export function applyObjectiveDonation(
    row: unknown,
    plan: { runId: string; clan: string; points: number; barIndexes: number[]; memberCap: number },
    now: number,
): ClanObjectiveMemberPoints {
    const current = cleanPoints(row, plan.runId) ?? newPointsRow(plan.runId, plan.clan, now);
    for (const index of plan.barIndexes) {
        if (index < 0 || index > 2) continue;
        current.bars[index] = Math.min(plan.memberCap, current.bars[index]! + Math.max(0, Math.floor(plan.points)));
    }
    current.updatedAt = now;
    // Keep fields this module does not own: the donate saga's settlementReceipts
    // live on this row and prove each donation was credited exactly once.
    return withOtherFields(row, current);
}

export function newPointsRow(runId: string, clan: string, now: number): ClanObjectiveMemberPoints {
    return { runId, clan, bars: [0, 0, 0], seen: [], daily: {}, updatedAt: now };
}

/** The stored row's other fields (saga receipts) with the points fields replaced. */
export function withOtherFields(stored: unknown, points: ClanObjectiveMemberPoints): ClanObjectiveMemberPoints {
    const base = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as Record<string, unknown> : {};
    return { ...base, ...points } as ClanObjectiveMemberPoints;
}

/** Every current member's points on `run`, roster order. */
export async function loadRunPoints(run: ClanObjectiveRun, roster: string[]): Promise<Array<{ name: string; bars: [number, number, number] }>> {
    if (!roster.length) return [];
    const rows = await kv.mget<unknown[]>(...roster.map((name) => clanObjectivePointsKey(run.runId, name)));
    return roster.map((name, index) => ({ name, bars: cleanPoints(rows[index], run.runId)?.bars ?? [0, 0, 0] }));
}

export function barTotals(run: ClanObjectiveRun, points: Array<{ bars: [number, number, number] }>): [number, number, number] {
    const totals: [number, number, number] = [0, 0, 0];
    for (const row of points) for (let i = 0; i < 3; i++) totals[i] += Math.min(run.memberCap, row.bars[i]);
    return [Math.min(run.barSize, totals[0]), Math.min(run.barSize, totals[1]), Math.min(run.barSize, totals[2])];
}

export function runBarsFull(run: ClanObjectiveRun, totals: readonly number[]): boolean {
    return totals.every((total) => total >= run.barSize);
}

export async function membership(playerName: string): Promise<{ name: string; clan: string; key: string; record: ClanRecord }> {
    const name = safeName(playerName);
    const [row] = await readKvProjection(kv, [`save:${name}`], { clan: ['character', 'clan'] });
    const clan = String(row?.clan ?? '').trim();
    const key = clan ? clanRecordKey(clan) : '';
    const record = key ? await kv.get<ClanRecord>(key) : null;
    if (!record || !rosterSlugs(record).includes(name) || clanBareSlug(String(record.name ?? '')) !== clanBareSlug(clan)) {
        throw new SaveDebitRefusal(403, 'Join a clan to work on its objectives.');
    }
    return { name, clan: String(record.name), key, record };
}

/** Eligible members who played in the window before `now` (each save's own `_saveAt`). */
export function activeMemberCount(members: EligibleMember[], now: number): number {
    return members.filter(({ saveAt }) => Number.isFinite(saveAt) && saveAt > now - ACTIVE_WINDOW_MS && saveAt <= now + 60_000).length;
}

const SCROLL_NAMES: Record<string, string> = { [CLAN_JUTSU_ID]: 'Forbidden Scroll', [CLAN_SPIRIT_SCROLL_ID]: 'Summoning Contract' };

/** The caller's clan scrolls that are live and still have uses left. */
async function scrollsView(name: string, now: number): Promise<ClanObjectiveView['scrolls']> {
    try {
        // Loaded lazily: the scroll module pulls in the fight sealers.
        const { clanScrollStatus } = await import('./_clan-jutsu.js');
        const status = await clanScrollStatus(name, now);
        const until: Record<string, number | null> = { [CLAN_JUTSU_ID]: status.until, [CLAN_SPIRIT_SCROLL_ID]: status.contractUntil };
        return Object.entries(status.uses).flatMap(([id, usesLeft]) => {
            const ends = until[id];
            if (!ends || ends <= now || usesLeft <= 0) return [];
            return [{ id, name: SCROLL_NAMES[id] ?? id, until: ends, usesLeft, worn: status.worn === id }];
        });
    } catch {
        return [];
    }
}

/** The trophy wall, newest first, as the payout writes it (api/clan/_objective-payout.ts). */
export function trophiesView(record: ClanRecord | null | undefined): ClanObjectiveView['trophies'] {
    const stored = Array.isArray(record?.trophies) ? record!.trophies as Array<Record<string, unknown> | null> : [];
    return stored.flatMap((trophy) => {
        if (!trophy || typeof trophy !== 'object') return [];
        const at = Number(trophy.at) || 0;
        const rival = String(trophy.clan ?? '').trim();
        if (trophy.kind === 'rival-banner' && rival) return [{ label: `${rival}'s banner`, at }];
        return [];
    });
}

/** The clan's live clan-only boost; when both run, the one that ends last. */
export async function boostView(clan: string, now: number): Promise<ClanObjectiveView['boost']> {
    const row = await kv.get<Record<string, ClanBoost>>(clanBoostKey(clan)).catch(() => null);
    let best: NonNullable<ClanObjectiveView['boost']> | null = null;
    for (const kind of ['growth', 'training'] as const) {
        const boost = row?.[kind];
        const until = Number(boost?.until) || 0;
        const mult = Number(boost?.multiplier) || 0;
        if (until > now && mult > 1 && (!best || until > best.until)) best = { kind, mult, until };
    }
    return best;
}

export async function clanObjectiveView(playerName: string, now = Date.now()): Promise<ClanObjectiveView> {
    const { name, clan, record } = await membership(playerName);
    // A finale whose fight is gone or over, or whose win was sealed but never
    // recorded, is finished before the card is built (never throws).
    const { finaleView, healStaleClanFinale } = await import('./_objective-finale.js');
    await healStaleClanFinale(clan, now);
    const [run, rival, members, scrolls, boost] = await Promise.all([
        loadClanObjectiveRun(clan, { fresh: true, now }), latestRival(clan, now), eligibleRoster(record),
        scrollsView(name, now), boostView(clan, now),
    ]);
    const roster = members.map((member) => member.slug);
    const board = CLAN_OBJECTIVE_IDS.map((id) => {
        const def = CLAN_OBJECTIVES[id];
        // The rival is named on its card, so members know who the clan is going after.
        const tagline = def.unlock === 'rival' && rival ? `${def.tagline} Target: ${rival}.` : def.tagline;
        const lockReason = objectiveLockReason(def, record, rival);
        return { id, name: def.name, tagline, payoffText: def.payoffText, locked: lockReason !== null, ...(lockReason ? { lockReason } : {}) };
    });
    const role = clanLeadershipRole(record, name);
    const canPick = !!role;
    const names = rosterDisplayNames(record);
    const blade = clanBladeView(cleanClanBlade(record.clanBlade), now);
    // An Iron Sovereigns clan's second blade; under another banner it shows as resting.
    const blade2 = clanBladeView(cleanClanBlade(record.clanBlade2), now, 2, !clanSecondBladeAllowed(record));
    const beast = beastSealView(record.beastSeal, (id) => TAILED_BEASTS.find((b) => b.id === id)?.name, now);
    const bladeFields = { ...(blade ? { blade, canStyleBlade: role === 'founder' || role === 'leader' } : {}), ...(blade2 ? { blade2 } : {}), ...(beast ? { beast } : {}) };
    const extras = { scrolls, trophies: trophiesView(record), boost };
    if (!run) return { serverNow: now, clan, canPick, names, ...bladeFields, ...extras, run: null, finale: null, board };

    const def = CLAN_OBJECTIVES[run.objectiveId];
    const [points, finale] = await Promise.all([
        loadRunPoints(run, roster),
        finaleView(clan, run, name, now, roster),
    ]);
    const totals = barTotals(run, points);
    const scored = points
        .map((row) => ({ name: row.name, points: row.bars.reduce((sum, bar) => sum + Math.min(run.memberCap, bar), 0) }))
        .filter((row) => row.points > 0)
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    const mineRow = points.find((row) => row.name === name);
    const meIndex = scored.findIndex((row) => row.name === name);
    // A won run names what it paid the caller, from the receipt on their save,
    // so a member who was offline at the finale still sees their share.
    let myReward: NonNullable<ClanObjectiveView['run']>['myReward'] = null;
    if (run.status === 'won') {
        const { readMemberPayout } = await import('./_objective-payout.js');
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${name}`).catch(() => null);
        myReward = readMemberPayout(save?.character, run.runId, name);
    }
    return {
        serverNow: now, clan, canPick, names, ...bladeFields, ...extras, board, finale,
        run: {
            ...run,
            name: def.name, tagline: def.tagline, payoffText: def.payoffText,
            finaleText: `${def.finale.name}. ${def.finale.description}`,
            takesDonations: def.bars.some((bar) => bar.activities.includes('donateCommon') || bar.activities.includes('donateRare')),
            bars: def.bars.map((bar, index) => ({
                key: bar.key, label: bar.label, hint: bar.hint, total: totals[index]!, size: run.barSize,
                mine: Math.min(run.memberCap, mineRow?.bars[index] ?? 0),
            })),
            contributors: scored.slice(0, 10).map((row) => ({ ...row, tier: clanObjectiveTier(row.points)?.id ?? null })),
            me: meIndex >= 0 ? { name, points: scored[meIndex]!.points, rank: meIndex + 1 } : null,
            finaleOpen: run.status !== 'won' && runBarsFull(run, totals),
            ...(run.status === 'won' ? { myReward } : {}),
        },
    };
}

/**
 * Leadership picks (or switches to) an objective. Switching clears the old
 * bars: a new run id starts every member at zero. Picking the objective that
 * is already running is a no-op, so a retried pick never wipes progress.
 */
export async function pickClanObjective(playerName: string, objectiveId: unknown, now = Date.now()): Promise<ClanObjectiveView> {
    if (!isClanObjectiveId(objectiveId)) throw new SaveDebitRefusal(400, 'Choose an objective from the board.');
    const { name, clan, record } = await membership(playerName);
    if (!clanLeadershipRole(record, name)) throw new SaveDebitRefusal(403, 'Only the clan leader or an officer can pick the objective.');
    const def = CLAN_OBJECTIVES[objectiveId as ClanObjectiveId];
    const rival = def.unlock === 'rival' ? await latestRival(clan, now) : null;
    const lockReason = objectiveLockReason(def, record, rival);
    if (lockReason) throw new SaveDebitRefusal(403, lockReason);
    const counted = activeMemberCount(await eligibleRoster(record), now);
    // A finale whose fight is gone or over never holds the board: settle it
    // (a won fight pays) or drop the run back to filling before switching.
    const { healStaleClanFinale } = await import('./_objective-finale.js');
    await healStaleClanFinale(clan, now).catch(() => undefined);
    const key = clanObjectiveKey(clan);
    let picked: ClanObjectiveRun | null = null;
    await withKvLock(key, async () => {
        const current = cleanRun(await kv.get(key));
        if (current && current.objectiveId === objectiveId && current.status !== 'won') return;
        if (current && current.status === 'finale') throw new SaveDebitRefusal(409, 'The finale is under way. Finish it before switching objectives.');
        // The heal above retried the payout; a share still unpaid keeps the run.
        if (runPayoutPending(current)) throw new SaveDebitRefusal(409, 'The last objective’s rewards are still being paid. Try again in a minute.');
        const barSize = clanObjectiveBarSize(counted);
        const run: ClanObjectiveRun = {
            runId: `cobj-${randomUUID().replace(/-/g, '')}`,
            objectiveId: objectiveId as ClanObjectiveId,
            clan, startedAt: now, pickedBy: name,
            countedMembers: Math.max(1, counted), barSize, memberCap: clanObjectiveMemberCap(barSize),
            status: 'filling',
            ...(rival ? { rival } : {}),
        };
        await writeClanObjectiveRun(run, now);
        picked = run;
    }, { failClosed: true });
    evictClanObjectiveCache(clan);
    // Avenge the Clan against a clan that took coast land opens the rematch depots there. Never throws.
    const opened = picked as ClanObjectiveRun | null;
    if (opened?.rival) {
        const { openCoastRematchForRun } = await import('../coast/_rematch.js');
        await openCoastRematchForRun(opened, now);
    }
    return clanObjectiveView(name, now);
}

/**
 * Donate gathered materials to the live objective. The items are consumed
 * through the save-debit saga, so a retry with the same request id finishes
 * the credit and never takes the items twice.
 */
export async function donateToClanObjective(playerName: string, input: Record<string, unknown>, now = Date.now()): Promise<Record<string, unknown>> {
    const requestId = parseSettlementRequestId(input.requestId);
    const itemId = String(input.itemId ?? '');
    const count = Number(input.count);
    if (!requestId || !isObjectiveDonationItem(itemId) || !Number.isSafeInteger(count) || count < 1 || count > MAX_DONATION_PER_ACTION) {
        throw new SaveDebitRefusal(400, `Donate 1–${MAX_DONATION_PER_ACTION} gathered materials, and keep the request id for a retry.`);
    }
    const points = donationPoints(itemId, count);
    if (points < 1) throw new SaveDebitRefusal(400, 'Common materials count 1 point for every 2. Donate at least 2.');
    const { name, clan } = await membership(playerName);
    const run = await loadClanObjectiveRun(clan, { fresh: true, now });
    if (!run || run.status !== 'filling') throw new SaveDebitRefusal(409, 'Your clan has no objective taking donations right now.');
    const activity = (RARE_DONATION_IDS as readonly string[]).includes(itemId) ? 'donateRare' : 'donateCommon';
    const barIndexes = CLAN_OBJECTIVES[run.objectiveId].bars.flatMap((bar, index) => bar.activities.includes(activity) ? [index] : []);
    if (!barIndexes.length) throw new SaveDebitRefusal(409, 'This objective does not take donations.');
    const sharedKey = clanObjectivePointsKey(run.runId, name);
    // The saga credits an existing row (it refuses a missing target).
    await kv.set(sharedKey, newPointsRow(run.runId, clan, now), { ex: OBJECTIVE_POINTS_TTL_SEC, nx: true });
    // Loaded here: the saga registry imports this module for its credit step.
    const { CLAN_OBJECTIVE_DONATE_SAGA } = await import('../_save-debit-kinds.js');
    const settled = await runSaveDebitSaga({
        definition: CLAN_OBJECTIVE_DONATE_SAGA, playerName: name, requestId,
        identity: { runId: run.runId, itemId, count }, sharedKey, resource: `item:${itemId}`, amount: count,
        meta: { clan, runId: run.runId, objective: run.objectiveId },
        decide: ({ character, shared }) => {
            if (clanBareSlug(String(character.clan ?? '')) !== clanBareSlug(clan)) return { ok: false, status: 403, error: 'Your clan membership changed before donating.' };
            const row = cleanPoints(shared, run.runId);
            if (barIndexes.every((index) => (row?.bars[index] ?? 0) >= run.memberCap)) {
                return { ok: false, status: 409, error: 'You have already added your full share to these bars.' };
            }
            const spent = applyTreasuryDonation({}, character, { kind: 'item', itemId, count }, { allowedCurrencies: [], currencyCaps: {}, itemCountCap: MAX_DONATION_PER_ACTION });
            if (!spent.ok) return spent;
            return { ok: true, character: spent.nextDonorChar, plan: { runId: run.runId, clan, itemId, count, points, barIndexes, memberCap: run.memberCap }, result: {} };
        },
        messages: {
            pending: 'Your materials are recorded. Retry the same donation to finish adding the points.',
            refunded: 'The objective could not save. Your materials were returned; donate again when ready.',
        },
    });
    return { view: await clanObjectiveView(name, now), character: settled.character, _saveVersion: settled._saveVersion };
}
