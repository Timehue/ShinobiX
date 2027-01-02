// Client data layer for the Village War Map (Phase 6). Types mirroring the
// server's /api/village/war-map aggregator + the sector-war action endpoints,
// and thin authed fetch wrappers. (authFetch patches window.fetch globally, so a
// plain fetch already carries the player token / name / fingerprint headers.)

import type { IntelTier, StoresLedgerEntry } from "./village-stores";
import type { WarPreparation, WarPreparationKey } from '../../../shared/war-preparations';

/** A preparation tier's whole price: WR plus treasury ryo and Bone Charms. */
export interface WarPreparationQuote { wr: number; ryo: number; boneCharms: number }
import type { OpenSectorBattle } from "./sector-war-engagement";
import type { Screen } from "../types/core";

export type WinCondition = "combat" | "card" | "pet";

export interface SectorConfigView {
    sector: number;
    alias?: string;
    winCondition: WinCondition;
    terrain: string;
}

export interface VillageWarMapView {
    village: string;
    biome: string;
    homeSectors: number[];
    sectorsHeld: number;
    /** True on every village that is not the viewer's own: its war chest,
     *  structures, upkeep, tax and stores are for its members only (owner ruling
     *  2026-10-08), so the fields below are absent. */
    restricted?: boolean;
    // ── The viewer's own village only ──
    warResources?: number;
    warResourcesCap?: number;
    treasurySeals?: number;
    /** Treasury ryo and Bone Charms: war preparations and merc hires spend
     *  them (2026-10 rebalance). Absent from an older server: unknown, not 0. */
    treasuryRyo?: number;
    treasuryBoneCharms?: number;
    /** Treasury ryo per WR the server charges now (its WAR_RYO_PER_WR dial). */
    ryoPerWr?: number;
    structures?: Record<string, number>;
    /** Each preparation carries the server's quote for the next tier of each key. */
    preparations?: Array<WarPreparation & { nextCost?: Partial<Record<WarPreparationKey, WarPreparationQuote>> }>;
    depotDailyIncome?: number;
    upkeepWr?: number;
    dormant?: boolean;
    wrPerSector?: number;
    taxRatePct?: number;
    /** No seated Kage → the rate is forced to 0 (mirrors api/_war-tax-apply.ts). */
    kageSeated?: boolean;
    /** The sectors this village HOLDS (its home sectors still in its hands, then
     *  those it captured), with the settings it chose: the current holder sets a
     *  sector's rules. `homeSectors` keeps the static home table. */
    sectors: SectorConfigView[];
    // ── Village Stores (api/_village-stores.ts; optional while the switch is off) ──
    /** Rations in the treasury. */
    provisions?: number;
    /** Craft points in the treasury. */
    materialPoints?: number;
    /** Max WR the Supply Depot converts from materials per day. */
    depotConversionCap?: number;
    /** Last 10 stores ledger rows, oldest first. */
    storesLedger?: StoresLedgerEntry[];
}

export interface SectorWarContest {
    siege?: { target: number; count: number; until: number };
    id: string;
    sector: number;
    attackerVillage: string;
    defenderVillage: string;
    winCondition: WinCondition;
    /** Server verdict for the viewing attacker's card or pet garrison. */
    garrisonReady?: boolean;
    /** Kill-point tallies — they count UP; most points when the 72h close wins. */
    attackerPoints: number;
    defenderPoints: number;
    /** When the war's 72 hours end and the tallies are compared. */
    endsAt: number;
    flipped: boolean;
    /** When a LIVE-player battle last resolved. Drives the garrison fallback
     *  (garrisonAssaultable below) — mirrors api/_sector-war.ts lastLiveBattleAt. */
    lastLiveBattleAt?: number;
    startedAt?: number;
    // ── Village Stores (written by the daily pass / garrison-feed) ──
    /** False when a participant's provisions could not cover the war today (undefined = fed). */
    fed?: boolean;
    /** Villages that went unfed for this war today. */
    unfedVillages?: string[];
    /** UTC day (YYYY-MM-DD) the stores pass last evaluated this war. The `fed`
     *  verdict above only applies to THAT day — see contestVillageUnfed. */
    storesDate?: string;
    /** Garrison feed PER VILLAGE (api/_sector-war.ts garrisonFeed) — each side
     *  only ever sets/clears its own entry. Read through contestGarrisonFeed(). */
    garrisonFeed?: Record<string, { on: boolean; covered: boolean; updatedAt?: number; by?: string }>;
    /** Compatibility mirror of the VIEWER's own entry, derived server-side. */
    garrisonFed?: boolean;
    garrisonFedBy?: string;
    garrisonCovered?: boolean;
}

