import type { Character } from '../types/character';
import { runSingleFlight } from './single-flight';
import { MAX_WILD_SECTOR } from "../../../shared/sector-geo";
import { hasPlayerSave } from './save-version';

export class DungeonProbeError extends Error {
    readonly retryable: boolean;
    readonly status?: number;
    readonly reason?: string;

    constructor(message: string, retryable: boolean, status?: number, reason?: string) {
        super(message);
        this.name = "DungeonProbeError";
        this.retryable = retryable;
        this.status = status;
        this.reason = reason;
    }
}

function dungeonProbeFailure(message: string, status?: number, reason?: string): DungeonProbeError {
    const retryable = reason !== 'daily-limit' && (status === undefined || status >= 500
        || status === 401 || status === 408 || status === 425 || status === 429 || reason === 'no-presence');
    return new DungeonProbeError(message, retryable, status, reason);
}

export function dungeonProbeFailureMessage(error: unknown): string {
    if (!(error instanceof DungeonProbeError)) return 'The hidden-dungeon search could not be verified. Try exploring again to recover your saved attempt.';
    if (error.reason === 'daily-limit') return 'Daily hidden-dungeon search limit reached (100/100). Resets at midnight UTC.';
    if (error.status === 401) return 'Your session needs to reconnect. Sign in again, then explore to recover your saved attempt.';
    if (error.status === 429) return 'Too many exploration requests. Wait a moment, then try again; your saved attempt will be reused.';
    if (!error.retryable) return error.message;
    return error.message + ' Try exploring again; your saved attempt will be reused.';
}

import { rememberTrail } from './trail-invite';
import { medallionName } from '../../../shared/model-medallions';

export async function mutateDungeonRunServer(playerName: string, action: 'start' | 'settle' | 'abandon', token = '', presentationEventId?: string, relayCode?: string): Promise<{ character: Character; token: string; _saveVersion: number; alreadyApplied: boolean; gearDropItemId?: string; medallion?: string }> {
    const response = await fetch('/api/dungeon/run', { method: 'POST', signal: AbortSignal.timeout(30_000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName, action, token, relayCode, ...(action === 'start' && presentationEventId ? { presentationEventId } : {}) }) });
    const data = await response.json().catch(() => null) as { ok?: boolean; character?: Character; token?: string; error?: string; alreadyApplied?: boolean; _saveVersion?: number; gearDrop?: { itemId?: string }; medallionId?: string } | null;
    if (!response.ok || !data || data.ok !== true || data.error || !hasPlayerSave(data, playerName) || data._saveVersion < 1
        || (data.alreadyApplied !== undefined && typeof data.alreadyApplied !== 'boolean')
        || typeof data.token !== 'string' || !data.token.trim()
        || (action === 'start' ? data.character.activeDungeonRun?.token !== data.token
            : data.token !== token || data.character.activeDungeonRun?.token === token)) {
        throw new Error(typeof data?.error === 'string' && data.error || 'Dungeon run could not be verified.');
    }
    // A repeated start resumes the existing run. Only a newly accepted
    // invitation reserved a seat with this code.
    if (action === 'start' && relayCode && !data.alreadyApplied) rememberTrail('dungeon', playerName, relayCode);
    const gearDropItemId = typeof data.gearDrop?.itemId === 'string' && data.gearDrop.itemId ? data.gearDrop.itemId : undefined;
    const medallion = medallionName(data.medallionId);
    return { character: data.character, token: data.token, _saveVersion: data._saveVersion, alreadyApplied: data.alreadyApplied === true,
        ...(gearDropItemId ? { gearDropItemId } : {}), ...(medallion ? { medallion } : {}) };
}

type DungeonProbeResult = {
    character: Character;
    requestId: string;
    found: boolean;
    token: string;
    sector: number;
    resolved: boolean;
    worldExploreRequestId?: string;
    _saveVersion?: number;
};

const pendingDungeonProbes = new Map<string, Promise<DungeonProbeResult>>();

