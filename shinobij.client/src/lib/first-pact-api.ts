import type {
    FirstPactProgress,
    FirstPactMainBeat,
    FirstPactAftermathId,
} from "../../../shared/first-pact-contract";
import type { JourneyArtGain, JourneyCompanionRecord, JourneyPoint } from "../../../shared/first-pact-journey";
import type { Character } from "../types/character";
import { hasPlayerSave } from "./save-version";
import { timedJsonPostInit } from "./json-post-init";
import type { Pet } from "../types/pet";

type FirstPactAction = "state" | "enter" | "accept-stable-quest" | "advance-main" | "enter-finding" | "visit-aftermath" | "checkpoint"
    | "exhibition-start" | "exhibition-draft" | "exhibition-order" | "exhibition-swap" | "exhibition-abandon"
    | "replay-unbroken-start" | "replay-unbroken-abandon";

/** Orin's Stable Exhibition as the server sees it. Every pet here is a
 *  server-built rental; the screen only ever sends their ids back. */
export type FirstPactExhibitionView = {
    runId: string;
    status: "drafting" | "active" | "won" | "lost";
    round: number;
    length: number;
    pool: Pet[];
    team: Pet[];
    offered: Pet[] | null;
    nextRoundId: string | null;
};

/** Closing the crossing credits titles and Aura Stones server-side. They ride
 *  back on that one response so the epilogue can name what was earned -- the
 *  client is told, never asked, and still decides nothing.
 *
 *  Character and save version travel together so the owning screen can apply
 *  the authoritative reward atomically through App's normal version fence. */
export type FirstPactGrant = {
    grantedTitles?: string[];
    grantedAuraStones?: number;
    character?: Character;
    _saveVersion?: number;
};

type FirstPactPostResult =
    | ({ progress: FirstPactProgress; exhibition?: FirstPactExhibitionView | null } & FirstPactGrant)
    | { error: string; progress?: FirstPactProgress; exhibition?: FirstPactExhibitionView | null };

/** Both the road and battle recovery read these fields before the first render.
 * A missing journey is valid for a first arrival or a battle predating the road. */
export function hasPactProgress(p?: FirstPactProgress): p is FirstPactProgress {
    const j = p?.journey;
    const point = (at: JourneyPoint) =>
        typeof at?.area === "string" && !!at.area && Number.isSafeInteger(at.x) && at.x >= 0
        && Number.isSafeInteger(at.y) && at.y >= 0;
    return !!p && typeof p.mainStep === "string" && !!p.mainStep && Number.isInteger(p.standingCourt?.round)
        && Array.isArray(p.flags) && Array.isArray(p.replays?.battleProofs)
        && (j == null || (Number.isSafeInteger(j.revision) && j.revision >= 0 && point(j.position) && point(j.refuge)
            && (j.fight == null || (typeof j.fight.sessionId === "string" && !!j.fight.sessionId.trim()))
            && (j.scene == null || (typeof j.scene.id === "string" && !!j.scene.id && Number.isSafeInteger(j.scene.page) && j.scene.page >= 0))
            && [j.party, j.members, j.scenes, j.notes, j.cleared, j.seenJobs].every(Array.isArray)
            && j.party.every(key => typeof key === "string" && key) && new Set(j.party).size === j.party.length
            && j.members.every(member => typeof member?.key === "string" && member.key && Number.isSafeInteger(member.level) && member.level > 0)));
}

/** An unavailable companion may have no record. Incomplete stats or arts
 * should offer a reload instead of breaking the whole journey panel. */
export function hasJourneyCompanions(value: unknown): value is JourneyCompanionRecord[] {
    const art = (a: JourneyArtGain) => typeof a?.name === "string" && typeof a.effect === "string"
        && Number.isInteger(a.level) && typeof a.mastery === "boolean" && typeof a.signature === "boolean";
    return Array.isArray(value) && value.every((row: JourneyCompanionRecord) =>
        typeof row?.key === "string" && !!row.key && typeof row.name === "string"
        && typeof row.element === "string" && typeof row.role === "string"
        && Number.isInteger(row.level) && row.level > 0 && [row.hp, row.attack, row.defense, row.speed].every(Number.isFinite)
        && Array.isArray(row.arts) && row.arts.every(art) && (row.next == null || art(row.next)))
        && new Set(value.map(row => row.key)).size === value.length;
}

