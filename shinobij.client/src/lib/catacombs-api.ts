/** The Catacombs endpoints (api/catacombs/*). Every call names the player; authFetch adds the credential. */
import type { PlayerModel, StarterWorldModel } from "../../../shared/player-model-ref";
import type { CatacombsMobKind, CatacombsMobSpec } from "../../../shared/catacombs-mobs";
import type { CatacombsHealPercent, CatacombsHealPreview } from "../../../shared/catacombs-professions";
import type { CatacombsShopItem } from "../../../shared/catacombs-shop-catalog";
import type { Character } from "../types/character";

export type CatacombsParty = {
    id: string;
    inviteCode: string;
    hostSlug: string;
    status: "forming" | "launching" | "active" | "closed";
    members: Array<{ slug: string; displayName: string; ready: boolean }>;
    invitedSlugs: string[];
    version: number;
    runId: string | null;
    min: number;
    max: number;
    canStart: boolean;
};

export type CatacombsEnvelope = {
    party: CatacombsParty | null;
    invitations: Array<{ partyId: string; hostSlug: string; hostDisplayName: string; memberCount: number }>;
    entry: { slug: string; minLevel: number; level: number; eligible: boolean; clan: string; runsToday: number; runsPerDay: number; activeRunId: string | null;
        /** When the member's open run ends; null with no open run. */
        activeRunEndsAt?: number | null;
        /** The owner has closed the mode: no party forms and no run starts. */
        closed?: boolean };
};

export type CatacombsRunView = {
    id: string;
    seed: string;
    floorDepth: number;
    endsAt: number;
    now: number;
    status: "active" | "settled";
    cleared?: boolean;
    /** Each member carries the model sealed at the start, so teammates draw them as they are. */
    members: Array<{ slug: string; displayName: string; floor: number; x: number; y: number; left: boolean; points?: number; hp?: number | null; starterWorldModel?: StarterWorldModel; playerModel?: PlayerModel }>;
    visited: Record<string, string>;
    you: { slug: string; floor: number; x: number; y: number; stepVersion: number; hp: number | null; fightRunId: string | null; knockedOutUntil: number | null;
        /** The mob that has caught this member, and the fight with it once it has begun. */
        mobId?: string | null; mobFight?: { kind: CatacombsMobKind; id: string } | null; mobKills?: number; points?: number; paid?: number | null;
        /** Shards the weekly cap kept back, and the Keepers ("<floor>:<tile>") that have healed this member. */
        withheld?: number; healed?: string[];
        /** Chakra a Healer has spent healing between fights in this run. */
        healChakraSpent?: number;
        /** What this member's boss kills added to the clan's objective in the run. */
        clanCredit?: { objective: string; points: number } | null } | null;
    /** Chests the party has opened, each "<floor>:<tile>". */
    chests?: string[];
    startedAt?: number;
    /** Living mobs. One that has caught a member stands on `tile`; one with a `chase` runs at that member; the rest walk `path` by the clock. */
    mobs?: Array<CatacombsMobSpec & { tile: number | null; by: string | null; joined?: string[]; fighting?: boolean;
        chase?: { slug: string; tile: number; at: number } | null; back?: { tile: number; at: number } | null }>;
    /** Every boss of the run (two a floor), by the key the server stores it under. A dead boss is dead for the whole party. */
    bosses: Record<string, CatacombsBossView>;
};

export type CatacombsBossView = {
    bossId: string;
    floor: number;
    name: string;
    tile: number;
    defeated: boolean;
    /** The open call to fight: who called, who joined, when it closes, and the fight once it has begun. */
    call: { by: string; closesAt: number; joined: string[]; fightRunId: string | null } | null;
};

export type CatacombsPosition = { floor: number; x: number; y: number; stepVersion: number };

/** A refused call: the server's message, its code, and whatever it sent back. */
export class CatacombsError extends Error {
    code: string;
    body: Record<string, unknown>;
    status: number;
    constructor(message: string, code: string, body: Record<string, unknown>, status = 0) {
        super(message);
        this.code = code;
        this.body = body;
        this.status = status;
    }
}

