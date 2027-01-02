import type { Character } from '../types/character';
import { makeId } from './utils';
import type { VillageWar } from './world-state';
import { hasPlayerSave } from './save-version';
import { economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from './economy-request-intent';
import { noteSectorPoolView, type SectorPoolView } from './sector-pool';
import { bumpSectorContractRevision } from './sector-contract';
import { runSingleFlight } from './single-flight';
import { expectGearDropReveal } from './gear-drop-store';
import { cleanOrdinaryPveEncounter, type OrdinaryPveEncounter } from '../../../shared/ordinary-pve-encounter';
import { validGatherFind } from '../../../shared/gathering';
import { isExplorableSector } from '../../../shared/world-maps';

/**
 * World-map reward settlement.
 *
 * Exploring a tile and opening an Ancient Chest both used to be computed in the
 * browser and pushed through the generic save. The save sanitizer owns every
 * field they touch — tile cards and all six premium currencies are rejected
 * outright, inventory is clamped to one net-new item per save, and
 * `totalTilesExplored` has a per-save delta of zero — so most of the reward was
 * discarded and the player saw it vanish on the next reload.
 *
 * `/api/world/explore` and `/api/world/open-chest` were already built, routed,
 * and tested for exactly this; they were simply never called. Both commit
 * through `mutatePlayerSave` (under lock:save:<name>, bypassing the sanitizer)
 * and carry a `requestId` receipt so a retry pays once.
 */

// The receipt id both endpoints dedupe on. They accept /^[A-Za-z0-9_-]{8,96}$/,
// and makeId()'s non-randomUUID fallback contains a '.', so strip and pad here
// rather than let a fallback-path request 400.
export function newWorldRewardRequestId(): string {
    const raw = makeId().replace(/[^A-Za-z0-9_-]/g, '');
    return (raw.length >= 8 ? raw : `${raw}0000000000`).slice(0, 96);
}

export type ExploreCredit = 'full' | 'tile';
export type ExternalExploreProof = { kind: 'dungeon' | 'pet'; token: string };
export type SectorExploreOutcome =
    | { kind: 'gather'; find: import('../../../shared/gathering').PendingGatherFind }
    | { kind: 'chest' }
    | { kind: 'battle'; encounter?: OrdinaryPveEncounter }
    | { kind: 'none' }
    | { kind: 'external'; source: 'dungeon' | 'pet' };

export type FieldExploreProgress = {
    missionId: string;
    runId: string;
    exploreCount: number;
    replayed: boolean;
};

export type SectorExploreResult = {
    reward?: { sector: number; xp: number; ryo: number };
    outcome?: SectorExploreOutcome;
    replayed?: boolean;
    character?: Character;
    fieldProgress?: FieldExploreProgress[];
    saveVersion?: number;
    sectorPool?: SectorPoolView;
    error?: string;
    status?: number;
    retryable?: boolean;
    reason?: string;
    /** `pending-battle-discovery`: the ambush this player already rolled and must fight first. */
    pendingBattle?: { requestId: string; sector: number; encounter?: OrdinaryPveEncounter };
};

type WorldRewardFailure = { error?: string; status?: number; retryable?: boolean; reason?: string };

function worldRewardFailure(
    error: string,
    status?: number,
    options: { committedReward?: boolean; reason?: string } = {},
): WorldRewardFailure & { error: string; retryable: boolean } {
    const reason = options.reason ?? error;
    const pendingDiscovery = reason === "pending-pet-discovery" || reason === "pending-dungeon-discovery";
    // These refusals prove an ordinary exploration never committed. An already
    // discovered chest is different: even a daily-limit/4xx refusal must keep
    // its receipt, because the payout is still owed. Retiring it only makes
    // the server's pending mirror re-import the same unpaid chest later.
    const definitive = !options.committedReward && !pendingDiscovery && reason !== "no-presence"
        && (status === 400 || status === 403 || status === 404 || status === 409 || status === 410 || status === 422);
    return {
        error,
        ...(typeof status === "number" ? { status } : {}),
        ...(options.reason ? { reason: options.reason } : {}),
        retryable: !definitive,
    };
}

export function worldRewardFailureMessage(result: WorldRewardFailure, kind: 'explore' | 'chest' = 'explore'): string {
    const reason = result.reason ?? result.error;
    const recovery = kind === 'chest'
        ? 'Your discovered chest remains saved. Reopen the map to recover it.'
        : 'Try exploring again; the same saved attempt will be reused.';
    if (reason === 'pending-find-limit') return 'Your field satchel holds 24 pending finds. Open Saved Finds on the map and collect one to keep exploring.';
    if (reason === 'daily-limit') return kind === 'chest'
        ? 'Daily chest limit reached. Resets at midnight UTC. Your discovered chest remains saved for recovery.'
        : 'Daily tile exploration limit reached (100/100). Resets at midnight UTC.';
    if (reason === 'sector-depleted') return kind === 'chest'
        ? 'This sector has been picked clean for today. Your discovered chest remains saved for recovery.'
        : 'This sector has been picked clean for today. Try another sector.';
    if (result.status === 401) return 'Your session needs to reconnect. Sign in again. ' + recovery;
    if (result.status === 429) return 'Too many exploration requests. Wait a moment. ' + recovery;
    if (reason === 'no-presence') return 'Your world connection is still reconnecting. ' + recovery;
    if (kind === 'chest' && reason === 'missing-chest-discovery') return 'The server could not confirm this discovered chest yet. ' + recovery;
    if (reason === 'sector-mismatch') return 'You are no longer in that sector. Return there before exploring.';
    if (reason === 'hospitalized') return 'Recover in the hospital before exploring again.';
    if (reason === 'battle-active' || reason === 'pending-battle-discovery') return 'Finish or resume your active battle before exploring again.';
    if (reason === 'pending-pet-choice') return 'Finish your pending wild-pet encounter before exploring again.';
    if (reason === 'pending-pet-discovery') return 'Your previous wild-pet discovery needs to be recovered first. ' + recovery;
    if (reason === 'pending-dungeon-discovery') return 'Your previous dungeon discovery needs to be recovered first. ' + recovery;
    if (kind === 'explore' && (reason === 'missing-pet-discovery' || reason === 'missing-dungeon-discovery'
        || reason === 'pet-discovery-already-used' || reason === 'dungeon-discovery-already-used')) {
        return 'That discovery is no longer available. Explore the sector again to make a new attempt.';
    }
    if (result.error && !['offline', 'explore-failed', 'chest-failed'].includes(result.error)
        && result.status !== undefined && result.status < 500) {
        return result.error + (kind === 'chest' || result.retryable ? ' ' + recovery : '');
    }
    return (kind === 'chest' ? 'The chest reward could not be confirmed right now. ' : 'The exploration could not be confirmed right now. ') + recovery;
}

const quantity = (value: number) => Number.isSafeInteger(value) && value >= 0;

function validOutcome(
    outcome: SectorExploreOutcome | undefined, sector: number, id: string,
    options: { resolveOutcome?: boolean; externalOutcomeProof?: ExternalExploreProof },
    replayedRyo: number | undefined,
): boolean {
    if (options.externalOutcomeProof) {
        return outcome?.kind === 'external' && outcome.source === options.externalOutcomeProof.kind;
    }
    // Older quiet receipts carry the payment alone. The account mirror also
    // restores external discoveries by id, without a browser's sealed token.
    if (outcome === undefined) return !options.resolveOutcome || (replayedRyo !== undefined && replayedRyo > 0);
    switch (outcome?.kind) {
        case 'external': return replayedRyo === 0 && (outcome.source === 'dungeon' || outcome.source === 'pet');
        case 'gather': return validGatherFind(outcome.find) && outcome.find.id === id && outcome.find.sector === sector;
        case 'battle': return outcome.encounter === undefined || cleanOrdinaryPveEncounter(outcome.encounter)?.sourceId === id;
        case 'chest':
        case 'none': return true;
        default: return false;
    }
}

function validLoot(loot: AncientChestLoot): boolean {
    return quantity(loot.xp) && [loot.ryo, loot.fateShards, loot.boneCharms, loot.auraStones,
        loot.auraDust, loot.chroniclePoints, loot.duplicateSaleRyo].every(n => n === undefined || quantity(n))
        && (loot.schematicIds === undefined || (Array.isArray(loot.schematicIds)
            && loot.schematicIds.every(id => typeof id === 'string' && id.trim().length > 0)))
        && [loot.cardId, loot.itemId].every(s => s === undefined || (typeof s === 'string' && s.trim().length > 0));
}

const pendingExplorations = new Map<string, Promise<SectorExploreResult>>();
const pendingChests = new Map<string, Promise<AncientChestResult>>();

async function retryWorldReward<T extends WorldRewardFailure>(request: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        const result = await request();
        // All retries replay the identical receipt. A daily limit, throttle,
        // auth refusal, or pending choice needs a later action, not a burst.
        const transient = result.error && result.retryable
            && (result.status === undefined || result.status >= 500 || result.status === 408
                || result.status === 425 || result.reason === 'no-presence');
        if (!transient || attempt >= 2) return result;
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
}

/**
 * Count an explored tile, and pay the explore ryo when the tile produced no
 * other outcome (`credit: 'full'`). A tile that turned up a chest, a wild pet,
 * the dungeon, or an ambush passes 'tile': it counts toward the daily total and
 * `totalTilesExplored`, but has never paid the ryo line on top.
 */
export async function recordSectorExplore(
    playerName: string,
    sector: number,
    credit: ExploreCredit,
    operationId: string = newWorldRewardRequestId(),
    options: { resolveOutcome?: boolean; externalOutcomeProof?: ExternalExploreProof } = {},
): Promise<SectorExploreResult> {
    const key = JSON.stringify([playerName, sector, credit, operationId, options.resolveOutcome === true,
        options.externalOutcomeProof?.kind ?? '', options.externalOutcomeProof?.token ?? '']);
    return runSingleFlight(pendingExplorations, key,
        () => retryWorldReward(() => requestSectorExplore(playerName, sector, credit, operationId, options)));
}

function validFieldProgress(progress: FieldExploreProgress[], runs: Character['serverFieldMissionRuns']): boolean {
    if (!Array.isArray(progress)) return false;
    const seen = new Set<string>();
    for (const entry of progress) {
        if (!entry || typeof entry.missionId !== 'string' || !entry.missionId.trim()
            || typeof entry.runId !== 'string' || !entry.runId.trim() || seen.has(entry.missionId)
            || !quantity(entry.exploreCount) || typeof entry.replayed !== 'boolean') return false;
        // Older saves can lack the run map. A supplied map must confirm the same contract.
        const run = runs?.[entry.missionId];
        if (runs !== undefined && (run?.missionId !== entry.missionId || run.runId !== entry.runId)) return false;
        seen.add(entry.missionId);
    }
    return true;
}

async function requestSectorExplore(
    playerName: string,
    sector: number,
    credit: ExploreCredit,
    operationId: string,
    options: { resolveOutcome?: boolean; externalOutcomeProof?: ExternalExploreProof },
): Promise<SectorExploreResult> {
    try {
        const response = await fetch('/api/world/explore', {
            method: 'POST', signal: AbortSignal.timeout(30_000), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                playerName,
                sector,
                credit,
                requestId: operationId,
                ...(options.resolveOutcome ? { resolveOutcome: true } : {}),
                ...(options.externalOutcomeProof ? { externalOutcomeProof: options.externalOutcomeProof } : {}),
            }),
        });
        const data = await response.json().catch(() => null) as
            { ok?: boolean; reward?: { sector: number; xp: number; ryo: number }; outcome?: SectorExploreOutcome; encounter?: OrdinaryPveEncounter; replayed?: boolean; character?: Character; fieldProgress?: FieldExploreProgress[]; _saveVersion?: number; sectorPool?: SectorPoolView; error?: string; reason?: string; requestId?: string; sector?: number } | null;
        // Both the payout and a 'sector-depleted' refusal carry the live pool.
        if (data?.sectorPool) noteSectorPoolView(sector, data.sectorPool);
        // The server ticks contract progress off this same explore receipt, so
        // the card in the panel is stale the moment this lands. Bump here rather
        // than at the call site: every explore path funnels through this
        // response, and a replayed one is safe to re-read (it did not tick).
        bumpSectorContractRevision();
        if (!response.ok || !data?.character || (data.ok !== undefined && data.ok !== true) || data.error) {
            const failure = worldRewardFailure(typeof data?.error === 'string' && data.error || 'explore-failed',
                response.ok ? undefined : response.status, { reason: typeof data?.reason === 'string' ? data.reason : undefined });
            const pendingBattle = data?.error === 'pending-battle-discovery'
                && typeof data.requestId === 'string' && /^[A-Za-z0-9_-]{8,96}$/.test(data.requestId)
                && typeof data.sector === 'number' && isExplorableSector(data.sector)
                && (data.encounter === undefined || cleanOrdinaryPveEncounter(data.encounter)?.sourceId === data.requestId)
                ? { requestId: data.requestId, sector: data.sector, ...(data.encounter ? { encounter: data.encounter } : {}) }
                : null;
            return pendingBattle ? { ...failure, pendingBattle } : failure;
        }
        const { reward, fieldProgress } = data;
        if (!hasPlayerSave(data, playerName) || data._saveVersion < 1
            || (data.requestId !== undefined && data.requestId !== operationId)
            || (data.replayed !== undefined && typeof data.replayed !== 'boolean')
            || (reward !== undefined && (!reward || reward.sector !== sector || !quantity(reward.ryo) || !quantity(reward.xp)))
            || !validOutcome(data.outcome, sector, operationId, options, data.replayed ? reward?.ryo : undefined)
            || (fieldProgress !== undefined && !validFieldProgress(fieldProgress, data.character.serverFieldMissionRuns))) {
            return worldRewardFailure('explore-failed');
        }
        return {
            reward: data.reward,
            outcome: data.outcome,
            replayed: data.replayed === true,
            character: data.character,
            fieldProgress,
            saveVersion: data._saveVersion,
            ...(data.sectorPool ? { sectorPool: data.sectorPool } : {}),
        };
    } catch {
        return worldRewardFailure('offline');
    }
}

