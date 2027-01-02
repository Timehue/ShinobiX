import { isPlayableWildSector } from "../../../shared/sector-geo";
import { HUNT_QUALITY_MIN, HUNT_QUALITY_MAX } from "../../../shared/hunt-opening";
import { economyCharacterMatches } from "./economy-request-intent";
import type { Character } from "../types/character";
import type { HuntSign } from "./hunt-encounter";

export type WorldHuntTrailView = {
    missionId: string;
    runId?: string;
    progress: number;
    requiredTracks: number;
    quality: number;
    ready: boolean;
    sector: number;
    sign?: HuntSign | null;
    decisionId?: string;
    packPending?: boolean;
    packSettled?: boolean;
    packLossApplied?: boolean;
    targetDefeated?: boolean;
    claimable?: boolean;
};

export type WorldHuntState = {
    ok: boolean;
    reason?: string;
    error?: string;
    missionId?: string;
    choiceId?: string;
    sector?: number;
    decisionId?: string;
    quality?: number;
    progress?: number;
    requiredTracks?: number;
    ambush?: boolean;
    nextSector?: number;
    opening?: "cornered" | "even" | "enraged";
    migrated?: boolean;
    acceptedMissionIds?: string[];
    missionProgress?: Record<string, number>;
    character?: Character;
    _saveVersion?: number;
    state?: WorldHuntTrailView | null;
};

type HuntRequest = {
    playerName: string;
    action: "accept" | "state" | "choose" | "abandon";
    missionId: string;
    sector?: number;
    choiceId?: string;
};

const text = (s: unknown) => typeof s === "string" && s.trim().length > 0;
const quality = (n: number) => Number.isSafeInteger(n) && n >= HUNT_QUALITY_MIN && n <= HUNT_QUALITY_MAX;

function validSign(sign: HuntSign): boolean {
    return [sign.id, sign.kicker, sign.prose].every(text)
        && Array.isArray(sign.choices) && sign.choices.length === 2
        && sign.choices.every(c => c && [c.id, c.label, c.detail].every(text) && typeof c.risk === "string"
            && c.outcome && quality(c.outcome.quality) && typeof c.outcome.advances === "boolean"
            && Number.isFinite(c.outcome.ambushChance) && c.outcome.ambushChance >= 0 && c.outcome.ambushChance <= 1)
        && sign.choices[0].id !== sign.choices[1].id;
}

// The map and the Guild share these mirrors. Never replace them with a partial
// response, an unrelated save or a sign that cannot actually be played.
function confirmedTrail(body: WorldHuntState, request: HuntRequest): boolean {
    const { missionId, action } = request;
    const { state, acceptedMissionIds: ids, missionProgress: progress } = body;
    if (!Number.isSafeInteger(body._saveVersion) || !(Number(body._saveVersion) > 0)
        || (body.character !== undefined && !economyCharacterMatches(body.character, request.playerName))
        || (body.missionId !== undefined && body.missionId !== missionId)
        || !Array.isArray(ids) || !ids.every(text)
        || !progress || typeof progress !== "object" || Array.isArray(progress)
        || !Object.values(progress).every(n => Number.isSafeInteger(n) && n >= 0)) return false;

    const cleared = body.reason === "already-claimed-today";
    if (state === null) return !ids.includes(missionId)
        && (action === "state" || action === "abandon" || (action === "accept" && cleared));
    if (!state || !ids.includes(missionId) || cleared || action === "abandon"
        || state.missionId !== missionId || !isPlayableWildSector(state.sector)
        || !Number.isSafeInteger(state.progress) || !Number.isSafeInteger(state.requiredTracks)
        || state.progress < 0 || state.progress >= state.requiredTracks
        || state.ready !== (state.progress === state.requiredTracks - 1)
        || !quality(state.quality) || (state.runId !== undefined && !text(state.runId))
        || [state.targetDefeated, state.claimable, state.packPending, state.packSettled]
            .some(flag => flag !== undefined && typeof flag !== "boolean")
        || (state.sign != null && (state.ready || !validSign(state.sign)))) return false;

    const pending = state.packPending === true;
    const complete = state.claimable || state.targetDefeated;
    if (pending && (!text(state.decisionId) || state.packSettled)) return false;
    if (complete && (!state.ready || pending)) return false;
    if (progress[missionId] !== state.progress && !(complete && progress[missionId] === state.requiredTracks)) return false;
    if (action !== "choose") return true;

    // A pending ambush parks the marker at the sign. A settled replay can
    // lead away from that sign but must never start the same fight again.
    return body.progress === state.progress && body.ambush === pending
        && (body.choiceId === undefined || body.choiceId === request.choiceId)
        && (body.sector === undefined || body.sector === request.sector)
        && body.nextSector !== undefined && isPlayableWildSector(body.nextSector)
        && (pending ? state.sector === request.sector && body.decisionId === state.decisionId
            : state.sector === body.nextSector);
}

export async function postWorldHunt(params: HuntRequest): Promise<WorldHuntState> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
        const response = await fetch("/api/missions/hunt-trail", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(params),
            signal: controller.signal,
        });
        const body = await response.json() as WorldHuntState | null;
        if (!response.ok || body?.ok !== true) {
            const error = typeof body?.error === "string" && body.error.trim()
                ? body.error : "The Hunter Guild could not complete that request. Try again in a moment.";
            if (response.status === 409 && body?.ok === false && body.reason === "already-claimed-today"
                && confirmedTrail(body, params)) return { ...body, error };
            return { ok: false, error };
        }
        if (confirmedTrail(body, params)) return body;
        return { ok: false, error: "The Guild could not confirm this trail. Reopen the board to check its progress." };
    } catch {
        return { ok: false, error: "The Hunter Guild could not be reached. Check your connection and try again." };
    } finally {
        clearTimeout(timer);
    }
}
