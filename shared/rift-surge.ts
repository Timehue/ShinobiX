/*
 * The rift surge: a world event for every village.
 *
 * The Hollow Gate breaks through at one place in the wild, and for a few hours
 * its mouth stands open there. A player who reaches it chooses which rift to go
 * down into. The rifts are the game's own (short Hollow Gate runs with a boss
 * at the end); the surge adds three things:
 *
 *   No waiting    The mouth is open whether or not a rift giver has work, and a
 *                 rift closed here starts no six-hour wait.
 *   The choice    The hardest rift in a player's reach closes most of the
 *                 mouth, the easier ones less, and one closed under its breach
 *                 condition closes more again.
 *   The stake     The mouth shuts only when players have closed enough between
 *                 them. If it shuts in time everyone who closed a rift is paid
 *                 for their part in full; if its time runs out, less.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_rift-surge.ts holds the row and pays, and
 * api/sector/rift-quest.ts takes a player's rift and reports it closed.
 */
import { CASTLE_SECTORS, CINDERHOLD_GATE_SECTOR, FESTIVAL_SECTOR, MAX_WILD_SECTOR, OUTSKIRTS_SECTORS } from './sector-geo.js';
import { merchantWalks } from './merchant-run.js';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** How long the mouth stands open. */
export const SURGE_OPEN_MS = 4 * 60 * 60_000;
/** How much closing the mouth needs, from everyone together. */
export const SURGE_NEEDED = 24;
/** What a rift closes: the hardest in the player's reach, the one below it, and any other. */
export const SURGE_RANK_POINTS = [4, 2, 1] as const;
/** On top, for keeping the rift's breach condition. */
export const SURGE_CONDITION_POINTS = 2;
/** A player's part is paid in full from this much closing. */
export const SURGE_FULL_POINTS = 8;
/** The share of the pay that is left when the mouth was not shut in time. */
export const SURGE_EXPIRED_SHARE = 0.4;
/** The full pay, in daily-login purses of Ryō for the player's level. The rifts pay their own reports as always. */
export const SURGE_RYO_LOGIN_PURSES = 1.5; // raised by half, owner ruling 2026-12-25
export const SURGE_RESOURCE_DRAWS = 5;
// End of the placeholders.

export type SurgeStatus = 'open' | 'shut' | 'expired' | 'stopped';
export type SurgePart = { points: number; rifts: number; kept: number };
export type SurgePaid = { ryo: number; items: Array<{ itemId: string; name: string; count: number }> };
export type RiftSurge = {
    version: 1; id: string; status: SurgeStatus; sector: number;
    startedAt: number; endsAt: number; endedAt: number | null;
    closed: number; needed: number;
    /** What each player has closed, by account slug. */
    parts: Record<string, SurgePart>;
    /** Runs already counted, so a report sent twice counts once. */
    runs: string[];
    paid: Record<string, SurgePaid>;
};

/** Open wild land a rift may stand on, that can be walked to. */
export const SURGE_SECTORS: readonly number[] = (() => {
    const shut = new Set<number>([...OUTSKIRTS_SECTORS, CINDERHOLD_GATE_SECTOR, ...CASTLE_SECTORS, FESTIVAL_SECTOR]);
    return Array.from({ length: MAX_WILD_SECTOR }, (_, n) => n + 1).filter((sector) => !shut.has(sector) && merchantWalks(sector));
})();

/** Open a mouth. Null when it cannot stand where it was asked for. `pick` is 0 to 1 and draws the sector when none is named. */
export function newRiftSurge(input: { id: string; now: number; pick: number; sector?: unknown; openMs?: unknown; needed?: unknown }): RiftSurge | null {
    const asked = Math.floor(Number(input.sector));
    const sector = input.sector == null ? SURGE_SECTORS[Math.min(SURGE_SECTORS.length - 1, Math.max(0, Math.floor(input.pick * SURGE_SECTORS.length)))]! : asked;
    if (!SURGE_SECTORS.includes(sector)) return null;
    const openMs = Number(input.openMs), needed = Math.floor(Number(input.needed));
    return {
        version: 1, id: input.id, status: 'open', sector, startedAt: input.now,
        endsAt: input.now + (openMs >= 60_000 && openMs <= 48 * 60 * 60_000 ? Math.floor(openMs) : SURGE_OPEN_MS), endedAt: null,
        closed: 0, needed: needed >= 1 && needed <= 500 ? needed : SURGE_NEEDED, parts: {}, runs: [], paid: {},
    };
}

/** The surge as it stands at `now`. Returns the same object when nothing changed. */
export function surgeTimedOut(surge: RiftSurge, now: number): RiftSurge {
    return surge.status === 'open' && now >= surge.endsAt ? { ...surge, status: 'expired', endedAt: surge.endsAt } : surge;
}

