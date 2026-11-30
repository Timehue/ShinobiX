/*
 * Sector Contracts — the day's posted work, and the reason to pick THIS sector.
 *
 * A handful of wild sectors carry a contract each UTC day: gather there enough
 * times and the sector pays a bounty on top of what the ground itself gives.
 * The point is direction, not income — the shared pool already says where the
 * ground is still rich (lib/sector-richness), and this says where it is worth
 * extra today, so "which sector" becomes a question with an answer.
 *
 * DETERMINISTIC BY DESIGN. Which sectors are posted, what they ask, and what
 * they pay are all derived from (sector, UTC day) by pure hash — no storage, no
 * round trip, and no way for a client to choose its own contract. Client and
 * server import THIS module and independently agree. Only progress and the
 * claim are server-owned state (api/_sector-contracts.ts), because those are
 * the parts a client could otherwise lie about.
 *
 * Rewards rule (docs + owner ruling): a contract is a MISSION, so it may pay.
 * The payout is recomputed here at claim time from the sealed day and sector —
 * never read from the request body.
 */
import { PLAYABLE_WILD_SECTOR_IDS, isPlayableWildSector, sectorRewardTier } from "./sector-geo.js";
import { isWorldNight, worldNightWindowLabel } from "./world-phase.js";

/** How many sectors carry a contract on any given day. */
export const SECTOR_CONTRACT_SLOTS = 6;

/*
 * ── Balance, in one place, deliberately conservative ──────────────────────
 * An explore pays ~20-35 ryo (api/world/_explore.ts sectorExploreReward), and
 * a player's global ceiling is 100 explores/day. A contract therefore asks for
 * 8-12 explores in one sector and pays roughly 8-15 explores' worth on top:
 * chasing all six slots costs at most 72 of the 100 daily explores, so it
 * directs a player's day without consuming it.
 *
 * These four numbers are the whole dial. They are a first pass and have NOT
 * been owner-tuned — retune here, not at the call sites.
 */
export const CONTRACT_TARGET_MIN = 8;
export const CONTRACT_TARGET_SPREAD = 5;       // → 8..12 explores
export const CONTRACT_RYO_BASE = 200;
export const CONTRACT_RYO_PER_SECTOR = 4;      // → 204 (s1) .. 464 (s66)
/*
 * Roughly a third of each day's board is NIGHT WORK: progress on it only counts
 * while the world is in night (shared/world-phase, the same window the visible
 * sky uses). This is what makes "which sector" into "which sector, RIGHT NOW".
 *
 * This used to carry a caveat, that a weather requirement could not do the same
 * job "because it rotates per UTC day rather than within one, so a weather
 * requirement would be either always true or always impossible for a given
 * sector that day". That is no longer true — weather now turns three times per
 * in-world day (shared/sector-weather) — so a weather-conditioned contract has
 * become a real option should we ever want one. Nothing here depends on it yet.
 *
 * It also used to be justified as costing nobody anything, because "a player who
 * only ever logs in during daylight still has four ordinary contracts to chase".
 * That defence is retired too: the world's day is compressed to two real hours
 * (shared/world-clock), so night reaches every session in every timezone. Night
 * work is still a minority of the board and still pays no premium — it buys
 * direction, not income — but it is no longer a tax on where someone lives.
 */
export const CONTRACT_NIGHT_SHARE = 3;         // 1 in N postings is night work

/*
 * Sectors that react (owner ruling 2026-11-29). Up to REACTIVE_CONTRACT_SLOTS of
 * the day's postings follow the world instead of the hash: the week's clan-boss
 * sector while its pressure holds, the world boss's sector while it is up, a
 * sector under an active village war, and a quiet neighbour of ground that was
 * gathered out yesterday. The server seals that list once per UTC day
 * (api/_sector-contracts.ts), so a claim always recomputes from the same board,
 * and the client marks the same board after one small read. A reacting posting
 * pays REACTIVE_CONTRACT_RYO_PERCENT more; the work it asks is unchanged.
 */