/** `village`'s own garrison-feed state on this contest (never the other side's). */
export function contestGarrisonFeed(c: Pick<SectorWarContest, "garrisonFeed" | "garrisonFed" | "garrisonFedBy" | "garrisonCovered">, village: string): { on: boolean; covered: boolean } {
    const e = c.garrisonFeed?.[village];
    if (e) return { on: e.on === true, covered: e.covered === true };
    if (c.garrisonFed === true && c.garrisonFedBy === village) return { on: true, covered: c.garrisonCovered === true };
    return { on: false, covered: false };
}

/** The UTC day a stores verdict must carry to still apply. */
export function storesUtcDay(now: number = Date.now()): string {
    return new Date(now).toISOString().slice(0, 10);
}

/** Whether `village` marches hungry on this contest today.
 *
 *  MUST match api/_sector-war.ts sectorWarVillageUnfed: the `fed: false` verdict
 *  expires with its `storesDate`, so a day the daily pass never ran (a throw, or
 *  the Village Stores kill switch) reads as FED instead of freezing yesterday's
 *  verdict — otherwise the "marches hungry" plate would be permanently stuck on
 *  a village that has since restocked. */
export function contestVillageUnfed(
    c: Pick<SectorWarContest, "fed" | "unfedVillages" | "storesDate">,
    village: string,
    today: string = storesUtcDay(),
): boolean {
    if (!today || c.storesDate !== today) return false;
    if (c.fed !== false) return false;
    const list = c.unfedVillages ?? [];
    return list.length === 0 || list.includes(village);
}

/** Whether EITHER side of this contest marches hungry today: the Fed/Unfed chip.
 *  Day-scoped like contestVillageUnfed. The chip read the raw `fed: false`, so
 *  yesterday's verdict stayed on screen through a day the pass never ran. */
export function contestUnfedToday(
    c: Pick<SectorWarContest, "fed" | "storesDate">,
    today: string = storesUtcDay(),
): boolean {
    return !!today && c.storesDate === today && c.fed === false;
}

/** Thrown by the action wrappers. `message` is the PLAYER-FACING sentence: the
 *  endpoints send a humanised `message` beside the machine `error` code (see
 *  api/village/war-structure.ts structureUpgradeErrorMessage), and it wins — a
 *  screen that prints `e.message` must never show "insufficient-seals". `data`
 *  is the full JSON body (e.g. a 402 `materials-required` carries need/have). */
export class WarMapRequestError extends Error {
    readonly status: number;
    readonly data: Record<string, unknown>;
    constructor(status: number, data: Record<string, unknown>) {
        super(String(data.message ?? data.error ?? "The war map did not answer. Try again in a moment."));
        this.name = "WarMapRequestError";
        this.status = status;
        this.data = data;
    }
}

/** ~2h with no live-player battle unlocks the sector's Anbu garrison. MUST match
 *  api/_sector-war.ts GARRISON_UNLOCK_IDLE_MS. */
export const GARRISON_UNLOCK_IDLE_MS = 2 * 60 * 60 * 1000;

/** Mirror of api/_sector-war.ts isGarrisonAssaultable for the button's enabled
 *  state. The server re-checks it — this only avoids offering a rejected click. */
export function garrisonAssaultable(c: SectorWarContest, now: number = Date.now()): boolean {
    if (c.winCondition !== "combat" || c.flipped) return false;
    if (now < (Number(c.startedAt) || 0) || now >= (Number(c.endsAt) || 0)) return false;
    if (c.siege) return c.siege.until > now;
    const lastLive = Math.max(Number(c.lastLiveBattleAt ?? 0) || 0, Number(c.startedAt ?? 0) || 0);
    return lastLive > 0 && now - lastLive >= GARRISON_UNLOCK_IDLE_MS;
}

export interface WarMapResponse {
    ok: boolean;
    enabled: boolean;
    villages: VillageWarMapView[];
    contests: SectorWarContest[];
}