export type AncientChestLoot = {
    xp: number; ryo?: number; itemId?: string; cardId?: string;
    fateShards?: number; boneCharms?: number; auraStones?: number; auraDust?: number;
    /** Chronicle Points the server paid for a card already owned. */
    chroniclePoints?: number;
    /** Ryo, already inside `ryo`, the server paid for gear already owned (its NPC sale value). */
    duplicateSaleRyo?: number;
    schematicIds?: string[];
};

export type AncientChestResult = {
    loot?: AncientChestLoot;
    /** The discovery was already paid; loot describes its saved receipt. */
    replayed?: boolean;
    character?: Character;
    saveVersion?: number;
    sectorPool?: SectorPoolView;
    error?: string;
    status?: number;
    retryable?: boolean;
    reason?: string;
};

/**
 * Roll AND commit an Ancient Chest. The server does both in one locked write,
 * so the chest is banked the moment it is found rather than on the claim click
 * — the reveal panel then shows what the player already owns instead of a
 * promise the save was about to throw away.
 */
export async function openAncientChest(
    playerName: string,
    sector: number,
    operationId: string,
    worldExploreRequestId: string,
): Promise<AncientChestResult> {
    const key = JSON.stringify([playerName, sector, operationId, worldExploreRequestId]);
    return runSingleFlight(pendingChests, key,
        () => retryWorldReward(() => requestAncientChest(playerName, sector, operationId, worldExploreRequestId)));
}