export const REACTIVE_CONTRACT_SLOTS = 2;
export const REACTIVE_CONTRACT_RYO_PERCENT = 25;
export type ReactiveContractReason = "clan-boss" | "world-boss" | "war" | "spent-ground";
export type ReactiveContract = { sector: number; reason: ReactiveContractReason };
const REACTIVE_REASONS: readonly ReactiveContractReason[] = ["clan-boss", "world-boss", "war", "spent-ground"];

/** The player-facing reason a reacting sector is posted. */
export function reactiveContractLine(reason: ReactiveContractReason): string {
    return reason === "clan-boss" ? "The clans' weekly threat is here."
        : reason === "world-boss" ? "The world boss walks here."
            : reason === "war" ? "Villages are at war here."
                : "The next valley was gathered bare.";
}

/** Keep only valid, distinct, playable entries, at most REACTIVE_CONTRACT_SLOTS. */
export function cleanReactiveContracts(value: unknown): ReactiveContract[] {
    if (!Array.isArray(value)) return [];
    const out: ReactiveContract[] = [];
    for (const raw of value) {
        const sector = Math.floor(Number((raw as { sector?: unknown })?.sector));
        const reason = (raw as { reason?: unknown })?.reason as ReactiveContractReason;
        if (!isPlayableWildSector(sector) || !REACTIVE_REASONS.includes(reason) || out.some(r => r.sector === sector)) continue;
        out.push({ sector, reason });
        if (out.length >= REACTIVE_CONTRACT_SLOTS) break;
    }
    return out;
}

export type SectorContract = {
    sector: number;
    /** UTC day the contract belongs to, `YYYY-MM-DD`. */
    day: string;
    /** Explores needed in this sector, today. */
    target: number;
    /** Ryo paid once, on claim. */
    ryo: number;
    /** Progress only counts while the world is in night. */
    nightOnly: boolean;
    /** Set when the sector is posted because the world reacted to it. */
    reason?: ReactiveContractReason;
};

/** FNV-1a over a string — stable across machines, unlike any hash of object order. */
function hash(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
}

export function utcDayOf(now: number): string {
    return new Date(now).toISOString().slice(0, 10);
}

/**
 * The sectors posted on `day`, ascending.
 *
 * Deterministic shuffle-and-take rather than "hash each sector, keep the low
 * ones": a threshold over independent hashes gives a COUNT that drifts day to
 * day (some days two sectors, some days eleven), and the promise this makes to
 * the player is that there are always exactly SECTOR_CONTRACT_SLOTS to find.
 */
export function contractSectorsForDay(day: string, pool: readonly number[] = PLAYABLE_WILD_SECTOR_IDS,
    reactive: readonly ReactiveContract[] = []): readonly number[] {
    // Memoised for the default pool, and it matters: the world map asks whether
    // each of ~67 markers is posted, several times per marker, on every render.
    // Unmemoised that is hundreds of 66-element sorts per frame on the heaviest
    // screen in the game. A day's board never changes, so compute it once.
    if (pool === PLAYABLE_WILD_SECTOR_IDS) {
        const key = `${day}|${reactive.map(r => r.sector).join(",")}`;
        const cached = boardCache.get(key);
        if (cached) return cached;
        const board = rankBoard(day, pool, reactive);
        // One day in, one day out (and its reacting form): the board rolls at
        // midnight UTC and yesterday's is never asked for again.
        if (boardCache.size > 3) boardCache.clear();
        boardCache.set(key, board);
        return board;
    }
    return rankBoard(day, pool, reactive);
}

// `readonly` on the return type is load-bearing, not decoration: the memo hands
// every caller the SAME array, so an in-place sort by one of them would silently
// rewrite the board for all of them.
const boardCache = new Map<string, readonly number[]>();