// Purchasable shared structures. Historical Ramparts HP levels remain readable
// in stored records, but score campaigns have retired that purchase.
export const WAR_STRUCTURES: readonly { key: string; name: string }[] = [
    { key: "watchtower", name: "Watchtower" },
    { key: "barracks", name: "Barracks" },
    { key: "warAcademy", name: "War Academy" },
    { key: "supplyDepot", name: "Supply Depot" },
    { key: "treasuryVault", name: "Treasury Vault" },
];

// The 5 terrain options (mirror of api/_war-state.ts TERRAINS).
export const WAR_TERRAINS: readonly string[] = [
    "forest", "snow", "volcano", "shadow", "central",
];

// Per-village accent colour — the CANONICAL per-village landmark colours from
// atlas-skin.css (.atlas-landmark[title*=...]), so the War Map matches the rest
// of the app (§10.2).
import { VILLAGE_ACCENT } from './village-colors';
export { VILLAGE_ACCENT };
export function villageAccent(village: string): string {
    return VILLAGE_ACCENT[village] ?? "#94a3b8";
}

// Master client flag for the War-Map UI. ALWAYS ON — the Village War Map has
// launched and it is a gameplay layer, so it is not a per-device choice (the old
// localStorage `villageWarMap.v1 = "0"` opt-out let one browser hide a war the
// rest of the village was fighting). The function is kept so call sites compile
// unchanged; it is a constant, never a storage read. The SERVER keeps its own
// independent gate: ENABLE_VILLAGE_WAR defaults on, kill-switch DISABLE_VILLAGE_WAR=1.
export function isVillageWarMapEnabled(): boolean {
    return true;
}

// ── Fetch wrappers ──────────────────────────────────────────────────────────

type WarData = Record<string, unknown>;
const amount = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;

function confirmedSectorPet(order: WarData, reply: WarData) {
    const session = reply.session as {
        sectorWarId?: unknown; status?: unknown; p1?: { name?: unknown }; p2?: { name?: unknown };
        seed?: unknown; winner?: unknown; garrison?: boolean; open?: { engageId?: string };
    } | undefined;
    if (order.action === "state" && session === null) return true;
    if (!session || session.sectorWarId !== order.sectorWarId || typeof session.p1?.name !== "string"
        || (session.garrison === true) !== (order.garrison === true || order.action === "garrison-duel")
        || session.open?.engageId !== order.engageId) return false;
    if (session.status === "awaiting-defender") return !session.garrison && !session.open;
    return session.status === "done" && typeof session.p2?.name === "string" && Number.isSafeInteger(session.seed)
        && (session.winner === "p1" || session.winner === "p2" || session.winner === "draw");
}

// Sector duels return their own session or replay. Paid orders and combat
// registrations require the matching receipt before the screen advances.
function confirmedOrder(order: WarData, reply: WarData) {
    if (reply.ok === false || reply.error) return false;
    switch (order.action) {
        case "engage": return !!reply.engageId;
        case "join": case "garrison-duel": return !!reply.session && typeof reply.session === "object";
        case "cancel": return reply.cancelled === true;
        case "state": return "session" in reply;
        case "watch": return !!reply.script;
    }
    if (reply.ok !== true) return false;
    switch (order.action) {
        case "declare": return amount(reply.cost) && typeof reply.alreadyOpen === "boolean" && amount(reply.intelBaseCost);
        case "abandon": return reply.sector === order.sector;
        case "garrison-feed": return reply.garrisonFed === order.on;
        case "attack": return order.battleId !== undefined
            ? reply.battleId === order.battleId && (reply.registered === true || (reply.registered === false && reply.noContest === true))
            : (reply.winner === "merc" || reply.winner === "player" || reply.winner === "stall")
                && amount(reply.attackerPoints) && amount(reply.defenderPoints) && amount(reply.mercsRemaining);
        case "resolve": return typeof reply.outcome === "string";
        case "hire": return reply.hireId === `mh_${order.requestId}` && reply.tierId === order.tierId
            && amount(reply.cost) && amount(reply.treasuryRyo) && typeof reply.replayed === "boolean";
        case "list": return Array.isArray(reply.leases) && Array.isArray(reply.tiers) && Array.isArray(reply.contexts);
    }
    if (order.structure) return reply.structure === order.structure && amount(reply.newLevel);
    return reply.sector === order.sector && reply.winCondition === order.winCondition && reply.terrain === order.terrain;
}

