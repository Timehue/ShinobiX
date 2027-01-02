/** The Catacombs endpoints (api/catacombs/*). Every call names the player; authFetch adds the credential. */
import type { PlayerModel, StarterWorldModel } from "../../../shared/player-model-ref";
import type { CatacombsMobKind, CatacombsMobSpec } from "../../../shared/catacombs-mobs";
import type { CatacombsHealPercent, CatacombsHealPreview } from "../../../shared/catacombs-professions";
import type { CatacombsShopItem } from "../../../shared/catacombs-shop-catalog";
import type { Character } from "../types/character";
import { confirmedEconomySave, economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent, type EconomyIntent } from "./economy-request-intent";
import { playerSlug } from "./utils";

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

const incomplete = () => new CatacombsError("The reply was incomplete. Please try again.", "incomplete", {});
const count = (amount: number) => Number.isSafeInteger(amount) && amount >= 0;
const positionValid = (position?: CatacombsPosition) => !!position && position.floor > 0
    && [position.floor, position.x, position.y, position.stepVersion].every(count);
const requestId = () => `cata-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

async function call<T>(path: string, playerName: string, body?: Record<string, unknown>): Promise<T> {
    const signal = AbortSignal.timeout(20_000);
    const response = await fetch(body ? `/api/catacombs/${path}` : `/api/catacombs/${path}${path.includes("?") ? "" : "?"}playerName=${encodeURIComponent(playerName)}`, body ? {
        method: "POST", signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName, requestId: requestId(), ...body }),
    } : { signal });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.error) throw new CatacombsError(String(data?.error || "The Catacombs did not answer."), String(data?.errorCode || response.status), data ?? {}, response.status);
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.ok === false) throw incomplete();
    if (path === 'leave' && (data.ok !== true || data.run !== null)) throw incomplete();
    if (path === 'step' && !positionValid(data.position)) throw incomplete();
    if (path.startsWith('state') || path === 'start' || path === 'mob' || path === 'boss' || (path === 'heal' && body)) {
        const run = data.run as CatacombsRunView | null;
        if (run === null && path.startsWith('state')) return data as T;
        if (!run?.id || (body?.runId && run.id !== body.runId) || !Array.isArray(run.members) || !Number.isFinite(run.now)
            || !Number.isFinite(run.endsAt) || (run.status !== 'active' && run.status !== 'settled')
            || !run.visited || !run.bosses || !run.seed || !Number.isInteger(run.floorDepth)
            || (run.you !== null && (run.you?.slug !== playerSlug(playerName) || !positionValid(run.you)))) throw incomplete();
        if (data.character && !confirmedEconomySave(data, playerName)) throw incomplete();
    }
    return data as T;
}

async function partyEnvelope(playerName: string, body?: Record<string, unknown>): Promise<CatacombsEnvelope> {
    const data = await call<CatacombsEnvelope>("party", playerName, body);
    if (data.entry?.slug !== playerSlug(playerName) || !Array.isArray(data.invitations) ||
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
    call<{ run: CatacombsRunView | null; character?: Character; _saveVersion?: number }>(lastRunId ? `state?runId=${encodeURIComponent(lastRunId)}&` : "state", playerName);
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
function validShelf(item: CatacombsShopShelf): boolean {
    if (!item || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string' || typeof item.description !== 'string'
        || !count(item.cost) || !count(item.bought) || !count(item.remaining) || !count(item.limit?.count)
        || (item.limit.kind !== 'weekly' && item.limit.kind !== 'monthly')) return false;
    const reward = item.reward;
    if (reward?.kind === 'items') return typeof reward.itemId === 'string' && count(reward.count) && reward.count > 0;
    if (reward?.kind === 'namedRoll') return reward.gear === 'weapon' || reward.gear === 'armor';
    if (reward?.kind === 'cardPack') return reward.pack === 'epic' || reward.pack === 'legendary';
    return reward?.kind === 'inscribedSchematic';
}

export async function fetchCatacombsShop(playerName: string) {
    const data = await call<CatacombsShopView>("shop", playerName);
    if (!count(data.shards) || !Array.isArray(data.items) || !data.items.every(validShelf)) throw incomplete();
    return data;
}

export const pendingCatacombsOrder = (playerName: string, itemId: string) =>
    readPendingEconomyIntent('catacombs-shop', [playerSlug(playerName), itemId]);

type Purchase = {
    ok: true; item: CatacombsShopItem; bought: number; remaining: number; shards: number; character: Character;
    _saveVersion: number; reveal: CatacombsShopReveal; replayed: boolean;
};

function validReveal(reveal: CatacombsShopReveal, reward: CatacombsShopItem['reward']): boolean {
    if (!reward || reveal?.kind !== (reward.kind === 'inscribedSchematic' ? 'items' : reward.kind)) return false;
    if (reveal?.kind === 'items') return typeof reveal.itemId === 'string' && !!reveal.itemId && count(reveal.count) && reveal.count > 0;
    if (reveal?.kind === 'namedRoll') return reveal.item === null || typeof reveal.item?.name === 'string';
    return reveal?.kind === 'cardPack' && Array.isArray(reveal.cards) && reveal.cards.every(id => typeof id === 'string')
        && count(reveal.refund?.chroniclePoints) && count(reveal.refund?.fateShards);
}

/** The server's receipt identifies one shelf, even when the first reply was lost.
 * Reopening the shop in this tab must not turn a retry into a second payment. */
export async function buyCatacombsShop(playerName: string, order: { itemId: string; name?: string; flavorText?: string; slot?: string; choice?: string }, retry?: EconomyIntent | null) {
    // A still-open retry must keep its id even if the first answer arrived in the meantime.
    const intent = retry ?? pendingEconomyIntent('catacombs-shop', [playerSlug(playerName), order.itemId]);
    try {
        const data = await call<Purchase>('shop', playerName, { ...order, requestId: intent.requestId });
        if (data.ok !== true || typeof data.replayed !== 'boolean' || data.item?.id !== order.itemId || !confirmedEconomySave(data, playerName)
            || data.character.hollowShards !== data.shards || !count(data.shards) || !count(data.bought)
            || !count(data.remaining) || !validReveal(data.reveal, data.item.reward)) throw incomplete();
        intent.complete();
        return data;
    } catch (error) {
        if (error instanceof CatacombsError && error.body.error && error.status >= 400 && economyIntentSettled(error.status, error.body)) intent.complete();
        throw error;
    }
}
export const leaveCatacombsRun = (playerName: string, runId: string) => call<{ ok: true; settled?: boolean }>("leave", playerName, { runId });
