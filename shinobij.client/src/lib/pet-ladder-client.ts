/*
 * Client helpers for the global Pet Ladders (api/pet-ladder/ladder.ts). Thin fetch
 * wrappers + the snapshot→Pet reconstruction used to REPLAY a sealed challenge in the
 * 2.5D/3D cinematic. Auth headers are injected by the global authFetch interceptor;
 * the player name travels in the body (the handler also re-checks it against auth).
 */

import type { ShowdownReplayScript } from "../../../shared/pet-showdown-contract";
import type { RitePlan } from "./pet-warfront-rite";
import { hasBattle, playableEvents } from "./showdown-response";
import { parseWarfrontLadderPlan, WARFRONT_LADDER_RULES, type WarfrontLadderPlan } from "../../../shared/warfront-ladder-plan";
import type { Pet, PetJutsu } from "../types/pet";

export type Mode = "coliseum" | "tactical";

// A pet frozen by the server (combat fields + loadout). Mirrors api/pet-ladder/_core.ts:LadderPet.
export type LadderPet = Pick<Pet, 'speciesBalanceVersion' | 'growthVersion' | 'growthBaseStats' | 'growthAllocation'> & {
    id: string; name: string; rarity: string; level: number;
    templateId?: string; evolutionStage?: Pet["evolutionStage"]; paletteVariantId?: string;
    hp: number; attack: number; defense: number; speed: number;
    element: string; trait?: string; role?: ArenaRoleLite;
    subRole?: Pet["subRole"];
    jutsus: PetJutsu[]; loadout?: { pvp?: string; consumable?: string };
};
export type ArenaRoleLite = "defender" | "tracker" | "assassin" | "sage";
export type PetLite = { name: string; element: string; level: number; role?: ArenaRoleLite; rarity: string };

export type LadderListEntry = { rank: number; slug: string; name: string; village?: string; record: { wins: number; losses: number; defended: number; defeated: number }; summary: PetLite[] };
export type LadderNotify = { from: string; mode: Mode; won: boolean; at: number };
export type LadderView = {
    mode: Mode; total: number; ladder: LadderListEntry[];
    you: { rank: number | null; record?: LadderListEntry["record"] | null; hasDefense: boolean; defense: PetLite[] | null; defensePetIds?: string[] | null; challengesLeft: number; band: number; warfrontPlan?: WarfrontLadderPlan };
    notifications: LadderNotify[];
};
export type OfferOpponent = { kind: "player" | "ai"; id: string; name: string; village?: string; rank: number | null; summary: PetLite[] };

export type ChallengeReplay =
    // The server ships its own derived script for a coliseum challenge; the
    // client plays it rather than re-running the fight. Rows stored before the
    // engine cutover still arrive as `coliseum` and are no longer playable —
    // the result banner still stands.
    | { kind: "showdown"; seed: number; player: LadderPet; enemy: LadderPet; script: ShowdownReplayScript }
    | { kind: "coliseum"; seed: number; player: LadderPet; enemy: LadderPet }
    | {
        kind: "warfront"; seed: number;
        blue: Array<{ pet: LadderPet; role: ArenaRoleLite }>; red: Array<{ pet: LadderPet; role: ArenaRoleLite }>;
        bluePlan: RitePlan; redPlan: RitePlan;
    }
    | { kind: "tactical"; seed: number }
    | { kind: "unavailable" };
export type ChallengeResult = { won: boolean; mode: Mode; targetId: string; rank: number | null; challengesLeft: number; replay: ChallengeReplay };

