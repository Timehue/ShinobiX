import { hasInventoryRoom } from '../../_inventory-capacity.js';
import { grantItemIds, isStackedMaterialId } from '../../../shared/stacked-materials.js';
import { clanLeadershipRole } from '../_leadership.js';
import type { VercelRequest, VercelResponse } from '../../_vercel.js';
import { kv } from '../../_storage.js';
import { cors, safeName, clanRecordKey } from '../../_utils.js';
import { authedPlayerOrAdmin } from '../../_auth.js';
import { enforceRateLimitKv } from '../../_ratelimit.js';
import { crossKeyTransferReply, settleCrossKeyTransfer, SettlementValidationError } from '../../_cross-key-settlement.js';
import { planTreasuryGift, treasuryGiftMinAmount, treasuryGiftMinMessage } from '../../_treasury-gift-tax.js';
import { hasRecentIpOrFpOverlap } from '../../_player-ips.js';
import { settlementFingerprint } from '../../_durable-settlement.js';
import { recordEconomyTxn } from '../../_economy.js';
import { forgedItemPatch, readForgedItem } from '../../_forged-item-registry.js';
import { CREATOR_ITEM_CAP } from '../../craft/named.js';

/*
 * /api/clan/treasury/transfer — POST only
 *
 * Atomic clan-leadership gift endpoint (audit #18). Mirrors
 * api/village/treasury/transfer.ts but moves from the clan treasury (stored in
 * the shared `save:clan-<slug>` record) to a member's save.
 *
 * The old client flow (App.tsx sendClanCurrency/sendClanItem) deducted from
 * clanData.treasury and called grantCurrencyToPlayer(), which PATCHes the
 * recipient's save — and /api/save 403s any cross-player POST. So clan
 * leadership gifts SILENTLY did nothing for non-admins. This endpoint
 * impersonates both ends server-side under per-row locks: it verifies the
 * caller is clan leadership and the recipient is a clan member, credits the
 * recipient, then deducts the treasury, and writes an audit-log entry.
 *
 * Body (currency): { clanName, recipientName, currency, amount }
 * Body (item):     { clanName, recipientName, itemId }
 */

import { chargeOutboundBudget, checkOutboundBudget, senderTrustTierBySlug, withOutboundBudgetGate } from '../../player/_transfer-budget.js';
import { isTradeCurrency } from '../../player/_trade-core.js';
const AUDIT_LOG_PREFIX = 'audit:clan-treasury:';

type TransferCurrency = 'ryo' | 'fateShards' | 'boneCharms' | 'auraStones' | 'mythicSeals';
const ALLOWED_CURRENCIES: ReadonlySet<TransferCurrency> = new Set<TransferCurrency>([
    'ryo', 'fateShards', 'boneCharms', 'auraStones', 'mythicSeals',
]);
// Mythic Seals stay a treasury balance (donations and stored seals are kept)
// but no longer leave it as a gift (economy rebalance 2026-10, I-8): seals are
// untradeable, so the treasury was the only channel moving them between
// players. Refused in validateSource, the fresh-settlement path only, so a seal
// gift debited before this rule shipped still finishes on retry.
const NON_GIFTABLE_CURRENCIES: ReadonlySet<string> = new Set(['mythicSeals']);
// Per-call ceilings mirror the village-gift caps so a compromised/abusive
// leader can't dump the whole treasury into one account in a single click.
const MAX_GIFT_PER_CALL: Record<TransferCurrency, number> = {
    ryo: 200_000, fateShards: 200, boneCharms: 200, auraStones: 200, mythicSeals: 50,
};

// Roles allowed to send treasury — matches the client's canManageClan().
const MANAGE_ROLES = new Set(['Founder', 'Leader', 'Officer']);

type ClanMember = { name?: string };
type ClanRecord = {
    founderName?: string;
    members?: ClanMember[];
    roleOverrides?: Record<string, string>;
    treasury?: Record<string, unknown> & { items?: Array<{ itemId: string; count: number }> };
    [k: string]: unknown;
};
type CharacterRow = Record<string, unknown> & { inventory?: string[] };

