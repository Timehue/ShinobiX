import { capturePlayerSession } from "../authFetch";
import type { Character } from "../types/character";
import type { Pet, PetBreedingSession } from "../types/pet";

import { confirmedEconomySave, economyCharacterMatches, economyIntentSettled, pendingEconomyIntent, type EconomyIntent } from "./economy-request-intent";

type ApiErrorBody = { error?: string; message?: string };

// The breeding routes (api/pet/breeding-start.ts, breeding-hatch.ts) answer
// most refusals with a stable kebab-case code and no message. Those codes are
// for the code, not the player, so each one is shown as a sentence that says
// what to do; a refusal that carries its own message is shown as sent.
const BREEDING_ERROR_COPY: Readonly<Record<string, string>> = {
    "invalid-breeding-request": "That breeding request was incomplete. Choose two parents and try again.",
    "player-save-not-found": "Your save could not be found. Log in again, then reopen the Shinobi Hatchery.",
    "breeding-request-already-completed": "This pairing request was already used. Refresh the Shinobi Hatchery to see its current state.",
    "breeding-uses-changed": "Breeding uses have changed. Check the remaining uses and confirm the pairing again.",
    "breeding-starts-disabled": "The Shinobi Hatchery is not accepting new pairings right now. Try again later.",
    "parents-must-be-distinct": "Choose two different companions as parents.",
    "parent-not-owned": "One of those parents is no longer in your roster. Refresh the Shinobi Hatchery and choose again.",
    "element-mismatch": "Both parents must share an element. Choose two companions of the same element.",
    "breeding-request-conflict": "This pairing conflicts with an earlier request. Refresh the Shinobi Hatchery and try again.",
    "invalid-hatch-request": "That hatch request was incomplete. Refresh the Shinobi Hatchery and try again.",
    "breeding-session-not-found": "This egg is no longer in your Shinobi Hatchery. Refresh to see its current state.",
    "egg-not-ready": "The egg is not ready to hatch yet. Wait for its timer to finish, then try again.",
    "hatch-requirements-incomplete": "This egg needs more gameplay time in Sanctuary before it can hatch.",
    "hatch-deferred-active-battle": "Your egg is ready. It will hatch after your current battle finishes.",
    "pairing-produced-no-egg": "This pairing did not produce an egg.",
    "sealed-breeding-result-missing": "This egg's details could not be loaded. Refresh the Shinobi Hatchery and try again.",
    "sealed-breeding-template-missing": "This egg's companion could not be found. Refresh the Shinobi Hatchery and try again.",
    "invalid-trait-cord": "Choose which parent's trait the Trait Cord carries.",
};
/** The ordinary traits a coast Trait Cord can carry (api/pet/_owned-pet.ts traitCordCarries): Guardian is mythic-only. */
export const TRAIT_CORD_TRAITS: readonly string[] = ["Loyal", "Aggressive", "Swift", "Lucky", "Battleborn"];
const UNKNOWN_BREEDING_ERROR = "The Shinobi Hatchery could not complete that request. Refresh and try again.";

