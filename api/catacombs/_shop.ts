/**
 * The Hollow Shard shop (plan, section 6): Hollow Shards in, materials, card
 * packs and named rolls out.
 *
 *   "itemId in"        the browser names a shelf; the price, the reward and the
 *                      limit all come from shared/catacombs-shop-catalog.ts.
 *   "Period limits"    how many of a shelf a player has bought this week or this
 *                      month is a row in the store, not a field on the save.
 *   "One transaction" the debit, reward, receipt and period count commit
 *                     together through `mutatePlayerSave`.
 *
 * A purchase carries the browser's `requestId`. Sending the same one again
 * returns what the first one granted: nothing is charged, nothing is rolled
 * again, and the limit does not move.
 *
 * A retry can also repair an older missing count from the matching receipts.
 * The count survives when those receipts roll out of the player's history.
 */
import { createHash, randomInt } from 'node:crypto';
import { clanPointMonthKey, clanPointWeekKey } from '../_clan-points.js';
import { recordEconomyTxn } from '../_economy.js';
import { recordForgedItem } from '../_forged-item-registry.js';
import { inventoryGrowthBlock } from '../_inventory-capacity.js';
import { safeLogValue } from '../_safe-log.js';
import { appendSettlementReceipt, inspectSettlementReceipt, readSettlementReceipts, type ServerSettlementReceipt } from '../_settlement-receipts.js';
import { sanitizeUserText } from '../_text-moderation.js';
import { getActiveSilence } from '../admin/moderation.js';
import { applyCardPackOpen, cardPackCost, type CardDuplicateConversion, type CardDuplicateRefund } from '../card-clash/_pack.js';
import { chronicleUnlocked } from '../card-clash/_starter-cards.js';
import { addOwned } from '../craft/_forge.js';
import { buildNamedItem, makeNamedForgeReceipt, rollNamedForge } from '../craft/_named.js';
import { CREATOR_ITEM_CAP } from '../craft/named.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { mutatePlayerSave, type PlayerCharacter, type PlayerSaveMutation, type PlayerSaveRecord } from '../save/_mutate-player-save.js';
import { CATACOMBS_SHOP_ITEMS, catacombsShopItem, type CatacombsShopItem } from '../../shared/catacombs-shop-catalog.js';
import { NAMED_ITEM_LEVEL_REQ } from '../../shared/item-level-gate.js';
import { grantItemIds, heldUnits, isStackedMaterialId, ITEM_STACK_KEY_CAP, ITEM_STACK_MAX } from '../../shared/stacked-materials.js';
import { parseSchematicItemId } from '../../shared/schematic-roll.js';
import { catacombsDepsOf, type CatacombsDeps } from './_run.js';

/** A count row outlives its month by two weeks, then the store drops it. */
const COUNT_TTL_SEC = 45 * 24 * 60 * 60;

const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

export const catacombsShopLockKey = (slug: string) => `catacombs-shop:${slug}`;
export const catacombsShopCountKey = (slug: string, periodKey: string) => `catacombs-shop:${slug}:${periodKey}`;

/** The week or month a purchase made at `at` counts against. */
export function catacombsShopPeriodKey(kind: CatacombsShopItem['limit']['kind'], at: number): string {
    const date = new Date(at);
    return kind === 'weekly' ? clanPointWeekKey(date) : clanPointMonthKey(date);
}

type Counts = Record<string, number>;

async function readCounts(kv: ReturnType<typeof catacombsDepsOf>['kv'], key: string): Promise<Counts> {
    return countsFrom(await kv.get<unknown>(key));
}

function countsFrom(raw: unknown): Counts {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([id, count]) => [id, whole(count)]));
}

/** What a purchase granted, for the browser to show. */
export type CatacombsShopReveal =
    | { kind: 'items'; itemId: string; count: number }
    | { kind: 'cardPack'; pack: 'epic' | 'legendary'; cards: string[]; converted: CardDuplicateConversion[]; refund: CardDuplicateRefund }
    /** `item` is the forged piece's definition, or null when a replay can no longer find it on the save. */
    | { kind: 'namedRoll'; gear: 'weapon' | 'armor'; itemId: string; item: Record<string, unknown> | null };

