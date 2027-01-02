import type { BuildingAction, BuildingReceipt, BuildingWorldView } from '../../../shared/sector-building-types';
import type { Character } from '../types/character';
import { confirmedEconomySave, economyIntentSettled } from './economy-request-intent';
import { noteServerTime } from './server-clock';

export type BuildingReply = {
    ok: boolean; view?: BuildingWorldView; character?: Character; _saveVersion?: number;
    receipt?: BuildingReceipt; replayed?: boolean; error?: string; retryable?: boolean;
};

function validView(view: BuildingWorldView | undefined): view is BuildingWorldView {
    return !!view && Number.isSafeInteger(view.sector) && Number.isSafeInteger(view.saveVersion) && view.saveVersion >= 0
        && Number.isFinite(view.serverNow) && Array.isArray(view.progress?.receipts) && Array.isArray(view.buildings)
        && view.buildings.every(detail => typeof detail?.building?.id === 'string' && detail.standing
            && Array.isArray(detail.shared?.reports) && Array.isArray(detail.services)
            && Array.isArray(detail.materials) && Array.isArray(detail.recipes));
}

function confirmedOrder(data: BuildingReply, player: string, action: BuildingAction) {
    const receipt = data.receipt;
    // A replay follows the player to their current sector. Match it to the
    // original counter and request even if the visible sector has changed.
    return confirmedEconomySave(data, player) && !!receipt
        && receipt.buildingId === action.buildingId && receipt.action === action.action && receipt.requestId === action.requestId
        && typeof receipt.id === 'string' && !!receipt.id && typeof receipt.message === 'string' && !!receipt.message.trim()
        && (receipt.buildingName === undefined || typeof receipt.buildingName === 'string')
        && !!receipt.reward && [receipt.reward.ryo, receipt.reward.boneCharms, receipt.reward.fateShards]
            .every(value => Number.isSafeInteger(value) && value >= 0)
        && (data.replayed === undefined || typeof data.replayed === 'boolean')
        && validView(data.view) && data.view.saveVersion >= (data._saveVersion ?? 0);
}

export async function requestBuildings(playerName: string, sector: number, signal?: AbortSignal, action?: BuildingAction): Promise<BuildingReply> {
    const sentAt = Date.now();
    const controller = signal ? undefined : new AbortController();
    const timeout = controller && setTimeout(() => controller.abort(), 20_000);
    try {
        const requestSignal = signal ?? controller?.signal;
        const response = await fetch(action ? '/api/sector/buildings' : `/api/sector/buildings?${new URLSearchParams({ playerName, sector: String(sector) })}`,
            action ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName, ...action }), signal: requestSignal }
                : { signal: requestSignal });
        const data = await response.json();
        if (!response.ok) return {
            ok: false, error: typeof data?.error === 'string' && data.error ? data.error : 'The keeper could not update the counter book.',
            retryable: !economyIntentSettled(response.status, data),
        };
        if (data?.ok !== true || data.error || (!action && (!validView(data.view) || data.view.sector !== sector))) {
            return { ok: false, error: 'The counter book could not be read.', retryable: true };
        }
        if (action && !confirmedOrder(data, playerName, action)) {
            return { ok: false, error: 'The work response was incomplete. Retry the same request to recover it.', retryable: true };
        }
        noteServerTime(data.serverNow, sentAt);
        return data;
    } catch (error) {
        if (signal?.aborted) throw error;
        return { ok: false, error: 'The connection was interrupted. Retry the same request to check whether it was recorded.', retryable: true };
    } finally {
        clearTimeout(timeout);
    }
}
