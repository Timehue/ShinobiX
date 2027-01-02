import { capturePlayerSession } from '../authFetch';
import { FRACTURE_TEMPLATES } from '../../../shared/fracture-chain';
import { gatheringTool } from '../../../shared/gathering-tools';
import type { Character } from '../types/character';
import type { ResourceReceipt, ResourcePublicAttempt } from '../../../shared/resource-gathering';
import { RESOURCE_ITEMS } from '../../../shared/resource-items';
import { confirmedEconomySave, pendingEconomyIntent, readPendingEconomyIntent, economyIntentSettled } from './economy-request-intent';
export type ResourceResponse = {
    nodes?: Record<string, import('../../../shared/shared-resource-node').SharedResourceNodeView>; sector?: number;
    refined?: { itemId: string; count: number }; unconfirmedAttemptId?: string;
    ok: boolean; error?: string; character?: Character; _saveVersion?: number; receipt?: ResourceReceipt; attempt?: ResourcePublicAttempt; nodeId?: string;
    worldBossHollowShard?: { harvested: boolean; heldHollowShards: number; totalMined: number; pointsPerShard: number; filledTiers: number; maxTiers: number; damageDealtReductionPct: number; damageReceivedBonusPct: number; crystalNodeCount: number };
};
function requestParts(body: Record<string, unknown>) {
    return [body.action, body.playerName, body.nodeId, body.mode, body.itemId, body.quantity];
}

export function hasPendingRefinement(playerName: string, itemId: string, quantity: number): boolean {
    return !!readPendingEconomyIntent('resource-gathering', requestParts({ action: 'refine', playerName, itemId, quantity }));
}

function validAttempt(active: ResourcePublicAttempt): boolean {
    return typeof active.id === 'string' && !!active.id && typeof active.nodeId === 'string' && !!active.nodeId
        && ['mining', 'fishing', 'woodcutting', 'harvesting'].includes(active.activity)
        && (active.mode === 'active' || active.mode === 'relaxed')
        && Number.isSafeInteger(active.startedAt) && Number.isSafeInteger(active.expiresAt) && active.expiresAt > active.startedAt
        && Number.isSafeInteger(active.template) && active.template >= 0
        && (active.activity !== 'mining' || active.template < FRACTURE_TEMPLATES.length);
}

function validReceipt(receipt: ResourceReceipt): boolean {
    const won = receipt.outcome === 'success';
    return typeof receipt.id === 'string' && !!receipt.id
        && ['mining', 'fishing', 'woodcutting', 'harvesting'].includes(receipt.activity)
        && ['success', 'failed', 'cancelled', 'expired'].includes(receipt.outcome)
        && Number.isSafeInteger(receipt.xp) && receipt.xp >= 0 && Number.isFinite(receipt.performance)
        && typeof receipt.toolBroke === 'boolean'
        && (won ? typeof receipt.itemId === 'string' && !!receipt.itemId : receipt.itemId === undefined)
        && (receipt.count === undefined || (Number.isSafeInteger(receipt.count) && receipt.count > 0));
}

function confirmsRequest(body: Record<string, unknown>, result: ResourceResponse | null, id: unknown): boolean {
    if (result?.ok !== true || result.error || typeof body.playerName !== 'string' || !confirmedEconomySave(result, body.playerName)) return false;
    if (body.action === 'refine') {
        const item = RESOURCE_ITEMS.find(row => row.id === body.itemId && row.activity === 'mining' && row.grade > 0);
        return !!item && result.refined?.itemId === item.family && result.refined.count === Number(body.quantity) * (item.grade + 1);
    }
    if (body.action === 'equip') {
        const tool = gatheringTool(body.itemId);
        const equipment = result.character?.equipment;
        return !!tool && !!equipment && (equipment[tool.slot] === tool.id) !== (body.unequip === true);
    }
    const active = result.character?.resourceGathering?.active;
    if (active && !validAttempt(active)) return false;
    const receipt = result.receipt;
    if (receipt && (!validReceipt(receipt) || (id && receipt.id !== id) || active?.id === receipt.id)) return false;
    const shard = result.worldBossHollowShard;
    if (shard && (receipt?.activity !== 'mining' || receipt.outcome !== 'success'
        || typeof receipt.worldBossEventId !== 'string' || !receipt.worldBossEventId
        || typeof shard.harvested !== 'boolean' || !Number.isSafeInteger(shard.heldHollowShards) || shard.heldHollowShards < 0
        || !Number.isSafeInteger(shard.pointsPerShard) || shard.pointsPerShard < 1)) return false;
    if (body.action === 'status') return !receipt || !body.nodeId || !result.nodeId || result.nodeId === body.nodeId;
    // A retried start can return an already completed attempt. Resolving and
    // cancelling always need the final result for this exact request.
    if (receipt) return receipt.id === id;
    return body.action === 'start' && !!active && active.id === id
        && active.nodeId === body.nodeId && active.mode === body.mode
        && (!result.attempt || result.attempt.id === id);
}

export async function resourceRequest(body: Record<string, unknown>): Promise<ResourceResponse> {
    const current = capturePlayerSession();
    const intent = body.action === 'start' || body.action === 'refine' ? pendingEconomyIntent('resource-gathering', requestParts(body)) : null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
        const response = await fetch('/api/world/resource', { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...body, ...(['start', 'status'].includes(String(body.action)) ? { miningGameVersion: 2 } : {}), ...(intent ? { requestId: intent.requestId } : {}) }) });
        const result = await response.json().catch(() => null) as ResourceResponse | null;
        if (!current()) return { ok: false, error: 'Your session changed. Reopen gathering.' };
        const id = intent?.requestId ?? body.requestId;
        if (response.ok && body.action !== 'nodes' && !confirmsRequest(body, result, id)) {
            if (body.action === 'refine') return { ok: false, error: 'Refining is unconfirmed. Retry to recover the same batch.' };
            if (body.action === 'equip') return { ok: false, error: 'Could not confirm your tool. Check your equipment and retry.' };
            return { ok: false, unconfirmedAttemptId: typeof id === 'string' ? id : undefined,
                error: 'Check gathering again to recover the same attempt.' };
        }
        if (!result) return { ok: false, error: 'Connection interrupted. Retry to recover the same attempt.' };
        if (intent && economyIntentSettled(response.status, result)) intent.complete();
        if (!response.ok || result.ok !== true) return { ok: false, error: typeof result.error === 'string' ? result.error : undefined };
        if (body.action === 'status' && result.receipt) {
            // A lost start may be settled before the status read. Retire only
            // the matching admission so the next deliberate retry is fresh.
            for (const mode of ['active', 'relaxed']) {
                const pending = readPendingEconomyIntent('resource-gathering', requestParts({ action: 'start',
                    playerName: body.playerName, nodeId: result.nodeId ?? body.nodeId, mode }));
                if (pending?.requestId === result.receipt.id) pending.complete();
            }
        }
        const active = result.character?.resourceGathering?.active;
        if (body.action === 'status' && active) {
            const pending = readPendingEconomyIntent('resource-gathering', ['start', body.playerName, active.nodeId, active.mode, undefined, undefined]);
            if (pending?.requestId === active.id) {
                // Finish the original admission journal before the restored attempt is played.
                const recovered = await resourceRequest({ action: 'start', playerName: body.playerName, nodeId: active.nodeId, mode: active.mode });
                if (recovered.ok) return recovered;
            }
        }
        return result;
    } catch { return { ok: false, error: controller.signal.aborted ? 'Connection timed out. Retry to recover the same attempt.' : 'Connection interrupted. Retry to recover the same attempt.' }; }
    finally { clearTimeout(timeout); }
}