async function requestAncientChest(
    playerName: string,
    sector: number,
    operationId: string,
    worldExploreRequestId: string,
): Promise<AncientChestResult> {
    try {
        const response = await fetch('/api/world/open-chest', {
            method: 'POST', signal: AbortSignal.timeout(30_000), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, sector, requestId: operationId, worldExploreRequestId }),
        });
        const data = await response.json().catch(() => null) as
            { ok?: boolean; requestId?: string; worldExploreRequestId?: string; loot?: AncientChestLoot; replayed?: boolean; character?: Character; _saveVersion?: number; sectorPool?: SectorPoolView; error?: string; reason?: string } | null;
        if (data?.sectorPool) noteSectorPoolView(sector, data.sectorPool);
        if (!response.ok || !data?.loot || data.error || (data.ok !== undefined && data.ok !== true)
            || !hasPlayerSave(data, playerName) || data._saveVersion < 1 || !validLoot(data.loot)
            || (data.requestId !== undefined && data.requestId !== operationId)
            || (data.worldExploreRequestId !== undefined && data.worldExploreRequestId !== worldExploreRequestId)
            || (data.replayed !== undefined && typeof data.replayed !== 'boolean')) {
            // The chest already exists — it was discovered, sealed, and charged
            // to the player's daily chest limit by /world/explore. A refusal here
            // is a delay, never a verdict, so this leg never retires a payout.
            return worldRewardFailure(typeof data?.error === 'string' && data.error || 'chest-failed',
                response.ok ? undefined : response.status, { committedReward: true, reason: typeof data?.reason === 'string' ? data.reason : undefined });
        }
        // The chest opens its own reveal for this item, so the gear pop-up stays quiet
        // for it. Asked before the caller adopts the character that holds the item.
        if (data.loot.itemId) expectGearDropReveal(data.loot.itemId);
        return { loot: data.loot, replayed: data.replayed === true, character: data.character, saveVersion: data._saveVersion, ...(data.sectorPool ? { sectorPool: data.sectorPool } : {}) };
    } catch {
        return worldRewardFailure('offline', undefined, { committedReward: true });
    }
}

