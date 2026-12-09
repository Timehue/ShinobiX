/*
 * The coast brokers' common goods (docs/coast-of-exiles-plan.md, 7; the stock is
 * shared/coast-broker-catalog.ts). Built on the Catacombs shop pattern
 * (api/catacombs/_shop.ts):
 *
 *   "goodId in"      the browser names a good; its price, item, count and weekly
 *                    limit come from the catalog, and it must be on offer this week.
 *   "Standing"       Trusted with the broker's faction, worked out by the server.
 *   "One save write" the Tide Coin debit, the item and the receipt are one
 *                    `mutatePlayerSave`, so a purchase is whole or absent.
 *   "Weekly counts"  a row per player and week, written after the save commits
 *                    while the shop lock is still held.
 *
 * The same `requestId` sent again returns the first answer and charges nothing.
 */
import { createHash, randomInt } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanPointWeekKey } from '../_clan-points.js';
import { recordEconomyTxn } from '../_economy.js';
import { inventoryGrowthBlock } from '../_inventory-capacity.js';
import { safeLogValue } from '../_safe-log.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { addOwned } from '../craft/_forge.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { mutatePlayerSave, type PlayerCharacter, type PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { grantItemIds, heldUnits, isStackedMaterialId, ITEM_STACK_KEY_CAP, ITEM_STACK_MAX } from '../../shared/stacked-materials.js';
import { COAST_FACTIONS, COAST_FACTION_NAMES, cleanCoastPledge, coastFactionBareName, isCoastFaction, type CoastFaction } from '../../shared/coast-factions.js';
import {
    COAST_BROKER_MIN_STANDING, COAST_KEPT_GOOD_MAX, COAST_SPECIALTY_GOODS, cleanCoastGoods, coastBlindStockPool, coastBrokerGood, coastBrokerOffers,
    coastSpecialtyGood, type CoastBrokerGood, type CoastSpecialtyGood,
} from '../../shared/coast-broker-catalog.js';
import { coastFactionTotals } from './_faction.js';
import { parseQuestLines } from '../quests/_record.js';

/** A count row outlives its week by a week, then the store drops it. */
export const COAST_BROKER_COUNT_TTL_SEC = 14 * 24 * 60 * 60;
const COUNT_TTL_SEC = COAST_BROKER_COUNT_TTL_SEC;
const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

export const coastBrokerLockKey = (slug: string) => `coast-broker:${slug}`;
export const coastBrokerCountKey = (slug: string, week: string) => `coast-broker:${slug}:${week}`;
export const coastBrokerWeekOf = (at: number) => clanPointWeekKey(new Date(at));
const weekOf = coastBrokerWeekOf;

export async function readCoastBrokerCounts(key: string): Promise<Record<string, number>> {
    const raw = await kv.get<unknown>(key);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([id, count]) => [id, whole(count)]));
}

export type CoastBrokerShelf = CoastBrokerGood & { name: string; bought: number; remaining: number };
export type CoastBrokerView = {
    tideCoins: number;
    brokers: Array<{ faction: CoastFaction; name: string; standing: number; open: boolean; pledged: boolean; goods: CoastBrokerShelf[]; specialty: CoastSpecialtyShelf[] }>;
    /** Specialty goods the player keeps until used. */
    kept: ReturnType<typeof cleanCoastGoods>;
};
export type CoastSpecialtyShelf = CoastSpecialtyGood & { bought: number; remaining: number };

/** Every broker's offers this week with the caller's counts, or null when they have no save. */
export async function listCoastBrokers(slug: string, now = Date.now()): Promise<CoastBrokerView | null> {
    const save = await kv.get<{ character?: Record<string, unknown>; questLines?: unknown }>(`save:${slug}`);
    if (!save?.character) return null;
    const week = weekOf(now);
    const counts = await readCoastBrokerCounts(coastBrokerCountKey(slug, week));
    const totals = coastFactionTotals(save);
    const pledge = cleanCoastPledge(save.character.coastPledge)?.faction ?? null;
    return {
        tideCoins: whole(save.character.tideCoins),
        kept: cleanCoastGoods(save.character.coastGoods),
        brokers: COAST_FACTIONS.map((faction) => ({
            faction, name: COAST_FACTION_NAMES[faction], standing: totals[faction], open: totals[faction] >= COAST_BROKER_MIN_STANDING,
            pledged: pledge === faction,
            specialty: COAST_SPECIALTY_GOODS.filter((good) => good.faction === faction).map((good) => {
                const bought = counts[good.id] ?? 0;
                return { ...good, bought, remaining: Math.max(0, good.weekly - bought) };
            }),
            goods: coastBrokerOffers(faction, week).map((good) => {
                const bought = counts[good.id] ?? 0;
                return { ...good, name: ITEM_CATALOG[good.itemId]?.name ?? good.itemId, bought, remaining: Math.max(0, good.weekly - bought) };
            }),
        })),
    };
}