/** Reconstruct a sim-ready client Pet from a sealed ladder snapshot. */
export function toClientPet(p: LadderPet): Pet {
    return {
        id: p.id, name: p.name, rarity: p.rarity as Pet["rarity"], level: p.level, xp: 0, maxLevel: 100,
        templateId: p.templateId, evolutionStage: p.evolutionStage, paletteVariantId: p.paletteVariantId,
        hp: p.hp, attack: p.attack, defense: p.defense, speed: p.speed,
        element: p.element as Pet["element"], trait: p.trait as Pet["trait"], role: p.role as Pet["role"],
        subRole: p.subRole,
        ...(p.speciesBalanceVersion !== undefined ? { speciesBalanceVersion: p.speciesBalanceVersion } : {}),
        ...(p.growthVersion !== undefined ? { growthVersion: p.growthVersion } : {}),
        ...(p.growthBaseStats ? { growthBaseStats: { ...p.growthBaseStats } } : {}),
        ...(p.growthAllocation ? { growthAllocation: { ...p.growthAllocation } } : {}),
        jutsus: p.jutsus.map((j) => ({ ...j, currentCooldown: j.currentCooldown ?? 0 })),
        unlockedForPve: true,
        ...(p.loadout ? { loadout: p.loadout } : {}),
    } as Pet;
}

/** Old snapshots may have their effective role only on the sealed team slot.
 * The Rite reads Pet.role, so carry the authority's fallback into that field. */
export function toClientWarfrontSlot(slot: { pet: LadderPet; role: ArenaRoleLite }) {
    const role = slot.pet.role ?? slot.role;
    return { pet: { ...toClientPet(slot.pet), role }, role };
}

const named = (s: unknown) => typeof s === "string" && s.trim().length > 0;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const rank = (n: number | null) => n === null || (count(n) && n > 0);
const role = (r: ArenaRoleLite) => ["defender", "tracker", "assassin", "sage"].includes(r);
const record = (r: LadderListEntry["record"]) => !!r && [r.wins, r.losses, r.defended, r.defeated].every(count);
const petLite = (p: PetLite) => named(p?.name) && named(p.element) && named(p.rarity) && count(p.level)
    && (p.role == null || role(p.role));
const summary = (pets: PetLite[]) => Array.isArray(pets) && pets.every(petLite);
const rosterSize = (mode: Mode) => mode === "tactical" ? 4 : 1;

function validStanding(view: LadderView, mode: Mode) {
    const you = view?.you;
    if (!you || view.mode !== mode || !count(view.total) || !rank(you.rank)
        || (you.rank !== null && you.rank > view.total) || !count(you.challengesLeft) || !count(you.band)
        || (you.record != null && !record(you.record)) || typeof you.hasDefense !== "boolean") return false;
    const ids = you.defensePetIds;
    if (you.hasDefense) {
        if (!Array.isArray(ids) || ids.length !== rosterSize(mode) || !ids.every(named) || new Set(ids).size !== ids.length
            || !you.defense || !summary(you.defense) || you.defense.length !== ids.length
            || (you.warfrontPlan != null && !parseWarfrontLadderPlan(you.warfrontPlan))) return false;
    } else if (ids != null || you.defense != null) return false;
    return Array.isArray(view.ladder) && view.ladder.length <= view.total && (view.total === 0 || view.ladder.length > 0)
        && view.ladder.every((row, i) => row?.rank === i + 1 && named(row.slug) && named(row.name)
            && (row.village == null || typeof row.village === "string") && record(row.record) && summary(row.summary))
        && Array.isArray(view.notifications) && view.notifications.every(n => named(n?.from)
            && (n.mode === "tactical" || n.mode === "coliseum") && typeof n.won === "boolean" && count(n.at));
}

function validPet(p: LadderPet) {
    return petLite(p) && named(p.id) && [p.hp, p.attack, p.defense, p.speed].every(Number.isFinite)
        && p.hp > 0 && Array.isArray(p.jutsus) && p.jutsus.every(j => named(j?.name) && named(j.kind));
}

function validTeam(team: Extract<ChallengeReplay, { kind: "warfront" }>["blue"]) {
    return Array.isArray(team) && team.length === 4 && team.every(slot => role(slot?.role) && validPet(slot.pet))
        && new Set(team.map(slot => slot.pet.id)).size === 4;
}