// A committed receipt is evidence even if the separate count write failed.
// Historic purchases can outlive the receipt list, so never reduce a stored count.
function shelfCount(stored: Counts, item: CatacombsShopItem, at: number, receipts: ServerSettlementReceipt[]) {
    const kind = item.limit.kind, period = catacombsShopPeriodKey(kind, at);
    const ids = new Set<string>();
    for (const row of receipts) {
        if (row.fingerprint === `catacombs-shop:${item.id}` && row.value.itemId === item.id
            && row.requestId.startsWith('catacombs-shop-') && catacombsShopPeriodKey(kind, row.settledAt) === period)
            ids.add(row.requestId);
    }
    return Math.max(stored[item.id] ?? 0, ids.size);
}

export type CatacombsShopShelf = CatacombsShopItem & { bought: number; remaining: number };

/** The shelves with the caller's counts for this week and month, or null when they have no save. */
export async function listCatacombsShop(slug: string, deps: CatacombsDeps = {}): Promise<{ shards: number; items: CatacombsShopShelf[] } | null> {
    const { kv, now } = catacombsDepsOf(deps);
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    if (!save?.character) return null;
    const at = now();
    const receipts = readSettlementReceipts(save.character) ?? [];
    const [week, month] = await Promise.all([
        readCounts(kv, catacombsShopCountKey(slug, catacombsShopPeriodKey('weekly', at))),
        readCounts(kv, catacombsShopCountKey(slug, catacombsShopPeriodKey('monthly', at))),
    ]);
    return {
        shards: whole(save.character.hollowShards),
        items: CATACOMBS_SHOP_ITEMS.map((item) => {
            const bought = shelfCount(item.limit.kind === 'weekly' ? week : month, item, at, receipts);
            return { ...item, bought, remaining: Math.max(0, item.limit.count - bought) };
        }),
    };
}

export type CatacombsShopRefusal = { ok: false; status: number; errorCode: string; error: string };
export type CatacombsShopPurchase =
    | {
        ok: true; item: CatacombsShopItem; bought: number; remaining: number; shards: number;
        character: PlayerCharacter; _saveVersion: number; reveal: CatacombsShopReveal;
        /** True when this request id had already bought the shelf: nothing was charged this time. */
        replayed: boolean;
    }
    | CatacombsShopRefusal;

const refusal = (status: number, errorCode: string, error: string): CatacombsShopRefusal => ({ ok: false, status, errorCode, error });

/** A reward applied to a character that has already paid, before anything is saved. */
type Granted = {
    ok: true; character: PlayerCharacter; reveal: CatacombsShopReveal; recordPatch?: PlayerSaveRecord;
    /** A write that must land before the save does. False stops the purchase with nothing charged. */
    beforeCommit?: () => Promise<boolean>;
    /** Currency the reward itself paid back (a card pack's duplicate conversion). */
    refund?: CardDuplicateRefund;
};

function grantMaterials(character: PlayerCharacter, itemId: string, count: number): Granted | CatacombsShopRefusal {
    const entry = ITEM_CATALOG[itemId];
    if (!entry) return refusal(409, 'not-configured', 'That shelf is not in the item catalog.');
    const reveal: CatacombsShopReveal = { kind: 'items', itemId, count };
    // Hunt materials are counted stacks with their own fold; a unit that does not fit a stack
    // stays in the bag, where the inventory check below refuses it.
    if (isStackedMaterialId(itemId) || !entry.stackable) {
        // A full stack would leave the unit in the bag as a loose copy; refuse instead, before anything is charged.
        if (isStackedMaterialId(itemId) && heldUnits(character, itemId) + count > ITEM_STACK_MAX) return refusal(409, 'stack-full', 'You cannot hold any more of that.');
        return { ok: true, reveal, character: grantItemIds(character, Array.from({ length: count }, () => itemId)) };
    }
    // Gathered materials are stacks too, granted the way gathering grants them. The save
    // clamps a stack to its ceiling, so a purchase that would cross it is refused, not trimmed.
    const stacks = Array.isArray(character.itemStacks) ? character.itemStacks as Array<Record<string, unknown>> : [];
    const hasStack = stacks.some((stack) => stack?.itemId === itemId);
    if (heldUnits(character, itemId) + count > ITEM_STACK_MAX || (!hasStack && stacks.length >= ITEM_STACK_KEY_CAP)) {
        return refusal(409, 'stack-full', 'You cannot hold any more of that material.');
    }
    return { ok: true, reveal, character: addOwned(character, itemId, count, true) };
}