function rankBoard(day: string, pool: readonly number[], reactive: readonly ReactiveContract[]): readonly number[] {
    const reacting = cleanReactiveContracts(reactive).map(r => r.sector).filter(s => pool.includes(s));
    const ranked = pool.filter(isPlayableWildSector).filter(s => !reacting.includes(s))
        .map((sector) => ({ sector, rank: hash(`${day}:${sector}`) }))
        .sort((a, b) => (a.rank - b.rank) || (a.sector - b.sector));
    // The reacting sectors take their slots first; the hash fills the rest.
    return [...reacting, ...ranked.slice(0, Math.max(0, Math.min(SECTOR_CONTRACT_SLOTS - reacting.length, ranked.length)))
        .map((entry) => entry.sector)]
        .sort((a, b) => a - b);
}

/** Today's contract for a sector, or null when it is not posted. */
export function sectorContractFor(
    sector: number,
    day: string,
    pool: readonly number[] = PLAYABLE_WILD_SECTOR_IDS,
    reactive: readonly ReactiveContract[] = [],
): SectorContract | null {
    const id = Math.floor(Number(sector));
    if (!isPlayableWildSector(id) || !contractSectorsForDay(day, pool, reactive).includes(id)) return null;
    const seed = hash(`${day}:contract:${id}`);
    const reason = cleanReactiveContracts(reactive).find(r => r.sector === id)?.reason;
    const ryo = CONTRACT_RYO_BASE + sectorRewardTier(id) * CONTRACT_RYO_PER_SECTOR;
    return {
        sector: id,
        day,
        target: CONTRACT_TARGET_MIN + (seed % CONTRACT_TARGET_SPREAD),
        ryo: reason ? Math.round(ryo * (100 + REACTIVE_CONTRACT_RYO_PERCENT) / 100) : ryo,
        // Its own hash, not a slice of `seed`: the target already consumes the
        // low bits, and reusing them would tie night work to specific targets.
        nightOnly: hash(`${day}:night:${id}`) % CONTRACT_NIGHT_SHARE === 0,
        ...(reason ? { reason } : {}),
    };
}

/**
 * Validate a contract that arrived over the wire.
 *
 * The server only ever sends what `sectorContractFor` produced, so in practice
 * this always passes — but the card multiplies by `target` and calls
 * `.toLocaleString()` on `ryo`, so a half-formed object would not render wrong,
 * it would THROW and take the whole sector panel with it. Parse at the boundary
 * (the same rule `parseScars` follows for the other payload on this screen),
 * and a bad row simply becomes "no contract".
 */
export function parseSectorContract(value: unknown): SectorContract | null {
    if (!value || typeof value !== "object") return null;
    const raw = value as Record<string, unknown>;
    const sector = Math.floor(Number(raw.sector));
    const target = Math.floor(Number(raw.target));
    const ryo = Math.floor(Number(raw.ryo));
    const day = typeof raw.day === "string" ? raw.day : "";
    if (!Number.isFinite(sector) || sector <= 0) return null;
    if (!Number.isFinite(target) || target <= 0) return null;
    if (!Number.isFinite(ryo) || ryo < 0) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const reason = REACTIVE_REASONS.includes(raw.reason as ReactiveContractReason) ? raw.reason as ReactiveContractReason : undefined;
    return { sector, day, target, ryo, nightOnly: raw.nightOnly === true, ...(reason ? { reason } : {}) };
}

/** Can work on this contract count right now? Night contracts only count at night. */
export function contractAcceptsWorkAt(contract: SectorContract, nowMs: number): boolean {
    return !contract.nightOnly || isWorldNight(nowMs);
}

/** Player-facing one-liner. Kept here so client and server word it identically. */
export function sectorContractObjective(contract: SectorContract): string {
    return contract.nightOnly
        ? `Work this ground ${contract.target} times after dark (${worldNightWindowLabel()}).`
        : `Work this ground ${contract.target} times today.`;
}