export type CoastBrokerRefusal = { ok: false; status: number; errorCode: string; error: string };
export type CoastBrokerPurchase =
    | { ok: true; good: CoastBrokerGood | CoastSpecialtyGood; drawn?: { itemId: string; count: number }; bought: number; remaining: number; tideCoins: number; character: PlayerCharacter; _saveVersion: number; replayed: boolean }
    | CoastBrokerRefusal;
const refusal = (status: number, errorCode: string, error: string): CoastBrokerRefusal => ({ ok: false, status, errorCode, error });

export function grantCoastBrokerItem(character: PlayerCharacter, itemId: string, count: number): { ok: true; character: PlayerCharacter } | CoastBrokerRefusal {
    const entry = ITEM_CATALOG[itemId];
    if (!entry) return refusal(409, 'not-configured', 'That good is not in the item catalog.');
    if (isStackedMaterialId(itemId) || !entry.stackable) {
        return { ok: true, character: grantItemIds(character, Array.from({ length: count }, () => itemId)) };
    }
    const stacks = Array.isArray(character.itemStacks) ? character.itemStacks as Array<Record<string, unknown>> : [];
    const hasStack = stacks.some((stack) => stack?.itemId === itemId);
    if (heldUnits(character, itemId) + count > ITEM_STACK_MAX || (!hasStack && stacks.length >= ITEM_STACK_KEY_CAP)) {
        return refusal(409, 'stack-full', 'You cannot hold any more of that.');
    }
    return { ok: true, character: addOwned(character, itemId, count, true) };
}