export type WarMissionResult = {
    completed?: number;
    character?: Character;
    saveVersion?: number;
    /** Single-use token authorizing this mission's village-war HP damage. */
    warMissionToken?: string;
    complete?: () => void;
    error?: string;
};

function missionIdentity(player: string, index: number, day: string, war: VillageWar) {
    return [player.trim().toLowerCase(), day, index, war.id, war.startedAt, war.declarationGeneration];
}

export function hasPendingWarMission(player: string, index: number, day: string, war: VillageWar): boolean {
    return !!readPendingEconomyIntent('village-war-mission', missionIdentity(player, index, day, war));
}

export async function claimWarMissionServer(
    playerName: string, missionIndex: number, missionDay: string, war: VillageWar,
): Promise<WarMissionResult> {
    const intent = pendingEconomyIntent('village-war-mission', missionIdentity(playerName, missionIndex, missionDay, war));
    const { id, startedAt, declarationGeneration } = war;
    try {
        const response = await fetch('/api/village/war-mission', {
            method: 'POST', signal: AbortSignal.timeout(30_000), headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, missionIndex, missionDay, requestId: intent.requestId,
                war: { id, startedAt, declarationGeneration } }),
        });
        const data = await response.json().catch(() => null) as {
            ok?: boolean; requestId?: string; completed?: number; character?: Character;
            _saveVersion?: number; warMissionToken?: string; error?: string;
        } | null;
        if (!response.ok) {
            if (data?.error && economyIntentSettled(response.status, data)) intent.complete();
            return { error: data?.error || 'war-mission-failed' };
        }
        if (data?.ok !== true || data.error || data.requestId !== intent.requestId
            || !hasPlayerSave(data, playerName) || data._saveVersion < 1
            || data.completed !== missionIndex + 1 || data.character.villageWarMissionDate !== missionDay
            || !Number.isSafeInteger(data.character.villageWarMissionsCompleted)
            || (data.character.villageWarMissionsCompleted ?? 0) < data.completed
            || !war.villages.includes(data.character.village)
            || typeof data.warMissionToken !== 'string' || !data.warMissionToken.trim()) {
            return { error: 'war-mission-failed' };
        }
        // Leave the intent recoverable across a reload until the HP write
        // confirms a hit, or the server says it cannot be applied.
        return { completed: data.completed, character: data.character, saveVersion: data._saveVersion,
            warMissionToken: data.warMissionToken, complete: intent.complete };
    } catch {
        return { error: 'offline' };
    }
}
