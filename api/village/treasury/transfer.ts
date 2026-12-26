import { hasInventoryRoom } from '../../_inventory-capacity.js';
import { grantItemIds, isStackedMaterialId } from '../../../shared/stacked-materials.js';
import type { VercelRequest, VercelResponse } from '../../_vercel.js';
import { kv } from '../../_storage.js';
import { cors, safeName } from '../../_utils.js';
import { authedPlayerOrAdmin } from '../../_auth.js';
import { enforceRateLimitKv } from '../../_ratelimit.js';
import { invalidateProcCache } from '../../_proc-cache.js';
import { crossKeyTransferReply, settleCrossKeyTransfer, SettlementValidationError } from '../../_cross-key-settlement.js';
import { planTreasuryGift, treasuryGiftMinAmount, treasuryGiftMinMessage } from '../../_treasury-gift-tax.js';
import { hasRecentIpOrFpOverlap } from '../../_player-ips.js';
import { settlementFingerprint } from '../../_durable-settlement.js';
import { recordEconomyTxn } from '../../_economy.js';
import { forgedItemPatch, readForgedItem } from '../../_forged-item-registry.js';
import { CREATOR_ITEM_CAP } from '../../craft/named.js';

/*
 * /api/village/treasury/transfer  — POST only
 *
 * Atomic Kage-gift endpoint. The old flow was two separate writes:
 *   1) client deducts from villageState.treasury and POSTs villageState
 *   2) client PATCHes the recipient's save with the credited currency / item
 *
 * Step 2 fails for non-admin Kages because /api/save/<recipient> 403s any
 * cross-player POST. The net effect was that non-admin Kage gifts SILENTLY
 * did nothing — gifting was effectively admin-only. This endpoint is the
 * intended path: it impersonates both ends server-side, performs the
 * deduction + credit under per-row locks, and emits an audit-log entry.
 *
 * Request body shape (currency transfer):
 *   { village, recipientName, currency: 'ryo' | 'honorSeals' | ..., amount: number }
 *
 * Request body shape (item transfer):
 *   { village, recipientName, itemId: string }
 *
 * Caller MUST be the seated Kage of `village` (verified server-side via
 * the authoritative village:kage:<slug> KV row). Admins always pass.
 *
 * Rate-limited: 30 transfers / 60s per actor — far above any legitimate
 * Kage workflow, below any abuse loop. Locks held: village state row +
 * recipient save row. Net storage cost per call: 2 writes (treasury KV
 * + recipient save) + 1 audit-log write.
 */

const VILLAGE_STATE_PREFIX = 'game:village-state:';
const KAGE_KEY_PREFIX = 'village:kage:';
import { chargeOutboundBudget, checkOutboundBudget, senderTrustTierBySlug, withOutboundBudgetGate } from '../../player/_transfer-budget.js';
import { isTradeCurrency } from '../../player/_trade-core.js';
import { readSaveMembership } from '../../_save-membership.js';
const AUDIT_LOG_PREFIX = 'audit:village-treasury:';

type TransferCurrency =
    | 'ryo'
    | 'honorSeals'
    | 'fateShards'
    | 'boneCharms'
    | 'auraStones'
    | 'mythicSeals';

const ALLOWED_CURRENCIES: ReadonlySet<TransferCurrency> = new Set<TransferCurrency>([
    'ryo', 'honorSeals', 'fateShards', 'boneCharms', 'auraStones', 'mythicSeals',
]);
// Mythic Seals stay a treasury balance but no longer leave it as a Kage gift
// (economy rebalance 2026-10, I-8), the same rule as the clan treasury. Refused
// on the fresh-settlement path only, so a pre-rule debit still finishes.
const NON_GIFTABLE_CURRENCIES: ReadonlySet<string> = new Set(['mythicSeals']);

// Per-call hard ceiling on a single gift amount. Mirrors the donation-side
// MAX_TREASURY_INCREASE caps in _village-state-validate.ts so an abusive
// Kage can't dump the entire treasury into one chosen account in a single
// click. Real gameplay never needs more than a few thousand per gift.
const MAX_GIFT_PER_CALL: Record<TransferCurrency, number> = {
    ryo: 200_000,
    honorSeals: 200,
    fateShards: 200,
    boneCharms: 200,
    auraStones: 200,
    mythicSeals: 50,
};