/** Buy one of a broker's goods. Safe to repeat with the same `requestId`. */
export async function buyCoastBrokerGood(order: { slug: string; goodId: unknown; requestId: string }, now = Date.now()): Promise<CoastBrokerPurchase> {
    const { slug } = order;
    const common = coastBrokerGood(order.goodId);
    const specialty = common ? null : coastSpecialtyGood(order.goodId);
    const good = common ?? specialty;
    if (!good || !isCoastFaction(good.faction)) return refusal(400, 'unknown-good', 'No broker sells that.');
    const week = weekOf(now);
    const countKey = coastBrokerCountKey(slug, week);
    const digest = createHash('sha256').update(`${slug}:${order.requestId}`).digest('hex').slice(0, 40);
    const receiptId = `coast-broker-${digest}`;
    const fingerprint = `coast-broker:${good.id}`;

    return withKvLock(coastBrokerLockKey(slug), async () => {
        const counts = await readCoastBrokerCounts(countKey);
        const bought = counts[good.id] ?? 0;
        const out: { refused: CoastBrokerRefusal | null } = { refused: null };
        const stop = (why: CoastBrokerRefusal): PlayerSaveMutation<never> => { out.refused = why; return { ok: false, status: why.status, error: why.error }; };

        const saved = await mutatePlayerSave<{ replayed: boolean; drawn?: { itemId: string; count: number } }>(slug, ({ character, record }) => {
            const seen = inspectSettlementReceipt(character, receiptId, fingerprint);
            if (seen.status === 'replay') {
                const drawn = seen.receipt.value?.drawn as { itemId?: unknown; count?: unknown } | undefined;
                return { ok: true, character, write: false, value: { replayed: true,
                    ...(drawn && typeof drawn.itemId === 'string' ? { drawn: { itemId: drawn.itemId, count: whole(drawn.count) } } : {}) } };
            }
            if (seen.status === 'conflict') return stop(refusal(409, 'request-conflict', 'That request was already used for a different purchase.'));
            if (seen.status !== 'fresh') return stop(refusal(409, 'receipt-invalid', 'The stored purchase receipts could not be read.'));
            if (common && !coastBrokerOffers(good.faction, week).some((offer) => offer.id === good.id)) {
                return stop(refusal(409, 'not-on-offer', 'That broker is not selling it this week.'));
            }
            // Specialty goods are for the broker's own pledged members (owner ruling, plan 5.3).
            if (specialty && cleanCoastPledge(character.coastPledge)?.faction !== good.faction) {
                return stop(refusal(403, 'not-pledged', `Only those pledged to the ${coastFactionBareName(good.faction)} can buy that.`));
            }
            if (specialty?.quest && !parseQuestLines(record.questLines).done[specialty.quest.id]) {
                return stop(refusal(403, 'quest-required', `Finish ${specialty.quest.title} first.`));
            }
            const totals = coastFactionTotals({ character, questLines: record.questLines });
            const standing = totals[good.faction];
            if (standing < COAST_BROKER_MIN_STANDING) {
                return stop(refusal(403, 'standing', `The ${coastFactionBareName(good.faction)} sell to people they trust. You need ${COAST_BROKER_MIN_STANDING} standing with them.`));
            }
            if (bought >= good.weekly) return stop(refusal(409, 'limit-reached', 'You have bought all of that for this week.'));
            const coins = whole(character.tideCoins);
            if (coins < good.price) return stop(refusal(409, 'insufficient-coins', `You need ${good.price} Tide Coins.`));
            const paid = { ...character, tideCoins: coins - good.price };
            let drawn: { itemId: string; count: number } | undefined;
            let granted: { ok: true; character: PlayerCharacter } | CoastBrokerRefusal;
            if (common) granted = grantCoastBrokerItem(paid, common.itemId, common.count);
            else if (specialty!.reward.kind === 'kept') {
                const kept = cleanCoastGoods(character.coastGoods);
                const id = specialty!.reward.good;
                if ((kept[id] ?? 0) >= COAST_KEPT_GOOD_MAX) return stop(refusal(409, 'stack-full', 'You cannot carry any more of those.'));
                granted = { ok: true, character: { ...paid, coastGoods: { ...kept, [id]: (kept[id] ?? 0) + 1 } } };
            } else {
                // Blind Stock: one ordinary good from a broker the player has dealt with, drawn by the server.
                const pool = coastBlindStockPool(totals).filter((itemId) => ITEM_CATALOG[itemId]);
                if (!pool.length) return stop(refusal(409, 'empty-stock', 'There is nothing in the stock yet.'));
                const itemId = pool[randomInt(pool.length)];
                drawn = { itemId, count: 1 };
                granted = grantCoastBrokerItem(paid, itemId, 1);
            }
            if (!granted.ok) return stop(granted);
            const grew = inventoryGrowthBlock(character, granted.character);
            if (grew) return stop(refusal(grew.status, grew.reason, grew.error));
            return {
                ok: true,
                character: appendSettlementReceipt(granted.character, seen.receipts, { requestId: receiptId, fingerprint, value: { goodId: good.id, ...(drawn ? { drawn } : {}) }, settledAt: now }),
                value: { replayed: false, ...(drawn ? { drawn } : {}) },
                afterCommit: async () => {
                    const written = await kv.set(countKey, { ...counts, [good.id]: bought + 1 }, { ex: COUNT_TTL_SEC }).catch(() => null);
                    if (written === null) console.error('[coast/broker] purchase count not written', safeLogValue(`${slug}:${good.id}`));
                },
            };
        });
        if (!saved.ok) return out.refused ?? refusal(saved.status, saved.code ?? 'save-failed', saved.error);
        const tideCoins = whole(saved.character.tideCoins);
        const count = bought + (saved.value.replayed ? 0 : 1);
        if (!saved.value.replayed) {
            void recordEconomyTxn({ txnId: receiptId, player: slug, currency: 'tideCoins', delta: -good.price, source: 'coast.broker', balanceAfter: tideCoins }, { list: false });
        }
        return { ok: true, good, ...(saved.value.drawn ? { drawn: saved.value.drawn } : {}), bought: count, remaining: Math.max(0, good.weekly - count), tideCoins, character: saved.character, _saveVersion: saved._saveVersion, replayed: saved.value.replayed };
    }, { failClosed: true });
}