export async function probeFreeDungeonServer(playerName: string, sector: number, requestId: string): Promise<DungeonProbeResult> {
    if (!/^[A-Za-z0-9_-]{8,96}$/.test(requestId)) {
        throw new DungeonProbeError('The dungeon attempt has no stable recovery id.', false);
    }
    // Map recovery and Explore can ask for the same receipt simultaneously.
    // Share their retry sequence to avoid unnecessary contention on the save.
    return runSingleFlight(pendingDungeonProbes, JSON.stringify([playerName, sector, requestId]), async () => {
        for (let attempt = 0; ; attempt++) {
            try {
                return await requestFreeDungeonProbe(playerName, sector, requestId);
            } catch (error) {
                const transient = error instanceof DungeonProbeError && error.retryable
                    && (error.status === undefined || error.status >= 500 || error.status === 408
                        || error.status === 425 || error.reason === 'no-presence');
                if (!transient || attempt >= 2) throw error;
                // Exact-id replay recovers a committed roll without another attempt.
                // Authentication and rate limits need their own recovery, not a burst.
                await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
            }
        }
    });
}

async function requestFreeDungeonProbe(playerName: string, sector: number, requestId: string): Promise<DungeonProbeResult> {
    let response: Response;
    try {
        response = await fetch('/api/dungeon/run', {
            method: 'POST', signal: AbortSignal.timeout(30_000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerName, action: 'probe-free', sector, requestId }),
        });
    } catch {
        throw dungeonProbeFailure('The hidden-dungeon server is unreachable.');
    }
    const data = await response.json().catch(() => null) as {
        ok?: boolean;
        character?: Character;
        requestId?: string;
        found?: boolean;
        token?: string;
        sector?: number;
        exploreReceiptId?: string;
        worldExploreRequestId?: string;
        resolved?: boolean;
        error?: string;
        reason?: string;
        _saveVersion?: number;
    } | null;
    if (!response.ok) {
        // Older servers omit the presence reason during a rolling deployment.
        const reason = data?.reason ?? (data?.error === 'Your world presence is not ready — give it a moment and try again.'
            ? 'no-presence' : data?.error);
        throw dungeonProbeFailure(data?.error || 'The hidden-dungeon search could not be verified.', response.status, reason);
    }
    if (!data || (data.ok !== undefined && data.ok !== true) || !hasPlayerSave(data, playerName)
        || data._saveVersion < 1 || data.error || (data.resolved !== undefined && typeof data.resolved !== 'boolean')) {
        throw dungeonProbeFailure('The hidden-dungeon search could not be verified.');
    }
    if (typeof data.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,96}$/.test(data.requestId)) {
        throw dungeonProbeFailure('The dungeon server omitted the recovery id.');
    }
    const active = data.character.activeDungeonRun && typeof data.character.activeDungeonRun === 'object'
        ? data.character.activeDungeonRun as Record<string, unknown>
        : null;
    const sealedSector = data.sector ?? active?.sector;
    if (typeof sealedSector !== 'number' || !Number.isSafeInteger(sealedSector) || sealedSector < 1 || sealedSector > MAX_WILD_SECTOR) {
        throw dungeonProbeFailure('The Dungeon location could not be loaded.');
    }
    if (typeof data.found !== 'boolean' || (data.found && (typeof data.token !== 'string' || !data.token.trim()))
        || (!data.found && data.token !== undefined && data.token !== '')) {
        throw dungeonProbeFailure('The dungeon server returned an incomplete discovery.');
    }
    const boundRequestId = data.exploreReceiptId ?? data.worldExploreRequestId
        ?? (typeof active?.exploreReceiptId === 'string' ? active.exploreReceiptId : undefined);
    if (boundRequestId !== undefined && (typeof boundRequestId !== 'string' || !/^[A-Za-z0-9_-]{8,96}$/.test(boundRequestId))) {
        throw dungeonProbeFailure('The dungeon server omitted the exploration recovery id.');
    }
    return {
        character: data.character,
        requestId: data.requestId,
        found: data.found,
        token: data.token ?? '',
        sector: sealedSector,
        resolved: data.resolved === true,
        ...(boundRequestId ? { worldExploreRequestId: boundRequestId } : {}),
        _saveVersion: data._saveVersion,
    };
}