function villageSlug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function kageKey(village: string): string {
    return `${KAGE_KEY_PREFIX}${village.toLowerCase().replace(/\s+/g, '-')}`;
}

type VillageKageState = {
    kageSystemUnlocked?: boolean;
    seatedKage?: string;
};

type VillageStateRow = {
    treasury?: Record<string, unknown> & {
        items?: Array<{ itemId: string; count: number }>;
    };
    [key: string]: unknown;
};

type CharacterRow = {
    name?: string;
    village?: string;
    ryo?: number;
    honorSeals?: number;
    fateShards?: number;
    boneCharms?: number;
    auraStones?: number;
    mythicSeals?: number;
    inventory?: string[];
};

function removeOneItem(items: Array<{ itemId: string; count: number }>, itemId: string): Array<{ itemId: string; count: number }> {
    const out: Array<{ itemId: string; count: number }> = [];
    let removed = false;
    for (const s of items) {
        if (!removed && s.itemId === itemId && s.count > 0) {
            const nextCount = s.count - 1;
            if (nextCount > 0) out.push({ ...s, count: nextCount });
            removed = true;
            continue;
        }
        out.push(s);
    }
    return out;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    const identity = await authedPlayerOrAdmin(req);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    const isAdmin = identity.admin;
    const actorName = isAdmin ? undefined : identity.name;

    // Rate-limit ALL transfers per actor. 30/min is comfortably above any
    // legit Kage workflow (a Kage manually gifting 30 villagers in a minute
    // is wildly atypical) but well below any abuse pattern.
    const rlName = identity.admin ? undefined : identity.name;
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'village-treasury-transfer', 30, 60_000, rlName))) return;

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const village = typeof body.village === 'string' ? body.village.trim() : '';
        const rawRecipient = typeof body.recipientName === 'string' ? body.recipientName : '';
        const recipientName = safeName(rawRecipient);
        const currency = typeof body.currency === 'string' ? body.currency : undefined;
        const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : undefined;
        const amountRaw = body.amount;
        const amount = Math.max(0, Math.floor(Number(amountRaw)));

        if (!village || !recipientName) {
            return res.status(400).json({ error: 'Missing village or recipientName.' });
        }
        const isCurrency = !!currency;
        const isItem = !!itemId;
        if (isCurrency === isItem) {
            return res.status(400).json({ error: 'Must provide exactly one of currency or itemId.' });
        }
        if (isCurrency) {
            if (!ALLOWED_CURRENCIES.has(currency as TransferCurrency)) {
                return res.status(400).json({ error: `Unsupported currency: ${currency}` });
            }
            if (amount < 1) {
                return res.status(400).json({ error: 'amount must be ≥ 1.' });
            }
            const cap = MAX_GIFT_PER_CALL[currency as TransferCurrency];
            if (amount > cap) {
                return res.status(400).json({ error: `amount exceeds per-call cap of ${cap}.` });
            }
        }
        // Shares the sender's rolling 24h transfer budget with
        // /api/player/trade and the clan treasury (MMORPG behavior audit F8):
        // this is the same outcome — currency landing in one named player's
        // save — so capping only the direct-trade door would leave the wider
        // one open. Charged to the seated Kage authorising it. `honorSeals`
        // is outside TRADE_CURRENCIES and stays uncapped here, exactly as it
        // is untradeable there.
        //
        // Only the tier is resolved out here. The budget is CHECKED inside the
        // settlement (validateRecipient) and CHARGED after it commits, with the
        // Kage's budget gate held across both — see withOutboundBudgetGate.
        const outbound = !isAdmin && isCurrency && isTradeCurrency(currency)
            ? { sender: identity.name, currency, tier: await senderTrustTierBySlug(identity.name) }
            : null;

        // ── Authorization: caller must be the seated Kage of `village` ─
        // The authoritative source is village:kage:<slug>, not the
        // game:village-state row (which players can lie about in the
        // POST body). Admin always passes.
        if (!identity.admin) {
            const kageState = await kv.get<VillageKageState>(kageKey(village));
            const seated = safeName(kageState?.seatedKage ?? '');
            if (!kageState?.kageSystemUnlocked || !seated || seated !== identity.name) {
                return res.status(403).json({ error: 'Only the seated Kage may transfer village treasury.' });
            }
            // The seat names a slug, and slugs are reusable after an account is
            // deleted. The caller must also still live in this village, the
            // check every other village order makes (_village-order-role.ts).
            const callerSave = await readSaveMembership(identity.name);
            if (String(callerSave?.character?.village ?? '').trim().toLowerCase() !== village.trim().toLowerCase()) {
                return res.status(403).json({ error: 'Only the seated Kage may transfer village treasury.' });
            }
        }

        // ── Recipient membership: must belong to this village ──────────
        // Stops a Kage from siphoning into an alt in another village.
        const recipientSaveKey = `save:${recipientName}`;
        const recipientSave = await kv.get<Record<string, unknown>>(recipientSaveKey);
        const recipientChar = (recipientSave?.character ?? null) as CharacterRow | null;
        if (!recipientChar) {
            return res.status(404).json({ error: 'Recipient save not found.' });
        }
        if (String(recipientChar.village ?? '').trim() !== village.trim() && !isAdmin) {
            return res.status(403).json({ error: 'Recipient is not a member of this village.' });
        }

        const villageStateKey = `${VILLAGE_STATE_PREFIX}${villageSlug(village)}`;
        const requestId = typeof body.requestId === 'string' && /^[A-Za-z0-9_-]{8,96}$/.test(body.requestId.trim())
            ? body.requestId.trim()
            : settlementFingerprint({ village: villageSlug(village), recipientName, currency: currency ?? '', itemId: itemId ?? '', amount });
        const fingerprint = settlementFingerprint({ operation: 'village-treasury-transfer', village: villageSlug(village), recipientName, currency: currency ?? '', itemId: itemId ?? '', amount });
        // The treasury stores only an id, and a forged piece's stats live in its
        // owner's save, so the gift takes the definition from the registry.
        const forged = isItem ? await readForgedItem(itemId) : null;
        const settle = () => settleCrossKeyTransfer<VillageStateRow>({
            operationType: 'village-treasury-transfer',
            idempotencyKey: requestId,
            fingerprint,
            actorIds: [actorName ?? 'admin', villageSlug(village), recipientName],
            resource: isCurrency ? String(currency) : `item:${itemId}`,
            amount: isCurrency ? amount : 1,
            sourceKey: villageStateKey,
            recipientKey: recipientSaveKey,
            loadSource: () => kv.get<VillageStateRow>(villageStateKey),
            validateSource: (source) => {
                const sourceTreasury = (source.treasury ?? {}) as Record<string, unknown> & { items?: Array<{ itemId: string; count: number }> };
                if (isCurrency) {
                    if (NON_GIFTABLE_CURRENCIES.has(String(currency))) throw new SettlementValidationError(400, 'Mythic Seals cannot be gifted from a treasury.');
                    // The per-currency gift minimum (I-16) lives here, not in the
                    // pre-check above: this hook runs only on a fresh settlement,
                    // so a 1-unit gift debited before the rule shipped still
                    // finishes on retry instead of stranding the debit.
                    if (amount < treasuryGiftMinAmount(currency)) throw new SettlementValidationError(400, treasuryGiftMinMessage(currency));
                    const available = Math.max(0, Number(sourceTreasury[currency as TransferCurrency] ?? 0));
                    if (available < amount) throw new SettlementValidationError(400, `Insufficient treasury ${currency} (have ${available}, need ${amount}).`);
                } else {
                    const stack = (Array.isArray(sourceTreasury.items) ? sourceTreasury.items : []).find((entry) => entry.itemId === itemId);
                    if (!stack || stack.count < 1) throw new SettlementValidationError(400, 'Item not in village treasury.');
                }
            },
            debitSource: (source, receipt) => {
                const sourceTreasury = (source.treasury ?? {}) as Record<string, unknown> & { items?: Array<{ itemId: string; count: number }> };
                if (isCurrency) {
                    const key = currency as TransferCurrency;
                    const available = Math.max(0, Number(sourceTreasury[key] ?? 0));
                    return { ...source, treasury: { ...sourceTreasury, [key]: available - amount }, settlementReceipts: [receipt, ...(Array.isArray(source.settlementReceipts) ? source.settlementReceipts : [])].slice(0, 100) };
                }
                const items = Array.isArray(sourceTreasury.items) ? sourceTreasury.items : [];
                return { ...source, treasury: { ...sourceTreasury, items: removeOneItem(items, itemId!) }, settlementReceipts: [receipt, ...(Array.isArray(source.settlementReceipts) ? source.settlementReceipts : [])].slice(0, 100) };
            },
            saveSource: async (source) => { await kv.set(villageStateKey, source); invalidateProcCache('game-state:frame'); },
            loadRecipient: async () => {
                const record = await kv.get<Record<string, unknown>>(recipientSaveKey);
                const character = (record?.character ?? null) as CharacterRow | null;
                return record && character ? { record, character } : null;
            },
            validateRecipient: async ({ character }) => {
                if (!isAdmin && String(character.village ?? '').trim() !== village.trim()) throw new SettlementValidationError(403, 'Recipient is not a member of this village.');
                // Capacity belongs HERE and nowhere else in this saga. The saga
                // runs validateRecipient (api/_cross-key-settlement.ts:105) one
                // line before debitSource and its saveSource write, so a throw
                // here still cancels cleanly and the item stays in the treasury.
                // creditRecipient runs AFTER that write commits and sets
                // `mutationObserved`, where a throw is unrecoverable: the catch
                // marks the journal `reconciliation-required` and never rolls the
                // debit back, so the item is destroyed rather than delayed.
                //
                // ⛔ Do NOT also copy this into creditRecipient as a belt-and-braces
                // check. A crash-resume skips this whole `sourceState === 'fresh'`
                // block and goes straight to the credit, so the copy would strand
                // an already-debited item — the exact failure this prevents.
                //
                // Named after the RECIPIENT, and from their own stored save name
                // rather than the request body: 'Your inventory is full.' would
                // send a Kage with an empty bag to check their own.
                // A hunt material or Weekly Boss Core joins a stack, not a slot (A12).
                if (!isCurrency && !isStackedMaterialId(itemId) && !hasInventoryRoom(character)) {
                    const who = String(character.name ?? '').trim() || recipientName;
                    throw new SettlementValidationError(409, `${who}'s inventory is full, so the gift stayed in the treasury.`);
                }
                if (!isAdmin) {
                    // Shared-connection guard, matching /api/player/trade. Fails
                    // OPEN on error (ruling 8: player experience first) — a broken
                    // anti-cheat lookup must never block a legitimate Kage gift.
                    try {
                        if (actorName && await hasRecentIpOrFpOverlap(actorName, recipientName)) {
                            throw new SettlementValidationError(403, "You can't gift treasury resources to someone sharing your connection.");
                        }
                    } catch (err) { if (err instanceof SettlementValidationError) throw err; }
                    const freshKage = await kv.get<VillageKageState>(kageKey(village));
                    if (!freshKage?.kageSystemUnlocked || safeName(freshKage.seatedKage ?? '') !== actorName) throw new SettlementValidationError(403, 'Only the seated Kage may transfer village treasury.');
                }
                // The Kage's rolling budget, checked LAST so every other refusal
                // wins, and checked HERE because this is the last refusal point
                // before the debit. It used to run before the settlement,
                // unlocked, so a burst of simultaneous gifts all read the same
                // ledger before any of them charged and all passed. What
                // serialises them is the gate the caller holds around this whole
                // settlement and its charge. A throw here cancels cleanly, so a
                // refused gift moves nothing and charges nothing.
                //
                // Like every check in this hook, it is skipped when a crashed
                // attempt RESUMES: that gift was already checked and debited, and
                // refusing it now would strand the debit (see the saga).
                if (outbound) {
                    const budget = await checkOutboundBudget(outbound.sender, outbound.currency, amount, outbound.tier);
                    if (!budget.ok) {
                        throw new SettlementValidationError(429, budget.error, { reason: 'transfer-budget', remaining: budget.remaining, limit: budget.limit });
                    }
                }
            },
            resultKeys: isCurrency ? ['currency', 'amount', 'burned'] : ['itemId'],
            creditRecipient: (character, record) => {
                if (isCurrency) {
                    const key = currency as TransferCurrency;
                    // Treasury gift tax (api/_treasury-gift-tax.ts). The pool loses the
                    // full amount; the recipient receives it minus a burn, so this
                    // channel can no longer undercut the taxed /api/player/trade.
                    // Honor Seals are exempt — that leg is village supply, not
                    // wealth transfer.
                    const split = planTreasuryGift(key, amount);
                    return { character: { ...character, [key]: Math.max(0, Number(character[key] ?? 0)) + split.credit }, result: { currency: key, amount: split.credit, burned: split.burned } };
                }
                // Capacity was settled in validateRecipient, before the debit.
                // Nothing may throw from here on: the treasury write has already
                // committed by the time this runs. grantItemIds never refuses:
                // a stacked material joins itemStacks, anything else inventory[].
                return { character: grantItemIds(character, [itemId]), result: { itemId }, recordPatch: forgedItemPatch(record, forged, CREATOR_ITEM_CAP) };
            },
        });
        // The gate is held from before the check inside the settlement until
        // after the charge, so the Kage's next gift cannot read the ledger until
        // this one is on it. The charge still comes only once the transfer has
        // ACTUALLY moved something. A replay returns the stored result without
        // touching either row, so charging it would bill the Kage's 24h budget
        // for a gift that sent nothing — and with no requestId from the client
        // the idempotency key is a content fingerprint, so a repeat gift of the
        // same amount to the same villager inside the 90-day journal TTL lands
        // here.
        const transfer = outbound
            ? await withOutboundBudgetGate(outbound.sender, outbound.currency, async () => {
                const settled = await settle();
                if (!settled.replayed) await chargeOutboundBudget(outbound.sender, outbound.currency, amount, Date.now());
                return settled;
            })
            : await settle();
        await kv.set(`${AUDIT_LOG_PREFIX}${village.toLowerCase()}:${Date.now()}`, {
            ts: Date.now(),
            actor: actorName ?? 'admin',
            village,
            recipientName,
            ...('currency' in transfer.result ? { currency: transfer.result.currency, amount: transfer.result.amount } : {}),
            ...('itemId' in transfer.result ? { itemId: transfer.result.itemId } : {}),
        }, { ex: 30 * 24 * 60 * 60 }).catch(() => undefined);
        // Economy telemetry — the gift levy is currency DESTROYED, the same
        // signal as trade.burn. Without this the treasury channel moves volume
        // the faucet/sink ledger never sees, which is precisely the blind spot
        // the levy was added to close (api/_treasury-gift-tax.ts). A replay moved
        // nothing, so it logs nothing; the settlement id keeps the txn stable.
        if (!transfer.replayed && 'currency' in transfer.result && Number(transfer.result.burned) > 0) {
            await recordEconomyTxn({
                txnId: `village-treasury-gift-burn:${requestId}`,
                player: recipientName,
                currency: String(transfer.result.currency),
                delta: -Number(transfer.result.burned),
                source: 'village.gift.burn',
            });
        }
        const toCaller = !isAdmin && identity.name === recipientName;
        const reply = await crossKeyTransferReply(transfer.result, toCaller, recipientSaveKey);
        return res.status(200).json(toCaller && forged ? { ...reply, item: forged } : reply);
    } catch (err) {
        if (err instanceof SettlementValidationError) {
            return res.status(err.status).json({ ...err.details, error: err.message });
        }
        console.error('[village/treasury-transfer]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