function playableReplay(replay: ChallengeReplay, mode: Mode) {
    if (!replay || replay.kind === "unavailable" || !count(replay.seed) || !replay.seed || replay.seed > 0x7fffffff) return false;
    if (mode === "tactical") {
        return replay.kind === "tactical" || (replay.kind === "warfront"
            && validTeam(replay.blue) && validTeam(replay.red)
            && !!parseWarfrontLadderPlan(replay.bluePlan) && !!parseWarfrontLadderPlan(replay.redPlan));
    }
    return replay.kind === "coliseum" || (replay.kind === "showdown" && validPet(replay.player) && validPet(replay.enemy)
        && hasBattle({ state: replay.script?.initialState })
        && hasBattle({ state: replay.script.finalState }, replay.script.initialState.sessionId)
        && replay.script.finalState.finished && playableEvents(replay.script.events));
}

const UNCONFIRMED_CHALLENGE = "The result could not be confirmed. Reload the ladder to check your rank and remaining challenges.";

async function request<T>(url: string, init: RequestInit, valid: (value: T) => boolean, challenge = false): Promise<T> {
    const message = challenge ? UNCONFIRMED_CHALLENGE : "The Pet Ladder did not answer. Try again in a moment.";
    let response: Response;
    let data: T & { error?: string };
    try {
        response = await fetch(url, { ...init, signal: AbortSignal.timeout(challenge ? 25000 : 15000) });
        data = await response.json();
    } catch {
        throw new Error(message);
    }
    if (!response.ok || data?.error) {
        const detail = named(data?.error) ? data.error : "";
        if (challenge && response.status >= 500 && detail) throw new Error(`${detail} ${message}`);
        throw new Error(detail || message);
    }
    if (!data || !valid(data)) throw new Error(message);
    return data;
}

function post<T>(name: string, payload: Record<string, unknown>, valid: (value: T) => boolean): Promise<T> {
    return request<T>("/api/pet-ladder", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, ...payload, ...(payload.mode === "tactical" ? { warfrontRules: WARFRONT_LADDER_RULES } : {}) }),
    }, valid, payload.action === "challenge");
}

export async function fetchLadder(name: string, mode: Mode, top?: number): Promise<LadderView> {
    const q = new URLSearchParams({ mode, name, ...(top ? { top: String(top) } : {}) });
    return request<LadderView>(`/api/pet-ladder?${q.toString()}`, { method: "GET" }, data => validStanding(data, mode));
}

/** The historical tactical storage key now seals a Beastbound Warfront formation. */
export const setLadderDefense = (name: string, mode: Mode, petIds: string[], setup?: { warfrontPlan: WarfrontLadderPlan }) =>
    post<{ ok: true; defense: PetLite[]; warfrontPlan?: WarfrontLadderPlan }>(name, { action: "defense", mode, petIds, ...setup },
        data => data.ok === true && summary(data.defense) && data.defense.length === rosterSize(mode)
            && (mode !== "tactical" || !!parseWarfrontLadderPlan(data.warfrontPlan)));

export const getLadderOffer = (name: string, mode: Mode) => post<{ offer: OfferOpponent[] }>(name, { action: "offer", mode },
    ({ offer }) => Array.isArray(offer) && offer.length > 0 && offer.every(o => named(o?.id) && named(o.name)
        && (o.kind === "ai" || o.kind === "player") && rank(o.rank) && (o.village == null || typeof o.village === "string")
        && summary(o.summary)) && new Set(offer.map(o => o.id)).size === offer.length);

export async function challengeLadder(name: string, mode: Mode, targetId: string): Promise<ChallengeResult> {
    const result = await post<ChallengeResult>(name, { action: "challenge", mode, targetId },
        r => r.mode === mode && r.targetId === targetId && typeof r.won === "boolean" && rank(r.rank) && count(r.challengesLeft));
    // A damaged replay cannot reverse a recorded result or justify another spend.
    return playableReplay(result.replay, mode) ? result : { ...result, replay: { kind: "unavailable" } };
}

export const clearLadderNotify = (name: string) => post<{ ok: true }>(name, { action: "clearNotify" }, data => data.ok === true);