async function postJson(url: string, body: WarData, signal?: AbortSignal): Promise<WarData> {
    try {
        const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: signal ?? AbortSignal.timeout(20_000),
        });
        const data = await r.json().catch(() => null);
        if (!r.ok) throw new WarMapRequestError(r.status, data ?? {});
        const petTable = url === "/api/village/sector-pet" && ["state", "join", "garrison-duel"].includes(String(body.action));
        if (!data || typeof data !== "object" || !confirmedOrder(body, data) || (petTable && !confirmedSectorPet(body, data))) {
            throw new WarMapRequestError(502, { message: "The war order is unconfirmed. Refresh the map to check the result." });
        }
        return data;
    } finally {
        // A disconnected request may already have spent resources.
        clearWarMapCache();
    }
}

/*
 * /api/village/war-map is an AGGREGATOR, not a cheap read: it does eight KV
 * reads plus loadHeldSectorCounts(), which is a `world:territory:*` wildcard
 * scan and mget, and it answers `private, no-store` so no cache layer elides a
 * repeat. The Town Hall now calls it on tab entry from BOTH the default
 * Command tab and Treasury, so a player flicking tabs used to fire that scan
 * once per flick. This module-level memo collapses that the way lib/village-
 * intel.ts already does: one in-flight promise shared by every concurrent
 * caller, and a short TTL so a re-entry inside the window reuses the answer.
 *
 * Deliberately SHORT (the map moves on war actions), and deliberately not a
 * cache of failures — a rejection clears both, so a retry really retries.
 */
export const WAR_MAP_MEMO_MS = 8_000;
let warMapInFlight: Promise<WarMapResponse> | null = null;
let warMapAt = 0;
let warMapValue: WarMapResponse | null = null;

/** Drop the memo (logout / account switch / a war action that just moved it). */
export function clearWarMapCache(): void {
    warMapInFlight = null;
    warMapAt = 0;
    warMapValue = null;
}

export function fetchWarMap(options: { fresh?: boolean } = {}): Promise<WarMapResponse> {
    if (warMapInFlight) return warMapInFlight;
    // A reported stock change can arrive before the tab cache expires.
    if (!options.fresh && warMapValue && Date.now() - warMapAt < WAR_MAP_MEMO_MS) return Promise.resolve(warMapValue);
    const pending = (async () => {
        const r = await fetch("/api/village/war-map", { method: "GET", signal: AbortSignal.timeout(15_000) });
        const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
        // Typed, so a caller can tell 404 (the war system is switched off) from
        // an outage. The message is unchanged: this GET never sends `message`.
        if (!r.ok) throw new WarMapRequestError(r.status, data ?? {});
        // A partial refresh must not poison the memo or replace the last map.
        if (!Array.isArray(data?.villages) || !Array.isArray(data?.contests)
            || data.villages.some(village => {
                if (typeof village?.village !== "string" || !village.village.trim()) return true;
                if (village.sectors !== undefined) return !Array.isArray(village.sectors);
                // Town Hall can receive a ledger or preparation summary on its own.
                return !(Number.isInteger(village.sectorsHeld) && village.sectorsHeld >= 0
                    || Array.isArray(village.storesLedger) || Array.isArray(village.preparations));
            })
            || data.contests.some(contest => !contest || typeof contest !== "object")) {
            throw new WarMapRequestError(r.status, { message: "The war map is incomplete. Try again in a moment." });
        }
        // Summaries have no sector details. Preserve all the supplied figures.
        const villages = data.villages.map(village => village.sectors === undefined ? { ...village, sectors: [] } : village);
        return { ...data, villages } as unknown as WarMapResponse;
    })();
    warMapInFlight = pending;
    return pending.then(
        (value) => {
            if (warMapInFlight === pending) {
                warMapInFlight = null;
                warMapValue = value;
                warMapAt = Date.now();
            }
            return value;
        },
        (err) => {
            // Never memoize a failure: the next caller must reach the server.
            if (warMapInFlight === pending) clearWarMapCache();
            throw err;
        },
    );
}