export function exhibitionOf(value: unknown): FirstPactExhibitionView | null {
    const view = value as FirstPactExhibitionView | null;
    const rentals = (pets: Pet[]) => Array.isArray(pets) && pets.every(p => typeof p?.id === "string" && p.id);
    return typeof view?.runId === "string" && view.runId && ["drafting", "active", "won", "lost"].includes(view.status)
        && Number.isInteger(view.round) && view.round >= 0 && Number.isInteger(view.length) && view.length >= view.round
        && rentals(view.team) && rentals(view.pool) && (view.offered == null || rentals(view.offered)) ? view : null;
}

async function firstPactPost(
    playerName: string,
    action: FirstPactAction,
    extra: Record<string, unknown> = {},
): Promise<FirstPactPostResult> {
    try {
        const response = await fetch("/api/first-pact/state", timedJsonPostInit({ playerName, action, ...extra }));
        const data = await response.json().catch(() => null) as {
            ok?: boolean;
            progress?: FirstPactProgress;
            error?: string;
            grantedTitles?: unknown;
            grantedAuraStones?: unknown;
            character?: unknown;
            _saveVersion?: unknown;
            exhibition?: unknown;
        } | null;
        const progress = hasPactProgress(data?.progress) ? data.progress : undefined;
        const exhibition = exhibitionOf(data?.exhibition);
        if (!response.ok || data?.ok !== true || !progress) {
            return {
                error: typeof data?.error === "string" && data.error || "The Celestial record did not answer.",
                ...(progress ? { progress } : {}),
                // A refused Exhibition action carries the run as it stands.
                ...(data?.exhibition !== undefined ? { exhibition } : {}),
            };
        }
        const record = progress.mainStep === "complete" || progress.journey?.closed || progress.journey?.veteran
            ? { progress, exhibition } : { progress };
        if (!hasPlayerSave(data, playerName) || data._saveVersion <= 0) return record;
        const titles = Array.isArray(data.grantedTitles)
            ? data.grantedTitles.filter((t): t is string => typeof t === "string" && !!t.trim())
            : [];
        const stones = data.grantedAuraStones;
        return {
            ...record,
            character: data.character as Character,
            _saveVersion: data._saveVersion,
            ...(titles.length ? { grantedTitles: titles } : {}),
            ...(typeof stones === "number" && Number.isSafeInteger(stones) && stones > 0 ? { grantedAuraStones: stones } : {}),
        };
    } catch {
        return { error: "Network error. The Sunken Court could not be reached." };
    }
}

export const fetchFirstPactProgress = (playerName: string) => firstPactPost(playerName, "state");
export const enterFirstPact = (playerName: string) => firstPactPost(playerName, "enter");
export const acceptFirstPactStableQuest = (playerName: string) => firstPactPost(playerName, "accept-stable-quest");
export const advanceFirstPactMain = (playerName: string, beat: FirstPactMainBeat) => firstPactPost(playerName, "advance-main", { beat });
/** Spend Court Standing on one writ's finding. Only the id travels: the price
 *  and the reserve that keeps the Balancing reachable are the server's. */
export const enterFirstPactFinding = (playerName: string, writId: string) =>
    firstPactPost(playerName, "enter-finding", { writId });
export const visitFirstPactAftermath = (playerName: string, aftermathId: FirstPactAftermathId) =>
    firstPactPost(playerName, "visit-aftermath", { aftermathId });

/** Orin's Stable Exhibition. Rentals and trades are named by id only. */
export const startFirstPactExhibition = (playerName: string) => firstPactPost(playerName, "exhibition-start");
export const draftFirstPactExhibition = (playerName: string, petIds: string[]) => firstPactPost(playerName, "exhibition-draft", { petIds });
export const orderFirstPactExhibition = (playerName: string, petIds: string[]) => firstPactPost(playerName, "exhibition-order", { petIds });
export const tradeFirstPactExhibition = (playerName: string, outPetId: string, inPetId: string) =>
    firstPactPost(playerName, "exhibition-swap", { outPetId, inPetId });
export const abandonFirstPactExhibition = (playerName: string) => firstPactPost(playerName, "exhibition-abandon");
/** Court Replays: begin or abandon an Unbroken attempt at the Balancing. */
export const startFirstPactUnbroken = (playerName: string, hard: boolean) => firstPactPost(playerName, "replay-unbroken-start", { hard });
export const abandonFirstPactUnbroken = (playerName: string) => firstPactPost(playerName, "replay-unbroken-abandon");

export function checkpointFirstPact(
    playerName: string,
    position: { x: number; y: number },
) {
    return firstPactPost(playerName, "checkpoint", { position });
}
