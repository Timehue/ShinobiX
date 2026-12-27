/*
 * One gear step drop for one player, tied to one source event (a tower run, a
 * clan boss assault). Used where the source settles outside a single save write,
 * so the drop needs its own once only receipt.
 *
 * The hit is decided from the event id alone, so every retry gives the same
 * answer. The receipt commits in the same save write as the item, so a retry
 * after a lost write grants it once.
 */
import { createHash } from 'node:crypto';
import { safeName } from './_utils.js';
import { mutatePlayerSave } from './save/_mutate-player-save.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict } from './save/_projected-write.js';
import { LockContendedError } from './_lock.js';
import { appendSettlementReceipt, inspectSettlementReceipt, SERVER_SETTLEMENT_RECEIPT_LIMIT } from './_settlement-receipts.js';
import { receiptAbsenceProvable } from './_save-debit-saga.js';
import { gearRoll, pickGearDrop } from './_gear-drops.js';
import { keyedSchematicRoll, rollSchematicDrops, schematicDropPossible } from './_schematic-drops.js';
import { grantItemIds } from '../shared/stacked-materials.js';

/** True when the event id lands inside `chanceBp` basis points. Deterministic. */
export function gearDropHit(eventId: string, chanceBp: number): boolean {
    return gearRoll(eventId) < chanceBp / 10_000;
}

/** A busy save can lose the lock or the write race; try a few times before giving up. */
const MAX_ATTEMPTS = 5;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function settleGearDropForPlayer(input: {
    playerName: string;
    eventId: string;
    chanceBp: number;
    /** When the event began. A receipt can only have been written after this, which is what lets a missing receipt prove "never paid". */
    notBefore: number;
}, backoffMs = 60): Promise<GearDropSettlement> {
    const slug = safeName(input.playerName);
    // A boss also rolls a schematic (api/_schematic-drops.ts), on its own chance.
    const gearHit = gearDropHit(input.eventId, input.chanceBp);
    if (!slug || (!gearHit && !schematicDropPossible('boss', keyedSchematicRoll(input.eventId)))) return {};
    // Safe to repeat: the hit is fixed by the event id and the receipt commits with the item.
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await settleOnce(slug, input.eventId, input.notBefore, gearHit);
        } catch (error) {
            const busy = error instanceof LockContendedError || isPlayerSaveVersionConflict(error);
            if (!busy || attempt >= MAX_ATTEMPTS) throw error;
            await pause(backoffMs * attempt + Math.floor(Math.random() * backoffMs));
        }
    }
}

export type GearDropSettlement = { itemId?: string; schematics?: string[] };

async function settleOnce(slug: string, eventId: string, notBefore: number, gearHit: boolean): Promise<GearDropSettlement> {
    const requestId = `geardrop_${createHash('sha256').update(eventId).digest('hex').slice(0, 32)}`;
    const fingerprint = `gear-drop:${eventId}`;
    const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<GearDropSettlement>(slug, ({ character }) => {
        const unwritten = { ok: true as const, write: false, character, value: {} as GearDropSettlement };
        const inspected = inspectSettlementReceipt(character, requestId, fingerprint);
        if (inspected.status !== 'fresh') return unwritten;
        // The receipt list keeps only the newest 50. Once this event's receipt could have
        // rolled off, "no receipt" no longer proves "not paid", so a replay must not pay again.
        if (!receiptAbsenceProvable(inspected.receipts, SERVER_SETTLEMENT_RECEIPT_LIMIT, 'settledAt', notBefore)) return unwritten;
        const itemId = gearHit ? pickGearDrop(character) : null;
        const schematics = rollSchematicDrops(character.level, 'boss', keyedSchematicRoll(eventId));
        if (!itemId && !schematics.length) return unwritten;
        const inventory = Array.isArray(character.inventory) ? [...(character.inventory as string[]), ...(itemId ? [itemId] : [])] : (itemId ? [itemId] : []);
        const value: GearDropSettlement = { ...(itemId ? { itemId } : {}), ...(schematics.length ? { schematics } : {}) };
        const granted = schematics.length ? grantItemIds({ ...character, inventory }, schematics) : { ...character, inventory };
        return {
            ok: true as const,
            character: appendSettlementReceipt(granted, inspected.receipts, {
                requestId, fingerprint, value, settledAt: Date.now(),
            }),
            value,
        };
    }));
    return out.ok ? out.value : {};
}