export const newCatacombsRequestId = () => requestId();
const requestId = () => `cata-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

async function call<T>(path: string, playerName: string, body?: Record<string, unknown>): Promise<T> {
    const response = await fetch(body ? `/api/catacombs/${path}` : `/api/catacombs/${path}${path.includes("?") ? "" : "?"}playerName=${encodeURIComponent(playerName)}`, body ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName, requestId: requestId(), ...body }),
    } : undefined);
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new CatacombsError(String(data.error || "The Catacombs did not answer."), String(data.errorCode || response.status), data, response.status);
    return data as T;
}

async function partyEnvelope(playerName: string, body?: Record<string, unknown>): Promise<CatacombsEnvelope> {
    const data = await call<CatacombsEnvelope>("party", playerName, body);
    if (!data?.entry || !Array.isArray(data.invitations) ||
        (data.party !== null && (!Array.isArray(data.party?.members) || !Array.isArray(data.party?.invitedSlugs)))) {
        throw new CatacombsError("The party list is incomplete. Please try again.", "incomplete-party", {});
    }
    return data;
}

export const fetchCatacombsParty = (playerName: string) => partyEnvelope(playerName);
export const postCatacombsParty = (playerName: string, action: string, party?: CatacombsParty | null, extra: Record<string, unknown> = {}) =>
    partyEnvelope(playerName, { action, partyId: party?.id, expectedVersion: party?.version, ...extra });
export const startCatacombsRun = (playerName: string, party: CatacombsParty) =>
    call<{ run: CatacombsRunView }>("start", playerName, { partyId: party.id, expectedVersion: party.version });
/** `lastRunId` names the run this browser was in, so a run that has ended can still be read once for its summary. */
export const fetchCatacombsRun = (playerName: string, lastRunId = "") =>
    call<{ run: CatacombsRunView | null; character?: Character; _saveVersion?: number }>(lastRunId ? `state?runId=${lastRunId}&` : "state", playerName);
export const postCatacombsStep = (playerName: string, runId: string, step: Record<string, unknown>) =>
    call<{ position: CatacombsPosition; mobId?: string; mobs?: boolean; chest?: { key: string; points: number }; healed?: true }>("step", playerName, { runId, ...step });
export type CatacombsMobFight = { mobId: string; kind: CatacombsMobKind; id: string; name: string };
export const postCatacombsMob = (playerName: string, runId: string, action: "meet" | "join" | "fight" | "settle", mobId?: string) =>
    call<{ run: CatacombsRunView; mobId?: string | null; fight?: CatacombsMobFight; outcome?: string }>("mob", playerName, { runId, action, mobId });
/** Only opening the treatment panel requests a quote. Walking and polling never read extra saves. */
export const fetchCatacombsHeal = (playerName: string, runId: string, target?: string) =>
    call<CatacombsHealPreview>(`heal?runId=${encodeURIComponent(runId)}&${target ? 'target=' + encodeURIComponent(target) + '&' : ''}`, playerName);
export const postCatacombsHeal = (playerName: string, runId: string, target?: string, percent: CatacombsHealPercent = 100, offer?: CatacombsHealPreview) =>
    call<{ run: CatacombsRunView; heal: { target: string; restored: number; cost: number; chakraLeft: number } }>("heal", playerName, {
        runId, target, percent, expectedHp: offer?.hp, expectedMaxHp: offer?.maxHp, expectedChakra: offer?.chakraLeft,
    });
export const postCatacombsBoss = (playerName: string, runId: string, action: "call" | "join" | "fight" | "settle", solo = false, boss?: string) =>
    call<{ run: CatacombsRunView; fightRunId?: string }>("boss", playerName, { runId, action, solo, boss });

/** The Hollow Shard shop (api/catacombs/shop.ts): the shelves with this player's counts for the week and month. */
export type CatacombsShopShelf = CatacombsShopItem & { bought: number; remaining: number };
export type CatacombsShopView = { shards: number; items: CatacombsShopShelf[] };
export type CatacombsShopReveal =
    | { kind: "items"; itemId: string; count: number }
    | { kind: "cardPack"; cards: string[]; refund: { chroniclePoints: number; fateShards: number } }
    | { kind: "namedRoll"; item: { name?: string } | null };
export const fetchCatacombsShop = (playerName: string) => call<CatacombsShopView>("shop", playerName);
/** `requestId` is the caller's, so a purchase whose reply was lost can be asked for again without paying twice. */
export const buyCatacombsShop = (playerName: string, order: { itemId: string; requestId: string; name?: string; flavorText?: string; slot?: string; choice?: string }) =>
    call<{ bought: number; remaining: number; shards: number; character: Character; _saveVersion: number; reveal: CatacombsShopReveal }>("shop", playerName, order);
export const leaveCatacombsRun = (playerName: string, runId: string) => call<{ ok: true }>("leave", playerName, { runId });
