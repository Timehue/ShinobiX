import type { TowerHostLoadout, TowerSession } from "./towers-api";
import { WORLD_CRISIS_FETCH_TIMEOUT_MS } from "./world-crisis";
import { isWorldCrisis80Village, WORLD_CRISIS_80_ID, WORLD_CRISIS_80_VILLAGES, worldCrisis80EncounterForVillage, type WorldCrisis80Projection } from "../../../shared/world-crisis-80";
import type { ShowdownStateView, ShowdownTurnResponse } from "../../../shared/pet-showdown-contract";
import { hasBattle, matchesRoster } from "./showdown-response";
import { isTowerBoard } from "./tower-board";
import { hasPlayerSave } from "./save-version";

export function isReckoningProjection(value: unknown): value is WorldCrisis80Projection {
    const board = value as WorldCrisis80Projection | null;
    return board?.crisisId === WORLD_CRISIS_80_ID && ["armed", "dormant", "active", "resolved"].includes(board.status)
        && Number.isSafeInteger(board.revision) && Number.isFinite(board.globalProgressPercent)
        && Number.isFinite(board.totalDefenses) && Number.isFinite(board.totalTarget)
        && WORLD_CRISIS_80_VILLAGES.every(village => {
            const entry = board.villages?.[village];
            return typeof entry?.attackersActive === "boolean" && [entry.defenses, entry.target, entry.shinobiDefenses,
                entry.companionDefenses, entry.progressPercent, entry.integrityPercent, entry.remaining].every(Number.isFinite);
        });
}

export function isReckoningDefense(session: unknown, runId: string, player: string, sourceId?: string): session is TowerSession {
    if (!isTowerBoard(session, runId, player)) return false;
    const bound = session.worldCrisis80;
    return bound?.crisisId === WORLD_CRISIS_80_ID && isWorldCrisis80Village(bound.village)
        && bound.sourceId === worldCrisis80EncounterForVillage(bound.village).sourceId
        && (!sourceId || bound.sourceId === sourceId);
}

export function isPursuitPack(state: ShowdownStateView, team?: string[]) {
    return hasBattle({ state }) && state.format === "3v3" && state.player.length === 3 && state.enemy.length === 3
        && (!team?.length || matchesRoster(team, state))
        && WORLD_CRISIS_80_VILLAGES.some(v => worldCrisis80EncounterForVillage(v).petPackName === state.enemyTeamName);
}

export function confirmedPursuitTurn(response: ShowdownTurnResponse, team: string[]) {
    if (!isPursuitPack(response.state, team)) return false;
    if (!response.state.finished) return true;
    const defense = (response as { worldCrisis80?: { contributed?: unknown; reason?: unknown; village?: unknown; crisis?: unknown } }).worldCrisis80;
    return !!defense && isWorldCrisis80Village(defense.village) && isReckoningProjection(defense.crisis)
        && response.state.enemyTeamName === worldCrisis80EncounterForVillage(defense.village).petPackName
        && (defense.reason === "front-closed"
            ? response.state.outcome === "win" && defense.contributed === false
            : defense.contributed === (response.state.outcome === "win"));
}

async function jsonPost<T>(url: string, body: Record<string, unknown>): Promise<T> {
    const response = await fetch(url, {
        method: "POST", signal: AbortSignal.timeout(30_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null) as ({ error?: string; ok?: boolean } & T) | null;
    if (!response.ok || !payload || payload.ok !== true) throw new Error(payload?.error ?? "The crisis authority did not answer.");
    return payload;
}

/** `fresh` reads back the caller's own action; see fetchWorldCrisis. */
export async function fetchWorldCrisis80(options: { fresh?: boolean } = {}): Promise<WorldCrisis80Projection | null> {
    try {
        const response = await fetch(options.fresh ? "/api/world-crisis-80?fresh=1" : "/api/world-crisis-80", {
            cache: "no-store",
            signal: AbortSignal.timeout(WORLD_CRISIS_FETCH_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        const payload = await response.json() as { crisis?: WorldCrisis80Projection };
        return isReckoningProjection(payload.crisis) ? payload.crisis : null;
    } catch {
        return null;
    }
}

export async function startWorldCrisis80Combat(input: {
    playerName: string;
    sourceId: string;
    requestId: string;
    hostLoadout?: TowerHostLoadout;
}): Promise<{ runId: string; session: TowerSession }> {
    const entry = await jsonPost<{ runId: string; session: TowerSession }>("/api/world-crisis-80/combat-start", input);
    if (!isReckoningDefense(entry.session, entry.runId, input.playerName, input.sourceId)) {
        throw new Error("The ledger defense could not be confirmed. Retry this deployment.");
    }
    return entry;
}

export async function settleWorldCrisis80Combat(runId: string, playerName: string): Promise<unknown> {
    const result = await jsonPost<{ settled: boolean; path: string; character?: unknown; _saveVersion?: number }>(
        "/api/world-crisis-80/combat-settle", { runId, playerName });
    if (!result.settled || result.path !== "shinobi" || !hasPlayerSave(result, playerName)) {
        throw new Error("The ledger defense result could not be confirmed. Retry from the battle.");
    }
    return result;
}

export async function startWorldCrisis80PetBattle(input: {
    playerName: string;
    sourceId: string;
    petIds: string[];
}): Promise<{ state: ShowdownStateView }> {
    const result = await jsonPost<{ state: ShowdownStateView; worldCrisis80?: { village?: unknown } }>("/api/pet/showdown", { action: "world-crisis-80", ...input });
    const village = result.worldCrisis80?.village;
    if (!isWorldCrisis80Village(village) || !isPursuitPack(result.state, input.petIds)) {
        throw new Error("The pursuit pack or your selected team could not be confirmed.");
    }
    const sealed = worldCrisis80EncounterForVillage(village);
    if (sealed.petSourceId !== input.sourceId || result.state.enemyTeamName !== sealed.petPackName) {
        throw new Error("That pursuit pack belongs to another village.");
    }
    return result;
}