function requestSignal(signal?: AbortSignal): AbortSignal {
    const timeout = AbortSignal.timeout(12_000);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

const UNCONFIRMED = "Your Hatchery request could not be confirmed. Retry the same pairing or check your egg in Sanctuary.";

async function parse<T extends { ok: true }>(current: () => boolean, response: Response, intent?: EconomyIntent): Promise<T> {
    const body = await response.json().catch(() => null) as (T & ApiErrorBody) | null;
    if (!current()) throw new Error("The player changed. Reopen the Shinobi Hatchery.");
    if (!response.ok) {
        if (intent && economyIntentSettled(response.status, body)) intent.complete();
        const reported = body && (body.message || body.error);
        const copy = typeof reported !== "string" ? ""
            : Object.hasOwn(BREEDING_ERROR_COPY, reported) ? BREEDING_ERROR_COPY[reported]
            : /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(reported) ? UNKNOWN_BREEDING_ERROR
            : reported;
        throw new Error(copy || UNCONFIRMED);
    }
    if (body?.ok !== true || body.error) throw new Error(UNCONFIRMED);
    return body;
}

export type BreedingStatusResponse = {
    ok: true;
    session: PetBreedingSession | null;
    serverTime: number;
    character: Character;
    _saveVersion: number;
};

function validSession(session: PetBreedingSession | null | undefined): boolean {
    return session === null || (!!session && typeof session.sessionId === "string" && !!session.sessionId
        && (session.state === "egg" || session.state === "breeding")
        && Array.isArray(session.parentNames) && session.parentNames.length === 2 && session.parentNames.every(name => typeof name === "string")
        && Array.isArray(session.parentIds) && session.parentIds.length === 2 && session.parentIds.every(id => typeof id === "string" && id.trim())
        && session.parentIds[0] !== session.parentIds[1]
        && (session.requirements == null || (Array.isArray(session.requirements)
            && session.requirements.every(r => Number.isFinite(r?.progress) && Number.isFinite(r?.target))))
        && Number.isSafeInteger(session.readyAt) && session.readyAt >= 0 && session.readyAt <= 8.64e15);
}

function checkedStatus<T extends BreedingStatusResponse>(data: T, player: string): T {
    const saved = data.character?.petBreeding;
    const shown = data.session;
    if (!economyCharacterMatches(data.character, player) || !Number.isSafeInteger(data._saveVersion) || data._saveVersion < 0
        || !Number.isSafeInteger(data.serverTime) || data.serverTime <= 0 || !validSession(data.session)
        || !validSession(saved ?? null) || shown?.sessionId !== saved?.sessionId
        || shown?.state !== saved?.state || shown?.readyAt !== saved?.readyAt
        || shown?.parentElement !== saved?.parentElement || shown?.incubationRemainingMs !== saved?.incubationRemainingMs
        || shown?.parentIds.some((id, index) => id !== saved?.parentIds[index])) {
        throw new Error(UNCONFIRMED);
    }
    return data;
}

export async function fetchBreedingStatus(playerName: string, signal?: AbortSignal): Promise<BreedingStatusResponse> {
    const current = capturePlayerSession();
    const response = await fetch(`/api/pet/breeding/status?playerName=${encodeURIComponent(playerName)}`, { signal: requestSignal(signal), cache: "no-store" });
    return checkedStatus(await parse<BreedingStatusResponse>(current, response), playerName);
}

type PairingResult = BreedingStatusResponse & { eggProduced: boolean; replayed: boolean };

export async function startPetBreeding(args: {
    playerName: string;
    parent1Id: string;
    parent2Id: string;
    requestId?: string;
    expectedUses?: [number, number];
    /** A coast Trait Cord: the egg takes this parent's ordinary trait. */
    traitCord?: "parent1" | "parent2";
}): Promise<PairingResult> {
    // A retry after a reload may already see the deducted uses. Keep its
    // identity tied to the parents and the cord, independent of their counters.
    const intent = args.requestId ? undefined : pendingEconomyIntent("pet-progress",
        ["breeding", args.playerName.trim().toLowerCase(), args.parent1Id, args.parent2Id, args.traitCord ?? ""]);
    const requestId = intent?.requestId ?? args.requestId;
    const current = capturePlayerSession();
    const response = await fetch("/api/pet/breeding/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...args, requestId }),
        signal: requestSignal(),
    });
    const data = checkedStatus(await parse<PairingResult>(current, response, intent), args.playerName);
    const { session, character } = data;
    // A previous failed pairing may be recovered while a different egg is incubating.
    if (!confirmedEconomySave(data, args.playerName) || typeof data.replayed !== "boolean" || typeof data.eggProduced !== "boolean"
        || !Array.isArray(character.petBreedingReceipts) || !character.petBreedingReceipts.includes(`start:${requestId}`)
        || (data.eggProduced ? session?.parentIds[0] !== args.parent1Id || session.parentIds[1] !== args.parent2Id
            : !data.replayed && session !== null)) throw new Error(UNCONFIRMED);
    intent?.complete();
    return data;
}

export async function advancePetIncubation(playerName: string, activity: { id: string; active: boolean; elapsedMs: number }, signal?: AbortSignal): Promise<BreedingStatusResponse> {
    const current = capturePlayerSession();
    const response = await fetch('/api/pet/breeding/status', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerName, activity }), signal: requestSignal(signal) });
    return checkedStatus(await parse<BreedingStatusResponse>(current, response), playerName);
}

type HatchResult = { ok: true; pet: Pet; destination: "roster" | "sanctuary"; character: Character; replayed: boolean; _saveVersion: number };

export async function hatchPetBreeding(args: { playerName: string; sessionId: string; acknowledgeReveal?: boolean }): Promise<HatchResult> {
    const data = await parse<HatchResult>(capturePlayerSession(), await fetch("/api/pet/breeding/hatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args),
        signal: requestSignal(),
    }));
    const receipts = data.character?.petBreedingHatchReceipts;
    if (!confirmedEconomySave(data, args.playerName) || typeof data.replayed !== "boolean" || !data.pet?.id
        || (data.destination !== "roster" && data.destination !== "sanctuary")
        || !Array.isArray(receipts) || !receipts.some(entry => entry?.sessionId === args.sessionId && entry.petId === data.pet.id)) {
        throw new Error(UNCONFIRMED);
    }
    return data;
}