// Treasury authority follows clanRoleOf's documented appointed-role model,
// using canonical founder/appointment names like _clan-save-validate.ts.
// Membership is required; contribution and member flags grant no authority.
function roleOfBySlug(rec: ClanRecord, callerSlug: string): string {
    const role = clanLeadershipRole(rec, callerSlug);
    return role === 'founder' ? 'Founder' : role === 'leader' ? 'Leader' : role === 'officer' ? 'Officer' : '';
}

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

    const rlName = identity.admin ? undefined : identity.name;
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-treasury-transfer', 30, 60_000, rlName))) return;

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const clanName = typeof body.clanName === 'string' ? body.clanName.trim() : '';
        const recipientName = safeName(typeof body.recipientName === 'string' ? body.recipientName : '');
        const currency = typeof body.currency === 'string' ? body.currency : undefined;
        const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : undefined;
        const amount = Math.max(0, Math.floor(Number(body.amount)));

        if (!clanName || !recipientName) {
            return res.status(400).json({ error: 'Missing clanName or recipientName.' });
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
            if (!Number.isSafeInteger(amount) || amount < 1) return res.status(400).json({ error: 'amount must be ≥ 1.' });
            const cap = MAX_GIFT_PER_CALL[currency as TransferCurrency];
            if (amount > cap) return res.status(400).json({ error: `amount exceeds per-call cap of ${cap}.` });
        }
        // The treasury gift is a second door to the same place as a direct
        // trade — currency landing in one named player's save — so it shares
        // the sender's rolling 24h budget (MMORPG behavior audit F8). Capping
        // only /api/player/trade would have constrained an ordinary player
        // giving a friend 1M ryo a day while leaving this path, which is also
        // reachable by contribution-derived Officers, at 30 calls/minute.
        // Charged to the AUTHORISING OFFICER, not the clan: the budget exists
        // to bound what one account can push out, whatever pocket it comes
        // from. `mythicSeals` is outside TRADE_CURRENCIES and stays uncapped
        // here, exactly as it is untradeable there.
        //
        // Only the tier is resolved out here. The budget is CHECKED inside the
        // settlement (validateRecipient) and CHARGED after it commits, with the
        // officer's budget gate held across both — see withOutboundBudgetGate.
        const outbound = !isAdmin && isCurrency && isTradeCurrency(currency)
            ? { sender: identity.name, currency, tier: await senderTrustTierBySlug(identity.name) }
            : null;

        const clanKey = clanRecordKey(clanName);     // save:clan-<slug>
        const recipientKey = `save:${recipientName}`;
        if (clanKey === recipientKey) {
            return res.status(400).json({ error: 'Invalid recipient.' });
        }
        // Reserve-first durable settlement. The request id is accepted from
        // the client for retry convergence; old clients get a deterministic
        // fingerprint so an identical retry still cannot move value twice.
        const requestId = typeof body.requestId === 'string' && /^[A-Za-z0-9_-]{8,96}$/.test(body.requestId.trim())
            ? body.requestId.trim()
            : settlementFingerprint({ clanName: safeName(clanName), recipientName, currency: currency ?? '', itemId: itemId ?? '', amount });
        const fingerprint = settlementFingerprint({ operation: 'clan-treasury-transfer', clanName: safeName(clanName), recipientName, currency: currency ?? '', itemId: itemId ?? '', amount });
        // The treasury stores only an id, and a forged piece's stats live in its
        // owner's save, so the gift takes the definition from the registry.
        const forged = isItem ? await readForgedItem(itemId) : null;
        const settle = () => settleCrossKeyTransfer<ClanRecord>({
            operationType: 'clan-treasury-transfer',
            idempotencyKey: requestId,
            fingerprint,
            actorIds: [actorName ?? 'admin', safeName(clanName), recipientName],
            resource: isCurrency ? String(currency) : `item:${itemId}`,
            amount: isCurrency ? amount : 1,
            sourceKey: clanKey,
            recipientKey,
            loadSource: () => kv.get<ClanRecord>(clanKey),
            validateSource: (source) => {
                if (!isAdmin && !MANAGE_ROLES.has(roleOfBySlug(source, actorName!))) {
                    throw new SettlementValidationError(403, 'Only clan leadership can send treasury resources.');
                }
                const members = Array.isArray(source.members) ? source.members : [];
                if (!members.some((member) => safeName(String(member.name ?? '')) === recipientName)) {
                    throw new SettlementValidationError(403, 'Recipient is not a member of this clan.');
                }
                const treasury = (source.treasury ?? {}) as Record<string, unknown> & { items?: Array<{ itemId: string; count: number }> };
                if (isCurrency) {
                    if (NON_GIFTABLE_CURRENCIES.has(String(currency))) throw new SettlementValidationError(400, 'Mythic Seals cannot be gifted from a treasury.');
                    // The per-currency gift minimum (I-16) lives here, not in the
                    // pre-check above: this hook runs only on a fresh settlement,
                    // so a 1-unit gift debited before the rule shipped still
                    // finishes on retry instead of stranding the debit.
                    if (amount < treasuryGiftMinAmount(currency)) throw new SettlementValidationError(400, treasuryGiftMinMessage(currency));
                    const available = Math.max(0, Number(treasury[currency as TransferCurrency] ?? 0));
                    if (available < amount) throw new SettlementValidationError(400, `Insufficient treasury ${currency} (have ${available}, need ${amount}).`);
                } else {
                    const stack = (Array.isArray(treasury.items) ? treasury.items : []).find((entry) => entry.itemId === itemId);
                    if (!stack || stack.count < 1) throw new SettlementValidationError(400, 'Item not in clan treasury.');
                }
            },
            debitSource: (source, receipt) => {
                const treasury = (source.treasury ?? {}) as Record<string, unknown> & { items?: Array<{ itemId: string; count: number }> };
                if (isCurrency) {
                    const key = currency as TransferCurrency;
                    const available = Math.max(0, Number(treasury[key] ?? 0));
                    return {
                        ...source,
                        treasury: { ...treasury, [key]: available - amount },
                        settlementReceipts: [receipt, ...(Array.isArray(source.settlementReceipts) ? source.settlementReceipts : [])].slice(0, 100),
                    };
                }
                const items = Array.isArray(treasury.items) ? treasury.items : [];
                return {
                    ...source,
                    treasury: { ...treasury, items: removeOneItem(items, itemId!) },
                    settlementReceipts: [receipt, ...(Array.isArray(source.settlementReceipts) ? source.settlementReceipts : [])].slice(0, 100),
                };
            },
            saveSource: async (source) => { await kv.set(clanKey, source); },
            loadRecipient: async () => {
                const record = await kv.get<Record<string, unknown>>(recipientKey);
                const character = (record?.character ?? null) as CharacterRow | null;
                return record && character ? { record, character } : null;
            },
            validateRecipient: async ({ character }) => {
                if (!isAdmin && safeName(String(character.clan ?? '')) !== safeName(clanName)) {
                    throw new SettlementValidationError(403, 'Recipient is no longer a member of this clan.');
                }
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
                // send an officer with an empty bag to check their own.
                // A hunt material or Weekly Boss Core joins a stack, not a slot (A12).
                if (!isCurrency && !isStackedMaterialId(itemId) && !hasInventoryRoom(character)) {
                    const who = String(character.name ?? '').trim() || recipientName;
                    throw new SettlementValidationError(409, `${who}'s inventory is full, so the gift stayed in the treasury.`);
                }
                if (!isAdmin && actorName) {
                    // Shared-connection guard, matching /api/player/trade. Founding
                    // a clan is free, so without this the donate->gift round trip is
                    // a zero-cost funnel to your own alt. Fails OPEN on error
                    // (ruling 8: player experience first).
                    try {
                        if (await hasRecentIpOrFpOverlap(actorName, recipientName)) {
                            throw new SettlementValidationError(403, "You can't gift treasury resources to someone sharing your connection.");
                        }
                    } catch (err) { if (err instanceof SettlementValidationError) throw err; }
                }
                // The officer's rolling budget, checked LAST so every other
                // refusal wins, and checked HERE because this is the last refusal
                // point before the debit. It used to run before the settlement,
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
                    // Treasury gift tax (api/_treasury-gift-tax.ts). The pool loses
                    // the full amount; the recipient receives it minus a burn, so a
                    // free clan can no longer be a 0% wealth-laundering channel that
                    // undercuts the taxed /api/player/trade. Honor Seals are exempt.
                    const split = planTreasuryGift(key, amount);
                    const next = { ...character, [key]: Math.max(0, Number(character[key] ?? 0)) + split.credit };
                    return { character: next, result: { currency: key, amount: split.credit, burned: split.burned } };
                }
                // Capacity was settled in validateRecipient, before the debit.
                // Nothing may throw from here on: the treasury write has already
                // committed by the time this runs. grantItemIds never refuses:
                // a stacked material joins itemStacks, anything else inventory[].
                return { character: grantItemIds(character, [itemId]), result: { itemId }, recordPatch: forgedItemPatch(record, forged, CREATOR_ITEM_CAP) };
            },
        });
        // The gate is held from before the check inside the settlement until
        // after the charge, so the officer's next gift cannot read the ledger
        // until this one is on it. The charge still comes only once the
        // transfer has committed, so a refusal never eats budget, and only when
        // it MOVED something. A replay returns the stored result without
        // touching either row; billing it would charge the officer for a gift
        // that sent nothing. Older clients rely on the content fingerprint.
        const transfer = outbound
            ? await withOutboundBudgetGate(outbound.sender, outbound.currency, async () => {
                const settled = await settle();
                if (!settled.replayed) await chargeOutboundBudget(outbound.sender, outbound.currency, amount, Date.now());
                return settled;
            })
            : await settle();
        await kv.set(`${AUDIT_LOG_PREFIX}${safeName(clanName)}:${Date.now()}`, {
            ts: Date.now(),
            actor: actorName ?? 'admin',
            clanName,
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
                txnId: `clan-treasury-gift-burn:${requestId}`,
                player: recipientName,
                currency: String(transfer.result.currency),
                delta: -Number(transfer.result.burned),
                source: 'clan.gift.burn',
            });
        }
        const toCaller = !isAdmin && identity.name === recipientName;
        const reply = await crossKeyTransferReply(transfer.result, toCaller, recipientKey);
        if (requestId === body.requestId) Object.assign(reply, { requestId, recipientName, replayed: transfer.replayed });
        return res.status(200).json(toCaller && forged ? { ...reply, item: forged } : reply);
    } catch (err) {
        if (err instanceof SettlementValidationError) {
            return res.status(err.status).json({ ...err.details, error: err.message });
        }
        console.error('[clan/treasury-transfer]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