export interface DeclareSectorWarResponse {
    ok?: boolean;
    cost?: number;
    alreadyOpen?: boolean;
    /** Village Stores — Intel: the tier that discounted this declare and the
     *  base it reduced 250 WR to (the comeback multiplier applies on top). */
    intelTier?: IntelTier;
    intelBaseCost?: number;
    contest?: SectorWarContest;
}
export function declareSectorWar(playerName: string, village: string, sector: number): Promise<DeclareSectorWarResponse> {
    return postJson("/api/village/sector-war", { action: "declare", playerName, village, sector }) as Promise<DeclareSectorWarResponse>;
}
/** Village Stores — toggle the garrison-feed (15 rations/day) on an active
 *  contest. Kage or Anbu appointee of either participant; the server re-checks. */
export function setGarrisonFeed(playerName: string, sectorWarId: string, on: boolean): Promise<{ ok?: boolean; village?: string; garrisonFed?: boolean; contest?: SectorWarContest }> {
    return postJson("/api/village/sector-war", { action: "garrison-feed", playerName, sectorWarId, on }) as Promise<{ ok?: boolean; village?: string; garrisonFed?: boolean; contest?: SectorWarContest }>;
}
/** Call off a siege your village is running. Attacking Kage only; the WR spent
 *  declaring is not refunded. An untouched siege also lapses on its own after 24h. */
export function abandonSectorWar(playerName: string, sector: number) {
    return postJson("/api/village/sector-war", { action: "abandon", playerName, sector });
}
export function registerSectorBattle(playerName: string, sector: number, battleId: string, signal?: AbortSignal) {
    return postJson("/api/village/sector-war", { action: "attack", playerName, sector, battleId }, signal);
}
export async function confirmSectorBattleRegistration(
    playerName: string,
    sector: number,
    battleId: string,
    scope: { signal: AbortSignal; isCurrent: () => boolean },
): Promise<Record<string, unknown>> {
    let lastError: unknown = new Error("Sector registration was not attempted.");
    for (let attempt = 0; attempt < 4; attempt += 1) {
        if (scope.signal.aborted || !scope.isCurrent()) throw new DOMException("PvP create scope changed.", "AbortError");
        if (attempt > 0) {
            await new Promise<void>((resolve, reject) => {
                const onAbort = () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); };
                const timer = setTimeout(() => {
                    scope.signal.removeEventListener("abort", onAbort);
                    resolve();
                }, 250 * attempt);
                scope.signal.addEventListener("abort", onAbort, { once: true });
            });
        }
        if (scope.signal.aborted || !scope.isCurrent()) throw new DOMException("PvP create scope changed.", "AbortError");
        try {
            const signal = AbortSignal.any([scope.signal, AbortSignal.timeout(6_000)]);
            const result = await registerSectorBattle(playerName, sector, battleId, signal);
            if (scope.signal.aborted || !scope.isCurrent()) throw new DOMException("PvP create scope changed.", "AbortError");
            return result;
        } catch (error) {
            if (scope.signal.aborted || !scope.isCurrent()) throw error;
            lastError = error;
        }
    }
    throw lastError;
}
export function resolveSectorBattle(playerName: string, battleId: string) {
    return postJson("/api/village/sector-war", { action: "resolve", playerName, battleId });
}
// Sector War "Pet" win-condition — a server-resolved deterministic pet duel.
export function joinSectorPet(playerName: string, sectorWarId: string, petId: string) {
    return postJson("/api/village/sector-pet", { action: "join", playerName, sectorWarId, petId });
}
export function withdrawSectorPet(playerName: string, sectorWarId: string, openedAt: number) {
    return postJson("/api/village/sector-pet", { action: "cancel", playerName, sectorWarId, openedAt }, AbortSignal.timeout(12_000));
}
/** Fight this sector's PET garrison: the defending village's sealed team stands
 *  in for the defender who never answered. Server re-checks the idle unlock and
 *  the attacking village; it resolves and scores in one call, like a live duel.
 *
 *  The action is "garrison-duel", not "garrison": the RETIRED one-shot Combat
 *  garrison used the bare name on /api/village/sector-war, and
 *  screens/VillageWarMap.garrison.test.ts pins that it can never come back into
 *  this module. This is a different endpoint and a different thing — a real
 *  server-resolved pet duel — so it takes a name of its own rather than
 *  loosening a guard that is still protecting something real. */