function grantCardPack(character: PlayerCharacter, pack: 'epic' | 'legendary', admin: boolean): Granted | CatacombsShopRefusal {
    // The same door as the pack counter: no codex, no packs.
    if (!admin && !chronicleUnlocked(character)) return refusal(409, 'chronicle-locked', 'Unlock the Chronicle before buying card packs.');
    // The pack opener charges Fate Shards itself. It is handed a character holding exactly the
    // pack's price more than the player has, so that charge nets to zero and the Hollow Shards
    // already taken are the only price. A duplicate's conversion is paid on top, as at the counter.
    const price = cardPackCost(character, pack);
    const opened = applyCardPackOpen({ ...character, fateShards: whole(character.fateShards) + price }, pack, randomInt);
    if (!opened.ok) return refusal(opened.status, 'card-pack-refused', opened.error);
    return {
        ok: true, character: opened.character, refund: opened.refund,
        reveal: { kind: 'cardPack', pack, cards: opened.cards, converted: opened.converted, refund: opened.refund },
    };
}

function grantNamedRoll(args: {
    character: PlayerCharacter; record: PlayerSaveRecord; gear: 'weapon' | 'armor'; slot: unknown;
    name: string; flavorText: string; forgeToken: string;
}): Granted {
    const { character, record, gear } = args;
    const receipts = Array.isArray(character.redeemedNamedForges)
        ? character.redeemedNamedForges.filter((value): value is string => typeof value === 'string')
        : [];
    const creatorItems = Array.isArray(record.creatorItems) ? record.creatorItems as Array<Record<string, unknown>> : [];
    // The forge's own roll and build: the shop changes what a roll costs, never what it can be.
    const item = buildNamedItem(rollNamedForge(gear, args.slot), args.name, args.flavorText);
    const inventory = Array.isArray(character.inventory) ? character.inventory as string[] : [];
    return {
        ok: true,
        character: { ...character, inventory: [...inventory, item.id], redeemedNamedForges: [...receipts.slice(-49), makeNamedForgeReceipt(args.forgeToken, item.id)] },
        recordPatch: { creatorItems: [...creatorItems.slice(-(CREATOR_ITEM_CAP - 1)), item] },
        reveal: { kind: 'namedRoll', gear, itemId: item.id, item },
        // The registry copy must exist before the paid save commits.
        beforeCommit: () => registerNamedItem(item),
    };
}

async function registerNamedItem(item: Record<string, unknown>): Promise<boolean> {
    try {
        await recordForgedItem(item, { required: true });
        return true;
    } catch (error) {
        console.error('[catacombs/shop] registry write failed', safeLogValue(error));
        return false;
    }
}

/** The legendary schematic the buyer picked, or null when the pick is not one this shelf sells. */
function inscribedChoice(choice: unknown): string | null {
    const parsed = parseSchematicItemId(choice);
    return parsed && parsed.tier === 'legendary' && parsed.effect && ITEM_CATALOG[String(choice)] ? String(choice) : null;
}

/** What a receipt recorded, checked against the shelf it names. Null when it does not describe that shelf. */
function storedReveal(value: Record<string, unknown>, item: CatacombsShopItem, creatorItems: unknown): CatacombsShopReveal | null {
    const raw = value.reveal as Record<string, unknown> | undefined;
    const revealKind = item.reward.kind === 'inscribedSchematic' ? 'items' : item.reward.kind;
    if (value.itemId !== item.id || !raw || typeof raw !== 'object' || raw.kind !== revealKind) return null;
    if (item.reward.kind === 'items' || item.reward.kind === 'inscribedSchematic') {
        return typeof raw.itemId === 'string' && Number.isSafeInteger(raw.count) ? { kind: 'items', itemId: raw.itemId, count: Number(raw.count) } : null;
    }
    if (item.reward.kind === 'cardPack') {
        if (!Array.isArray(raw.cards) || !raw.cards.every((card) => typeof card === 'string')) return null;
        const refund = raw.refund as Partial<CardDuplicateRefund> | undefined;
        return {
            kind: 'cardPack', pack: item.reward.pack, cards: raw.cards as string[],
            converted: Array.isArray(raw.converted) ? raw.converted as CardDuplicateConversion[] : [],
            refund: { chroniclePoints: whole(refund?.chroniclePoints), fateShards: whole(refund?.fateShards) },
        };
    }
    if (typeof raw.itemId !== 'string') return null;
    const forged = (Array.isArray(creatorItems) ? creatorItems : []).find((entry): entry is Record<string, unknown> =>
        !!entry && typeof entry === 'object' && (entry as Record<string, unknown>).id === raw.itemId);
    return { kind: 'namedRoll', gear: item.reward.gear, itemId: raw.itemId, item: forged ?? null };
}

