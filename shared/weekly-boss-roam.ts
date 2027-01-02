/** One deterministic road walk for the atlas, sector actors and server admission.
 * Each hop uses the spawn's original clock, including after reconnects. */
import { SECTOR_POINTS, sectorExits } from "./sector-links.js";
import { CINDERHOLD_SECTORS, isPlayableWildSector } from "./sector-geo.js";

// ~13 min per sector hop. Long enough to travel and intercept the boss; short
// enough that camping one sector doesn't work. The next hop is always telegraphed.
export const WEEKLY_BOSS_HOP_INTERVAL_MS = 13 * 60 * 1000;

// How many recent sectors to expose as the visible trail (where it came from).
export const WEEKLY_BOSS_TRAIL_LEN = 4;

// The boss roams playable world boards. Sunscar (54) and Death's Gate (99)
// are excluded because neither has a standard field encounter board, and
// Cinderhold's land (67-74) because it is the NPC village's home.
const roams = (id: number) => isPlayableWildSector(id) && !CINDERHOLD_SECTORS.includes(id);
const ROAM_SECTOR_IDS: readonly number[] = SECTOR_POINTS
    .filter((p) => roams(p.id))
    .map((p) => p.id);

export type WeeklyBossRoamInput = {
    weekKey: string;
    startedAt: number;
    expiresAt?: number;
};

export type WeeklyBossRoamState = {
    /** false before the boss has started or once it has despawned/expired. */
    active: boolean;
    /** Playable wild sector the boss is in right now. */
    currentSector: number;
    /** The telegraphed next hop (a neighbour of currentSector). */
    nextSector: number;
    /** Recent sectors, oldest → newest, EXCLUDING the current one. */
    trail: number[];
    /** How many hops have elapsed since spawn. */
    hopIndex: number;
    /** Milliseconds until the boss hops to nextSector. */
    nextHopInMs: number;
    /** The hop interval used (echoed for the countdown UI). */
    hopIntervalMs: number;
};

// FNV-1a — identical algorithm to lib/weekly-boss.ts `seededHash`, so the roam
// seed is derived from the same weekKey and stays consistent across clients.
function fnv1a(input: string): number {
    let hash = 2166136261;
    for (let i = 0; i < input.length; i += 1) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

// A well-mixed per-hop value so each hop's neighbour choice is deterministic and
// evenly distributed (a cheap integer hash of seed⊕hop).
function hopRand(seed: number, hop: number): number {
    let h = (seed ^ Math.imul(hop + 1, 2654435761)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// Follow the same exits the player can take. Stable ordering keeps previews
// and the subsequent hop identical even when exit placement changes.
const NEIGHBORS: ReadonlyMap<number, readonly number[]> = new Map(
    ROAM_SECTOR_IDS.map(id => [
        id,
        [...new Set(sectorExits(id).map(exit => exit.destinationSector).filter(roams))].sort((a, b) => a - b),
    ]),
);

export function roamNeighbors(sector: number): readonly number[] {
    return NEIGHBORS.get(sector) ?? [];
}

// The sector the boss started in (hop 0), seeded off the week.
function startSector(seed: number): number {
    return ROAM_SECTOR_IDS[seed % ROAM_SECTOR_IDS.length];
}

// Walk the connected path from the start sector through `hop` steps. O(hop) — but
// hop is tiny over a 72h window (72h / 13min ≈ 332). Returns path[0..hop].
function roamPath(seed: number, hop: number): number[] {
    const path: number[] = [startSector(seed)];
    for (let i = 1; i <= hop; i += 1) {
        const prev = path[i - 1];
        const neighbors = NEIGHBORS.get(prev) ?? [prev];
        // Prefer not to immediately backtrack to the sector we just left, so the
        // path reads as forward travel rather than bouncing between two sectors.
        const cameFrom = i >= 2 ? path[i - 2] : -1;
        const forward = neighbors.filter((n) => n !== cameFrom);
        const pool = forward.length ? forward : neighbors;
        path.push(pool[hopRand(seed, i) % pool.length]);
    }
    return path;
}

/**
 * Where is the roaming weekly boss right now?
 *
 * @param boss  the live weekly-boss state (needs weekKey + startedAt; expiresAt
 *              optional) — or null/undefined when no boss is spawned.
 * @param now   wall-clock ms on the SERVER's clock (pass serverNow(); injected for testability).
 * @returns     the derived roam state, or null when there is no boss to place.
 */
export function weeklyBossRoamState(
    boss: WeeklyBossRoamInput | null | undefined,
    now: number,
    hopIntervalMs: number = WEEKLY_BOSS_HOP_INTERVAL_MS,
): WeeklyBossRoamState | null {
    if (!boss || !boss.weekKey || !Number.isFinite(boss.startedAt) || !Number.isFinite(now)) return null;
    const expiresAt = boss.expiresAt ?? boss.startedAt + 72 * 60 * 60 * 1000;
    if (!Number.isFinite(expiresAt)) return null;
    const interval = Number.isFinite(hopIntervalMs) && hopIntervalMs >= 1 ? hopIntervalMs : WEEKLY_BOSS_HOP_INTERVAL_MS;
    const started = now >= boss.startedAt;
    const expired = now >= expiresAt;
    // The last occupied sector belongs to the instant before despawn. Never
    // trace a route for the weeks that may pass before another boss appears.
    const elapsed = Math.max(0, Math.min(now, expiresAt - 1) - boss.startedAt);
    const hop = Math.floor(elapsed / interval);
    const seed = fnv1a("wbroam:" + boss.weekKey);
    const path = roamPath(seed, hop + 1); // +1 so path[hop+1] (nextSector) exists
    const trailStart = Math.max(0, hop - WEEKLY_BOSS_TRAIL_LEN);
    const currentSector = path[hop];
    return {
        active: started && !expired,
        currentSector,
        nextSector: path[hop + 1],
        // Recent sectors before the current one. Filter out the current sector:
        // the walk can loop back onto a sector it passed a few hops ago, and it
        // shouldn't render as both "here" and "recently visited".
        trail: path.slice(trailStart, hop).filter((s) => s !== currentSector),
        hopIndex: hop,
        nextHopInMs: started && !expired ? interval - (elapsed % interval) : 0,
        hopIntervalMs: interval,
    };
}