export function garrisonSectorPet(playerName: string, sectorWarId: string, petId?: string) {
    return postJson("/api/village/sector-pet", { action: "garrison-duel", playerName, sectorWarId, petId }, AbortSignal.timeout(30_000));
}
export function sectorPetState(playerName: string, sectorWarId: string, garrison = false, engageId = "") {
    return postJson("/api/village/sector-pet", { action: "state", playerName, sectorWarId, ...(garrison ? { garrison: true } : {}), ...(engageId ? { engageId } : {}) }, AbortSignal.timeout(12_000)).catch((error: unknown) => {
        if (error instanceof WarMapRequestError && error.status === 404) return { session: null };
        throw error;
    });
}
export function sectorPetWatch(playerName: string, sectorWarId: string, garrison = false, engageId = "") {
    return postJson("/api/village/sector-pet", { action: "watch", playerName, sectorWarId, ...(garrison ? { garrison: true } : {}), ...(engageId ? { engageId } : {}) }, AbortSignal.timeout(12_000)).then(data => {
        if (!data.script) throw new Error("The pet battle replay could not be loaded. Please retry.");
        return data;
    }).catch((error: unknown) => {
        if (error instanceof WarMapRequestError && error.status === 409 && error.data.error === "This battle predates the new arena and cannot be replayed.") return { script: null };
        throw error;
    });
}
/**
 * An open-world battle against one enemy standing in this Pet or Card war's
 * sector (owner ruling 2026-10-08). The server applies a Combat attack's gates,
 * then fights it (Pet: both sealed teams, at once) or seats both duelists (Card:
 * the target's client takes the other seat when it hears). A refusal throws
 * WarMapRequestError with the server's own sentence, which the sector roster
 * shows on that player's row.
 */
export async function engageOpenSectorBattle(kind: "card" | "pet", playerName: string, sectorWarId: string, target: string): Promise<OpenSectorBattle> {
    const data = await postJson(kind === "pet" ? "/api/village/sector-pet" : "/api/village/sector-card", { action: "engage", playerName, sectorWarId, target }, AbortSignal.timeout(30_000));
    const engageId = typeof data.engageId === "string" ? data.engageId : "";
    if (!engageId) throw new WarMapRequestError(502, { error: "The battle could not be started." });
    return { kind, sectorWarId, engageId };
}
/**
 * Start the war's own battle after the server refused a shinobi fight in a
 * Card or Pet war sector (api/player/attack.ts). The World Map normally routes
 * there before attacking; this covers its copy of the contest being missing or
 * stale. A refusal shows the server's own sentence.
 */
export async function engageRefusedSectorAttack(contest: { kind: "card" | "pet"; sectorWarId: string }, playerName: string, target: string, setScreen: (screen: Screen) => void, isCurrent: () => boolean): Promise<void> {
    if (!isCurrent()) return;
    try {
        const battle = await engageOpenSectorBattle(contest.kind, playerName, contest.sectorWarId, target);
        const { beginOpenSectorBattle } = await import("./sector-war-engagement");
        if (isCurrent()) setScreen(beginOpenSectorBattle(battle, "worldMap"));
    } catch (error) {
        if (isCurrent()) alert(error instanceof Error ? error.message : "The battle could not be started.");
    }
}
export function setSectorWinCondition(playerName: string, village: string, sector: number, winCondition: WinCondition) {
    return postJson("/api/village/war-win-condition", { playerName, village, sector, winCondition });
}
export function setSectorTerrain(playerName: string, village: string, sector: number, terrain: string) {
    return postJson("/api/village/war-terrain", { playerName, village, sector, terrain });
}
/** `toLevel` is the level being bought: pressing again after a lost answer is
 *  then refused ("already at level N, nothing was spent") instead of buying
 *  the next level. */
export function upgradeWarStructure(playerName: string, village: string, structure: string, toLevel?: number, warInstance?: string) {
    return postJson("/api/village/war-structure", { playerName, village, structure, ...(toLevel ? { toLevel } : {}), ...(warInstance ? { warInstance } : {}) });
}

