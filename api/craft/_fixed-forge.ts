import type { PlayerCharacter, PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { appendSettlementReceipt, inspectSettlementReceipt, ownReceiptValue, parseSettlementRequestId } from '../_settlement-receipts.js';

/** Keys and cores convert a fixed set of inputs. Keep the answer in the
 * existing general settlement history, apart from craft achievement credit. */
export function settleFixedForge(
    character: PlayerCharacter,
    rawId: unknown,
    recipe: string,
    apply: () => PlayerSaveMutation<Record<string, unknown>>,
): PlayerSaveMutation<Record<string, unknown>> {
    // Older clients submit no id. They still receive the original single conversion.
    if (rawId === undefined) return apply();
    const requestId = parseSettlementRequestId(rawId);
    if (!requestId) return { ok: false, status: 400, error: 'Invalid forge request.' };
    const fingerprint = 'forge:' + recipe;
    const prior = inspectSettlementReceipt(character, requestId, fingerprint);
    if (prior.status === 'invalid') return { ok: false, status: 503, error: 'The forge history is unavailable.' };
    if (prior.status === 'conflict') return { ok: false, status: 409, error: 'This request belongs to a different recipe.' };
    if (prior.status === 'replay') {
        const value = ownReceiptValue(prior.receipt.value, ['shardsSpent', 'coresForged']);
        return { ok: true, character, value: { ...value, replayed: true }, write: false };
    }
    const result = apply();
    if (!result.ok) return result;
    return {
        ...result,
        character: appendSettlementReceipt(result.character, prior.receipts, {
            requestId, fingerprint, value: result.value, settledAt: Date.now(),
        }),
    };
}