export type CatacombsShopOrder = {
    slug: string;
    /** An admin acting for the player skips the level, codex and silence checks, as at the forge. */
    admin?: boolean;
    itemId: unknown;
    requestId: string;
    /** Named rolls only: the piece's authored name and line, and the armor slot. */
    name?: unknown; flavorText?: unknown; slot?: unknown;
    /** The Inscribed shelf only: the item id of the schematic the buyer picked. */
    choice?: unknown;
};

/** Buy one of a shelf. Safe to repeat with the same `requestId`. */
export async function buyCatacombsShopItem(order: CatacombsShopOrder, deps: CatacombsDeps = {}): Promise<CatacombsShopPurchase> {
    const { kv, lock, now } = catacombsDepsOf(deps);
    const { slug } = order;
    const item = catacombsShopItem(order.itemId);
    if (!item) return refusal(400, 'unknown-item', 'The shop does not sell that.');
    const at = now();
    const countKey = catacombsShopCountKey(slug, catacombsShopPeriodKey(item.limit.kind, at));
    const digest = createHash('sha256').update(`${slug}:${order.requestId}`).digest('hex').slice(0, 40);
    const receiptId = `catacombs-shop-${digest}`;
    const fingerprint = `catacombs-shop:${item.id}`;
    // A named piece's name is read out in the public battle log, so a silence reaches it: the
    // roll goes ahead and the authored text is dropped, exactly as at the forge.
    const authored = item.reward.kind === 'namedRoll' && !(order.admin ? null : await getActiveSilence(slug));
    const name = authored ? sanitizeUserText(order.name, 60) : '';
    const flavorText = authored ? sanitizeUserText(order.flavorText, 300) : '';

    // The count is shared state the save lock does not cover, so the shop's own lock is held
    // around the read, the purchase and the count write. A busy lock refuses; it never runs unlocked.
    return lock(catacombsShopLockKey(slug), async () => {
        const expected = await kv.get<unknown>(countKey);
        const counts = countsFrom(expected);
        const stock = (quantity: number) => ({
            key: countKey, expected: expected ?? null, value: { ...counts, [item.id]: quantity }, ex: COUNT_TTL_SEC,
        });
        let bought = counts[item.id] ?? 0;
        // mutatePlayerSave's refusal carries no code, so the callback leaves its own here.
        const out: { refused: CatacombsShopRefusal | null } = { refused: null };
        const stop = (why: CatacombsShopRefusal): PlayerSaveMutation<never> => { out.refused = why; return { ok: false, status: why.status, error: why.error }; };
        type Bought = { reveal: CatacombsShopReveal; replayed: boolean; refund?: CardDuplicateRefund };

        const saved = await mutatePlayerSave<Bought>(slug, async ({ character, record }) => {
            // The replay is answered first: the purchase that filled the limit must still be able to read its own answer.
            const seen = inspectSettlementReceipt(character, receiptId, fingerprint);
            bought = shelfCount(counts, item, at, seen.receipts);
            // A replay or a sold-out shelf has no save write to attach a repair
            // to. Only replace the exact row read for this attempt.
            if (bought > (counts[item.id] ?? 0) && (seen.status === 'replay' || bought >= item.limit.count)) {
                await kv.compareSetMany?.([{ op: 'cas', ...stock(bought) }]);
            }
            if (seen.status === 'replay') {
                const reveal = storedReveal(seen.receipt.value, item, record.creatorItems);
                if (!reveal) return stop(refusal(409, 'receipt-invalid', 'That purchase could not be read back.'));
                if (reveal.kind === 'namedRoll' && reveal.item && !(await registerNamedItem(reveal.item))) {
                    return stop(refusal(503, 'registry-unavailable', 'Named gear storage is temporarily unavailable. Try again.'));
                }
                return { ok: true, character, write: false, value: { reveal, replayed: true } };
            }
            if (seen.status === 'conflict') return stop(refusal(409, 'request-conflict', 'That request was already used for a different purchase.'));
            if (seen.status !== 'fresh') return stop(refusal(409, 'receipt-invalid', 'The stored purchase receipts could not be read.'));
            if (bought >= item.limit.count) {
                return stop(refusal(409, 'limit-reached', item.limit.kind === 'weekly' ? 'You have bought all of that for this week.' : 'You have bought all of that for this month.'));
            }
            // Named gear is the level-90 tier, so the roll is gated, not just wearing the piece. The level is the save's.
            if (item.reward.kind === 'namedRoll' && !order.admin && Math.max(1, whole(character.level)) < NAMED_ITEM_LEVEL_REQ) {
                return stop(refusal(403, 'level-locked', `Named rolls unlock at level ${NAMED_ITEM_LEVEL_REQ}.`));
            }
            // A schematic shelf opens at the level its gear is built at. The level is the save's.
            if (item.levelReq && !order.admin && Math.max(1, whole(character.level)) < item.levelReq) {
                return stop(refusal(403, 'level-locked', `${item.name} unlocks at level ${item.levelReq}.`));
            }
            const picked = item.reward.kind === 'inscribedSchematic' ? inscribedChoice(order.choice) : null;
            if (item.reward.kind === 'inscribedSchematic' && !picked) return stop(refusal(400, 'choice-required', 'Pick the effect the schematic should carry.'));
            const shards = whole(character.hollowShards);
            if (shards < item.cost) return stop(refusal(409, 'insufficient-shards', `You need ${item.cost.toLocaleString('en-US')} Hollow Shards.`));
            const paid = { ...character, hollowShards: shards - item.cost };
            const granted = item.reward.kind === 'items' ? grantMaterials(paid, item.reward.itemId, item.reward.count)
                : item.reward.kind === 'inscribedSchematic' ? grantMaterials(paid, picked!, 1)
                : item.reward.kind === 'cardPack' ? grantCardPack(paid, item.reward.pack, !!order.admin)
                : grantNamedRoll({ character: paid, record, gear: item.reward.gear, slot: order.slot, name, flavorText, forgeToken: `catacombsshop${digest}` });
            if (!granted.ok) return stop(granted);
            // Refused before anything commits, so a full inventory costs nothing.
            const grew = inventoryGrowthBlock(character, granted.character);
            if (grew) return stop(refusal(grew.status, grew.reason, grew.error));
            if (granted.beforeCommit && !(await granted.beforeCommit())) {
                return stop(refusal(503, 'registry-unavailable', 'Named gear storage is temporarily unavailable. Try again.'));
            }
            // The receipt keeps what was granted, small: a named piece is kept by id, its definition lives in creatorItems.
            const kept = granted.reveal.kind === 'namedRoll' ? { kind: granted.reveal.kind, itemId: granted.reveal.itemId } : granted.reveal;
            return {
                ok: true,
                character: appendSettlementReceipt(granted.character, seen.receipts, { requestId: receiptId, fingerprint, value: { itemId: item.id, reveal: kept }, settledAt: at }),
                ...(granted.recordPatch ? { recordPatch: granted.recordPatch } : {}),
                value: { reveal: granted.reveal, replayed: false, ...(granted.refund ? { refund: granted.refund } : {}) },
                atomicProof: stock(bought + 1),
            };
        });
        if (!saved.ok) return out.refused ?? refusal(saved.status, saved.code ?? 'save-failed', saved.error);

        const shards = whole(saved.character.hollowShards);
        const count = bought + (saved.value.replayed ? 0 : 1);
        if (!saved.value.replayed) {
            // The ledger lines for a fresh purchase; a replay wrote its lines the first time.
            void recordEconomyTxn({ txnId: receiptId, player: slug, currency: 'hollowShards', delta: -item.cost, source: 'catacombs.shop', balanceAfter: shards }, { list: false });
            for (const [currency, suffix] of [['chroniclePoints', 'cp'], ['fateShards', 'fs']] as const) {
                const rebate = saved.value.refund?.[currency] ?? 0;
                if (rebate > 0) void recordEconomyTxn({ txnId: `${receiptId}:${suffix}`, player: slug, currency, delta: rebate, source: 'catacombs.shop.duplicate', balanceAfter: whole(saved.character[currency]) }, { list: false });
            }
        }
        return {
            ok: true, item, bought: count, remaining: Math.max(0, item.limit.count - count), shards,
            character: saved.character, _saveVersion: saved._saveVersion, reveal: saved.value.reveal, replayed: saved.value.replayed,
        };
    }, { failClosed: true });
}