// ── Mercenaries (Phase 5; owner redesign 2026-10-08) ──
// A band is hired FOR one war: the village's all-out village war (the Kage seat
// hires 3, each Elder seat 1) or a Combat sector war the village DEFENDS (3 per
// contest). It acts only in that war, only while it is live.
export interface WrMercTierView {
    id: string;
    level: number;
    /** The undiscounted base price. */
    costWr: number;
    /** What the server charges right now (comeback × Barracks applied). */
    cost?: number;
    /** Treasury ryo that cost brings with it (2026-10 rebalance). */
    treasuryRyo?: number;
    /** Mercs in one band of this tier. */
    band?: number;
}
export interface MercLeaseView {
    /** The band's id — null for a legacy band hired before the redesign. */
    id?: string | null;
    tierId: string;
    player: string;
    expiresAt: number;
    count: number;
    contextKey?: string | null;
    contextKind?: "village" | "sector" | null;
    sector?: number | null;
    /** Hired before wars were named at hire: fights in village wars only. */
    legacy?: boolean;
    /** Its war is live, so it acts. */
    live?: boolean;
    /** A defender's sector band the viewer may send at a player. */
    deployable?: boolean;
}
export interface MercContextView {
    tiers?: WrMercTierView[];
    kind: "village" | "sector";
    key: string;
    enemy: string;
    endsAt: number;
    /** Village war still in its pre-war window: bands start acting then. */
    startsAt?: number;
    contestId?: string;
    sector?: number;
    acting: boolean;
    hiresUsed: number;
    hiresLimit: number;
    callerHiresLeft: number;
    seats?: Array<{ seat: string; used: number; limit: number }>;
}
export interface MercListView {
    ok?: boolean;
    warResources?: number;
    /** The village treasury's ryo, which hires also spend (2026-10 rebalance). */
    treasuryRyo?: number;
    /** Treasury ryo per WR the server charges now. */
    ryoPerWr?: number;
    tiers?: WrMercTierView[];
    contexts?: MercContextView[];
    /** Sieges this village runs — it can no longer hire for those. */
    attacking?: Array<{ contestId: string; sector: number; enemy: string; endsAt: number }>;
    leases?: MercLeaseView[];
    closedHires?: Array<{ hireId: string; tierId: string; context: string }>;
    viewer?: {
        role: "kage" | "elder" | "none"; seats: string[]; canHire: boolean; canDeploy: boolean;
        /** Only the seated Kage spends the treasury: an Elder hires only bands that cost it nothing. */
        canSpendTreasury?: boolean;
    };
}
export type MercHireContext = { kind: "village" } | { kind: "sector"; contestId: string };
export interface MercHireResult {
    ok?: boolean;
    replayed?: boolean;
    hireId?: string;
    tierId?: string;
    cost?: number;
    /** Treasury ryo the hire cost (0 for a free or WR-only hire). */
    treasuryRyo?: number;
    remainingTreasuryRyo?: number;
    expiresAt?: number;
    band?: number;
    hiresLeft?: number;
}

/** One id per hire CLICK. A retry of the same click reuses it, so a lost
 *  response replays the first hire instead of paying for a second. */
export function newMercRequestId(): string {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return uuid;
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Hire a merc band FOR one war: a Kage or Elder spends village WR (the server
 *  recomputes the price). Keep the same `requestId` until the server
 *  confirms or refuses the order. */
export function hireMerc(playerName: string, village: string, tierId: string, context: MercHireContext, requestId: string,
    quote?: { key: string; cost: number; treasuryRyo: number }): Promise<MercHireResult> {
    return postJson("/api/village/war-merc", {
        action: "hire", playerName, village, tierId, requestId, quote,
        context: context.kind,
        ...(context.kind === "sector" ? { contestId: context.contestId } : {}),
    }, AbortSignal.timeout(20_000)) as Promise<MercHireResult>;
}
/** Read this village's WR pool, the tier menu (with the live price), the wars it
 *  can hire for (with the allowance left) and its bands. */
export function listMercs(playerName: string, village: string): Promise<MercListView> {
    return postJson("/api/village/war-merc", { action: "list", playerName, village }, AbortSignal.timeout(20_000)) as Promise<MercListView>;
}
/** Send one merc of a defender's sector band at an attacking-village player,
 *  wherever they are. The fight resolves SERVER-SIDE (auto, deterministic, can't
 *  be faked); returns { winner, attackerPoints, defenderPoints, mercsRemaining }. */
export function deployMerc(playerName: string, village: string, bandId: string, targetPlayer: string) {
    return postJson("/api/village/war-merc", { action: "attack", playerName, village, bandId, targetPlayer }, AbortSignal.timeout(20_000)) as Promise<{
        ok?: boolean; winner?: "merc" | "player" | "stall"; attackerPoints?: number; defenderPoints?: number; mercsRemaining?: number;
    }>;
}