export type SurgeRift = { id: string; levelReq: number };
/** What each rift in a player's reach would close, before any condition. The hardest comes first. */
export function surgeRiftPoints(rifts: readonly SurgeRift[], level: number): Array<{ id: string; points: number }> {
    return rifts.filter((rift) => level >= rift.levelReq).sort((a, b) => b.levelReq - a.levelReq)
        .map((rift, rank) => ({ id: rift.id, points: SURGE_RANK_POINTS[Math.min(rank, SURGE_RANK_POINTS.length - 1)]! }));
}

/** A rift of this surge was closed. `run` is its Hollow Gate run. Returns the same object when it does not count. */
export function surgeRiftClosed(input: RiftSurge, slug: string, closed: { run: string; points: number; conditionKept: boolean }, now: number): RiftSurge {
    const surge = surgeTimedOut(input, now);
    const base = Math.floor(closed.points);
    if (surge.status !== 'open' || surge.runs.includes(closed.run) || !(base >= 1 && base <= SURGE_RANK_POINTS[0])) return surge;
    const points = base + (closed.conditionKept ? SURGE_CONDITION_POINTS : 0);
    const mine = surge.parts[slug] ?? { points: 0, rifts: 0, kept: 0 };
    const total = Math.min(surge.needed, surge.closed + points);
    return {
        ...surge, closed: total, runs: [...surge.runs, closed.run],
        parts: { ...surge.parts, [slug]: { points: mine.points + points, rifts: mine.rifts + 1, kept: mine.kept + (closed.conditionKept ? 1 : 0) } },
        ...(total >= surge.needed ? { status: 'shut' as const, endedAt: now } : {}),
    };
}

export const surgeOver = (surge: RiftSurge): boolean => surge.status === 'shut' || surge.status === 'expired';
/** A player's part of the full pay, 0 to 1, before how the surge ended. */
export const surgeShare = (surge: RiftSurge, slug: string): number => Math.min(1, (surge.parts[slug]?.points ?? 0) / SURGE_FULL_POINTS);
const endShare = (status: SurgeStatus): number => status === 'shut' ? 1 : status === 'expired' ? SURGE_EXPIRED_SHARE : 0;
/** The part actually paid now that the surge is over. */
export const surgePaidShare = (surge: RiftSurge, slug: string): number => surgeShare(surge, slug) * endShare(surge.status);
export function surgeReward(surge: RiftSurge, slug: string, fullRyo: number): { ryo: number; draws: number } {
    const share = surgePaidShare(surge, slug);
    return share > 0 ? { ryo: Math.max(1, Math.round(fullRyo * share)), draws: Math.max(1, Math.round(SURGE_RESOURCE_DRAWS * share)) } : { ryo: 0, draws: 0 };
}

/** How the mouth looks as it closes, for the dialog. */
export function surgeMouthText(surge: Pick<RiftSurge, 'closed' | 'needed'>): string {
    const done = surge.closed / Math.max(1, surge.needed);
    if (done >= 0.75) return 'The mouth has pulled in to the width of a doorway, and the ground around it has gone quiet.';
    if (done >= 0.4) return 'The edges are drawing in. The grass closest to the mouth has stopped leaning toward it.';
    if (done > 0) return 'One edge has begun to knit, but the rest still tears a little wider with every gust.';
    return 'The mouth is wide open. Loose stones roll toward it on level ground.';
}

export type RiftSurgeView = {
    id: string; status: SurgeStatus; sector: number; leftMs: number; closed: number; needed: number;
    players: number; mouth: string;
    me: SurgePart & { here: boolean; share: number; ryoIfShut: number; ryoIfExpired: number };
    paid: SurgePaid | null;
};
export function riftSurgeView(input: RiftSurge, ctx: { slug: string; here: boolean; fullRyo: number }, now: number): RiftSurgeView {
    const surge = surgeTimedOut(input, now), mine = surge.parts[ctx.slug] ?? { points: 0, rifts: 0, kept: 0 };
    const pay = (status: SurgeStatus) => surgeReward({ ...surge, status }, ctx.slug, ctx.fullRyo).ryo;
    return {
        id: surge.id, status: surge.status, sector: surge.sector, leftMs: surge.status === 'open' ? Math.max(0, surge.endsAt - now) : 0,
        closed: surge.closed, needed: surge.needed, players: Object.keys(surge.parts).length, mouth: surgeMouthText(surge),
        me: { ...mine, here: ctx.here, share: surgeShare(surge, ctx.slug), ryoIfShut: pay('shut'), ryoIfExpired: pay('expired') },
        paid: surge.paid[ctx.slug] ?? null,
    };
}
