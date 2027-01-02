import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { EXCHANGE_CURRENCIES, EXCHANGE_LISTING_LIMIT, EXCHANGE_MARKET_PAGE_SIZE, EXCHANGE_MAX_PRICE, EXCHANGE_MAX_QUANTITY, compareExchangeMarketRows, exchangeCurrency, exchangeFee, exchangeMarketMatches, type ExchangeCurrency, type ExchangeKind, type ExchangeListing, type ExchangeMarketPage, type ExchangeMarketQuery, type ExchangeMarketRow, type ExchangePurchaseReadiness, type ExchangePreparationTarget, type ExchangeReadinessReasonCode } from '../../shared/sunscar-exchange.js';
import { kv } from '../_storage.js';
import { readKvProjection } from '../_storage-projection.js';
import { withKvLock, withNonWaitingKvLocks } from '../_lock.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { battleLockedFor } from '../_elapsed-state.js';
import { FORGED_ITEM_ID } from '../_forged-item-registry.js';
import { recordEconomyTxn, recordExchangeResourceSale } from '../_economy.js';
import { pushOfflineNotice } from '../player/_offline-notices.js';
import { hasRecentIpOrFpOverlap } from '../_player-ips.js';
import { checkOutboundBudget, prepareAtomicOutboundBudgetCharge, senderTrustTier, withOutboundBudgetGate } from '../player/_transfer-budget.js';
import { isTradeCurrency, type TradeCurrency } from '../player/_trade-core.js';

// The Exchange is a player-to-player transfer channel like /api/player/trade,
// so it carries the same two rules: no buying from (or bidding against) an
// account on your own connection, and no listing the two currencies trade
// refuses outright. Before this, an alt could list junk at up to 1e9 for a
// main to buy (bypassing trade's caps, tax and budget), or sell Honor/Mythic
// Seals for 1 ryo. Existing seal listings still settle. The inventory view marks
// the two unavailable (_exchange-assets.ts), so the sell picker never offers them.
async function refuseSameConnection(player: string, seller: string): Promise<void> {
    let overlap = false;
    try { overlap = await hasRecentIpOrFpOverlap(player, seller); } catch { /* fail open, as trade does */ }
    if (overlap) throw new ExchangeError("You can't trade with someone sharing your connection.", 403);
}
import { kickPlayer } from '../_realtime/notify.js';
import { loadSettlementCatalogs, type SettlementCatalogs } from '../shop/_catalog.js';
import { balance, EXCHANGE_UNLISTABLE_RESOURCES, ExchangeError, exchangeGrantBlocker, exchangeInventory, grantAsset, objects, recoverExchangeDefinitions, removeAsset, sealAsset, unavailableReason, type SealedExchangeAsset } from './_exchange-assets.js';
import { liveHomeCharacter } from '../village/_home-visit.js';

type Obj = Record<string, unknown>;
type ExchangeBid = { player: string; playerName: string; amount: number };
/**
 * `bidHistory` keeps each bidder's best standing bid, highest first, so an
 * auction whose top bid cannot settle at close falls through to the next
 * bidder instead of cancelling (a bid is never escrowed, so the top bidder can
 * spend, bank or be over their transfer budget by close). `failedBidders` are
 * the bidders already tried at close. Both are server-only.
 */
export type StoredExchangeListing = ExchangeListing & { sealed: SealedExchangeAsset; fingerprint: string; failure?: string; recoveryKey?: string; saleNoticePending?: boolean;
    bidHistory?: ExchangeBid[]; failedBidders?: string[] };
const LIVE_INDEX = 'sunscar-exchange:live';
const PENDING_INDEX = 'sunscar-exchange:pending';
const HISTORY_LIMIT = 100;
const playerIndex = (name: string) => `sunscar-exchange:player:${name}`;
export const exchangeListingKey = (id: string) => `sunscar-exchange:listing:${id}`;
const pending = (l: ExchangeListing) => ['preparing', 'buying', 'cancelling'].includes(l.state);
const journal = (c: Obj): string[] => Array.isArray(c.sunscarExchangeReceipts) ? c.sunscarExchangeReceipts as string[] : [];
const stamp = (c: Obj, marker: string): Obj => ({ ...c, sunscarExchangeReceipts: [...new Set([...journal(c), marker])] });
export const publicListing = ({ sealed: _sealed, fingerprint: _fp, failure: _failure, recoveryKey: _recovery, saleNoticePending: _notice,
    bidHistory: _bids, failedBidders: _failed, ...listing }: StoredExchangeListing): ExchangeListing => ({ ...listing, currency: exchangeCurrency(listing) });

/** How many distinct bidders an auction remembers for close-time fallthrough. */
export const AUCTION_BID_HISTORY_LIMIT = 20;

/** Every bidder's best bid, highest first. Listings from before `bidHistory`
 * existed still have their `highestBid`, so it is always folded in. */
function auctionBids(listing: StoredExchangeListing): ExchangeBid[] {
    const best = new Map<string, ExchangeBid>();
    for (const bid of [...(listing.bidHistory ?? []), ...(listing.highestBid ? [listing.highestBid] : [])]) {
        const seen = best.get(bid.player);
        if (!seen || seen.amount < bid.amount) best.set(bid.player, bid);
    }
    return [...best.values()].sort((a, b) => b.amount - a.amount);
}

const bidsName = (listing: StoredExchangeListing, player: string) => auctionBids(listing).some(bid => bid.player === player);

/** Withdraw one bidder's bids; the next best standing bid becomes the high bid. */
function withdrawBidder(listing: StoredExchangeListing, player: string): Partial<StoredExchangeListing> {
    const rest = auctionBids(listing).filter(bid => bid.player !== player);
    return { highestBid: rest[0], bidHistory: rest };
}

const readinessPreparation = (code: ExchangeReadinessReasonCode): ExchangePreparationTarget | undefined => {
    if (code === 'companion-capacity' || code === 'duplicate-companion') return { screen: 'home', section: 'sanctuary', label: 'Manage companion roster' };
    if (code === 'inventory-capacity' || code === 'stack-capacity' || code === 'stack-quantity') return { screen: 'inventory', label: 'Manage inventory' };
    return undefined;
};

/** Two point reads, no locks, recovery, save mutation, reservation or events.
 * The purchase path repeats the same grant/funds checks under its lock. */
export async function exchangePurchaseReadiness(player: string, id: string): Promise<ExchangePurchaseReadiness> {
    const observedAt = Date.now();
    const blocked = (code: ExchangeReadinessReasonCode, message: string, listing?: StoredExchangeListing): ExchangePurchaseReadiness => ({
        listingId: id, observedAt, status: 'blocked', reasonCode: code, message,
        ...(readinessPreparation(code) ? { prepare: readinessPreparation(code) } : {}),
        ...(listing ? { listing: publicListing(listing) } : {}),
    });
    if (!/^[a-f0-9]{32}$/.test(id)) return blocked('listing-missing', 'This listing was not found.');
    const listing = await kv.get<StoredExchangeListing>(exchangeListingKey(id));
    if (!listing) return blocked('listing-missing', 'This listing was not found.');
    if (listing.seller === player) return blocked('own-listing', 'You cannot buy your own listing.', listing);
    if (listing.state === 'buying') return blocked('purchase-pending', listing.buyer === player
        ? 'This purchase is already awaiting confirmation. Use the saved trade recovery instead.'
        : 'Another player is purchasing this listing.', listing);
    if (listing.state !== 'active') return blocked('listing-unavailable', 'This listing is no longer available.', listing);
    const record = await kv.get<Obj>(`save:${player}`);
    const character = record?.character as Obj | undefined;
    if (!character) return blocked('listing-unavailable', 'Your current buyer state could not be verified.', listing);
    const currency = exchangeCurrency(listing);
    let available: number;
    try { available = balance(character[currency] ?? 0); }
    catch { return blocked('invalid-balance', 'Your stored balance could not be verified.', listing); }
    if (available < listing.price) return blocked('insufficient-funds', `You do not have enough ${EXCHANGE_CURRENCIES[currency]} for this listing.`, listing);
    const grantBlocker = exchangeGrantBlocker(character, listing.sealed, listing.quantity);
    if (grantBlocker) return blocked(grantBlocker.code, grantBlocker.message, listing);
    return { listingId: id, observedAt, status: 'ready', listing: publicListing(listing) };
}

function parseCurrency(value: unknown): ExchangeCurrency {
    if (value === undefined) return 'ryo';
    if (value === 'ryo' || value === 'fateShards') return value;
    throw new ExchangeError('Choose ryo or Fate Shards as the listing currency.', 400);
}

async function transition(current: StoredExchangeListing, patch: Partial<StoredExchangeListing>): Promise<StoredExchangeListing> {
    const next = { ...current, ...patch };
    // Match JSON storage on both success and ambiguous-write readback.
    if (next.buyer === undefined) delete next.buyer;
    if (next.highestBid === undefined) delete next.highestBid;
    const key = exchangeListingKey(current.id);
    if (pending(next)) {
        if (next.state !== current.state) next.recoveryKey = `${next.id}:${randomUUID()}`;
        await kv.hset(PENDING_INDEX, { [next.recoveryKey ?? next.id]: Date.now() });
    }
    try {
        if (!await kv.compareSet(key, current, next)) throw new ExchangeError('This listing changed. Refresh the Exchange.');
    } catch (error) {
        if (!isDeepStrictEqual(await kv.get(key), next)) throw error;
    }
    return next;
}

async function indexed(index: string): Promise<StoredExchangeListing[]> {
    const refs = await kv.hgetall<Record<string, number>>(index) ?? {};
    const ids = Object.keys(refs);
    const records: StoredExchangeListing[] = [];
    for (let i = 0; i < ids.length; i += 100) {
        const page = await kv.mget<StoredExchangeListing[]>(...ids.slice(i, i + 100).map(exchangeListingKey));
        records.push(...page.filter((v): v is StoredExchangeListing => !!v));
    }
    return records;
}

// Receipts are never aged out while a transfer is pending. Terminal listing
// records have no TTL: retries cannot become new purchases after a day passes.
async function cleanup(listing: StoredExchangeListing): Promise<void> {
    if (!['active', 'sold', 'cancelled', 'failed'].includes(listing.state)) return;
    if (listing.state !== 'active') await kv.hdel(LIVE_INDEX, listing.id);
    for (const actor of [listing.seller, listing.buyer].filter((v): v is string => !!v)) {
        await mutatePlayerSave(actor, ({ character }) => {
            const old = journal(character);
            // An expired lease's active-listing cleanup must never erase a
            // receipt belonging to the purchase that followed it.
            const next = old.filter(marker => listing.state === 'active' ? marker !== `${listing.id}:escrow` : !marker.startsWith(`${listing.id}:`));
            return { ok: true, character: next.length === old.length ? character : { ...character, sunscarExchangeReceipts: next }, value: null, write: next.length !== old.length };
        });
        const history = await indexed(playerIndex(actor));
        const terminal = history.filter(l => !pending(l) && l.state !== 'active').sort((a, b) => b.createdAt - a.createdAt);
        if (terminal.length > HISTORY_LIMIT) await kv.hdel(playerIndex(actor), ...terminal.slice(HISTORY_LIMIT).map(l => l.id));
    }
    await kv.hdel(PENDING_INDEX, listing.recoveryKey ?? listing.id);
}

async function applyLeg(listing: StoredExchangeListing, actor: string, leg: 'escrow' | 'purchase' | 'payment' | 'return', catalogs?: SettlementCatalogs) {
    // Two legs move value off an account. Escrowing a resource lot of a trade
    // currency charges the SELLER (the lot goes to whoever buys it). A purchase
    // charges the BUYER the price, so a junk listing at any price can no longer
    // move more out of an account than /api/player/trade would allow (owner
    // ruling 2026-11-29). Both share the sender's rolling budget with trade and
    // the treasury gifts.
    const paid = exchangeCurrency(listing);
    const budgetCurrency = leg === 'escrow' && listing.asset.kind === 'resource'
        && listing.asset.id !== 'ryo' && isTradeCurrency(listing.asset.id) ? listing.asset.id
        : leg === 'purchase' && isTradeCurrency(paid) ? paid : null;
    // Normal creation/recovery orders listing -> gate -> save. Account deletion
    // already holds a save, so its recovery scope only tries nested locks once
    // and defers on contention rather than waiting in the reverse order.
    const apply = () => applyLegToSave(listing, actor, leg, catalogs, budgetCurrency);
    return budgetCurrency ? withOutboundBudgetGate(actor, budgetCurrency, apply) : apply();
}

async function applyLegToSave(listing: StoredExchangeListing, actor: string, leg: 'escrow' | 'purchase' | 'payment' | 'return',
    catalogs: SettlementCatalogs | undefined, budgetCurrency: TradeCurrency | null) {
    const marker = `${listing.id}:${leg}`;
    const out = await mutatePlayerSave(actor, async ({ character, record }) => {
        const fresh = await kv.get<StoredExchangeListing>(exchangeListingKey(listing.id));
        const expectedState = leg === 'escrow' ? 'preparing' : leg === 'return' ? 'cancelling' : 'buying';
        if (!fresh || fresh.state !== expectedState || fresh.buyer !== listing.buyer || fresh.recoveryKey !== listing.recoveryKey) throw new Error('exchange-leg-state-changed');
        if (journal(character).includes(marker)) return { ok: true as const, character, value: null, write: false };
        let next: Obj = character;
        let recordPatch: Obj | undefined;
        let atomicProof: { key: string; expected?: unknown; value: unknown; ex: number } | undefined;
        const currency = exchangeCurrency(listing);
        if (leg === 'escrow') {
            if (await battleLockedFor(actor)) throw new ExchangeError('Finish your current battle before listing an asset.');
            if (listing.asset.kind === 'pet') {
                // Warfront only: the retired Colosseum ladder's defense docs can never be replaced.
                const defenses = [await kv.get<Obj>(`petladder:tactical:def:${actor}`)];
                if (defenses.some(defense => objects(defense?.pets).some(p => p.id === listing.asset.id))) throw new ExchangeError('Remove this companion from your ladder defense before listing it.');
            }
            const sealed = sealAsset(await recoverExchangeDefinitions({ ...record, character }), catalogs!, listing.asset.kind, listing.asset.id);
            // Seal the exact current pet/forged definition before removing it.
            listing = await transition(listing, { sealed, asset: sealed.asset });
            // Home practice lives in its own row between XP ticks
            // (api/village/_home-visit.ts), so the save alone can miss a pet
            // that is practicing right now. Check the live state; remove from
            // the stored character so this write never carries Home state.
            if (listing.asset.kind === 'pet') {
                const busy = unavailableReason(await liveHomeCharacter(actor, character), sealed);
                if (busy) throw new ExchangeError(busy);
            }
            next = removeAsset(character, sealed, listing.quantity);
            if (budgetCurrency) {
                const tier = await senderTrustTier(actor, character);
                const charge = await prepareAtomicOutboundBudgetCharge(actor, budgetCurrency, listing.quantity, tier);
                if (!charge.ok) throw new ExchangeError(charge.error, 409);
                atomicProof = charge.proof;
            }
        } else if (leg === 'purchase') {
            const seller = await kv.get<Obj>(`save:${listing.seller}`);
            if (!seller?.character) throw new ExchangeError('The seller’s account is no longer available.');
            balance(balance((seller.character as Obj)[currency] ?? 0) + listing.proceeds);
            if (balance(character[currency] ?? 0) < listing.price) throw new ExchangeError(`You do not have enough ${EXCHANGE_CURRENCIES[currency]} for this listing.`);
            // A resource lot can contain the payment currency itself. Require
            // funds up front, then preserve the delivered units when debiting.
            const delivered = grantAsset(character, listing.sealed, listing.quantity);
            next = { ...delivered, [currency]: balance(delivered[currency] ?? 0) - listing.price };
            if (budgetCurrency) {
                const tier = await senderTrustTier(actor, character);
                const charge = await prepareAtomicOutboundBudgetCharge(actor, budgetCurrency, listing.price, tier);
                if (!charge.ok) throw new ExchangeError(`Exchange purchases share your daily transfer limit. ${charge.error}`, 409);
                atomicProof = charge.proof;
            }
        } else if (leg === 'payment') {
            next = { ...character, [currency]: balance(balance(character[currency] ?? 0) + listing.proceeds) };
        } else next = grantAsset(character, listing.sealed, listing.quantity, true);
        if ((leg === 'purchase' || leg === 'return') && FORGED_ITEM_ID.test(listing.asset.id)) {
            recordPatch = { creatorItems: [...objects(record.creatorItems).filter(item => item.id !== listing.asset.id), listing.sealed.definition] };
        }
        return { ok: true as const, character: stamp(next, marker), value: null, recordPatch, atomicProof };
    });
    if (!out.ok) throw new ExchangeError(out.error, out.status);
    return listing;
}

async function recoverLocked(current: StoredExchangeListing, catalogs?: SettlementCatalogs): Promise<StoredExchangeListing> {
    let listing = current;
    if (listing.state === 'preparing') {
        try { listing = await applyLeg(listing, listing.seller, 'escrow', catalogs ?? await loadSettlementCatalogs()); }
        catch (error) {
            if (error instanceof ExchangeError) {
                // Re-read the sealed revision; definition sealing may already
                // have committed even when ownership validation then refused.
                const fresh = await kv.get<StoredExchangeListing>(exchangeListingKey(listing.id));
                if (fresh?.state === 'preparing') await cleanup(await transition(fresh, { state: 'failed', failure: error.message, completedAt: Date.now() }));
            }
            throw error;
        }
        listing = await transition(listing, { state: 'active' });
    }
    if (listing.state === 'buying') {
        try { await applyLeg(listing, listing.buyer!, 'purchase'); }
        catch (error) {
            // A refusal before a save commit is reversible. Storage errors are
            // ambiguous and leave the reservation intact for receipt recovery.
            if (error instanceof ExchangeError) {
                if (listing.listingType === 'auction' && (listing.auctionEndsAt ?? Infinity) <= Date.now()) {
                    // A winning bidder may spend or bank their balance, fill capacity,
                    // or be over their transfer budget by close. Their refusal must not
                    // void every honest under-bid, so the sale falls through to the next
                    // best bidder not yet tried. Only when none can settle does the
                    // auction close without a sale and return the escrowed asset.
                    const tried = [...new Set([...(listing.failedBidders ?? []), listing.buyer!])];
                    const next = auctionBids(listing).find(bid => !tried.includes(bid.player) && bid.player !== listing.seller);
                    if (next) {
                        const fee = exchangeFee(next.amount);
                        await kv.hset(playerIndex(next.player), { [listing.id]: listing.createdAt });
                        return recoverLocked(await transition(listing, { buyer: next.player, highestBid: next, price: next.amount, fee,
                            proceeds: next.amount - fee, failedBidders: tried }), catalogs);
                    }
                    listing = await transition(listing, { state: 'cancelling', buyer: undefined, failedBidders: tried });
                    // Continue through the normal seller return leg below.
                } else {
                    const reopened = await transition(listing, { state: 'active', buyer: undefined });
                    await kv.hdel(playerIndex(listing.buyer!), listing.id);
                    await cleanup(reopened);
                    throw error;
                }
            } else {
                throw error;
            }
        }
        if (listing.state === 'cancelling') {
            await applyLeg(listing, listing.seller, 'return');
            listing = await transition(listing, { state: 'cancelled', completedAt: Date.now() });
            await cleanup(listing);
            return listing;
        }
        await applyLeg(listing, listing.seller, 'payment');
        listing = await transition(listing, { state: 'sold', completedAt: Date.now(), saleNoticePending: true });
        // Telemetry uses a shared read/modify/write list; do not race the two
        // sides of our own trade against each other.
        await recordEconomyTxn({ txnId: `exchange:${listing.id}:buy`, player: listing.buyer!, currency: exchangeCurrency(listing), delta: -listing.price, source: 'sunscar.exchange' });
        await recordEconomyTxn({ txnId: `exchange:${listing.id}:sell`, player: listing.seller, currency: exchangeCurrency(listing), delta: listing.proceeds, source: 'sunscar.exchange' });
        // The two legs above are a transfer between players; only the fee
        // leaves the economy, so it is the sink the faucet:sink ledger counts.
        if (listing.fee > 0) await recordEconomyTxn({ txnId: `exchange:${listing.id}:fee`, player: listing.seller, currency: exchangeCurrency(listing), delta: -listing.fee, source: 'exchange.fee' });
        // The FS / BC / AS price thermometer (econ rebalance BTEI-07): one
        // sample per sold resource lot, recorded once at the sold transition.
        await recordExchangeResourceSale({ id: listing.id, seller: listing.seller, buyer: listing.buyer, asset: listing.asset,
            quantity: listing.quantity, price: listing.price, currency: exchangeCurrency(listing), fee: listing.fee, completedAt: listing.completedAt });
    }
    if (listing.state === 'sold' && listing.saleNoticePending) {
        try {
            await pushOfflineNotice(listing.seller, { kind: 'exchange-sale', by: listing.buyer!, sector: 0, at: listing.completedAt!,
                sale: { listingId: listing.id, seller: listing.seller, assetName: listing.asset.name, quantity: listing.quantity,
                    currency: exchangeCurrency(listing), price: listing.price, fee: listing.fee, proceeds: listing.proceeds } });
            listing = await transition(listing, { saleNoticePending: false });
            kickPlayer(listing.seller, 'exchange-sale');
        } catch {
            // The sale is already paid. Keep its recovery pointer and return
            // success; a notification outage must never undo or repeat payment.
            return listing;
        }
    }
    if (listing.state === 'cancelling') {
        try { await applyLeg(listing, listing.seller, 'return'); }
        catch (error) {
            if (error instanceof ExchangeError) throw new ExchangeError(`${error.message} Your goods remain safely held. Make room, then retry the cancellation.`, error.status, true);
            throw error;
        }
        listing = await transition(listing, { state: 'cancelled', completedAt: Date.now() });
    }
    await cleanup(listing);
    return listing;
}

export async function createExchangeListing(player: string, input: { requestId: string; kind: ExchangeKind; assetId: string; quantity: number; price: number; currency?: unknown; listingType?: unknown; durationHours?: unknown }): Promise<ExchangeListing> {
    const currency = parseCurrency(input.currency);
    if (!['item', 'pet', 'card', 'resource'].includes(input.kind) || !input.assetId || input.assetId.length > 160) throw new ExchangeError('Choose a valid asset.', 400);
    if (input.kind === 'resource' && EXCHANGE_UNLISTABLE_RESOURCES.has(input.assetId)) throw new ExchangeError('Honor Seals and Mythic Seals cannot be traded.', 400);
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > EXCHANGE_MAX_QUANTITY) throw new ExchangeError('Enter a valid whole quantity.', 400);
    if (!Number.isSafeInteger(input.price) || input.price < 1 || input.price > EXCHANGE_MAX_PRICE) throw new ExchangeError(`The total price must be between 1 and ${EXCHANGE_MAX_PRICE.toLocaleString()} ${EXCHANGE_CURRENCIES[currency]}.`, 400);
    const listingType = input.listingType === undefined ? 'fixed' : input.listingType;
    if (listingType !== 'fixed' && listingType !== 'auction') throw new ExchangeError('Choose fixed price or auction.', 400);
    const durationHours = Number(input.durationHours);
    if (listingType === 'auction' && ![6, 24, 48].includes(durationHours)) throw new ExchangeError('Choose an auction duration of 6, 24, or 48 hours.', 400);
    // A resource lot of Fate Shards, Bone Charms or Aura Stones hands that
    // currency to whoever buys it, at any price down to 1 (where the fee rounds
    // to 0). That made the Exchange a send door with no ceiling, next to
    // /api/player/trade and both treasury gifts, which all charge the rolling
    // outbound budget. Escrow happens at creation, so that is where this lot
    // is charged, under the same per-sender gate. A purchase charges the buyer
    // the price the same way (applyLeg), so a listing can no longer carry more
    // value off an account than direct trade allows.
    return createExchangeListingLocked(player, input, currency, listingType, durationHours);
}

async function createExchangeListingLocked(
    player: string,
    input: { requestId: string; kind: ExchangeKind; assetId: string; quantity: number; price: number },
    currency: ExchangeCurrency,
    listingType: 'fixed' | 'auction',
    durationHours: number,
): Promise<ExchangeListing> {
    const id = createHash('sha256').update(`${player}:${input.requestId}`).digest('hex').slice(0, 32);
    // Keep old ryo request fingerprints replayable across this rollout.
    const fingerprint = listingType === 'fixed'
        // Keep fixed-price retries from clients already in flight across this rollout replayable.
        ? JSON.stringify([input.kind, input.assetId, input.quantity, input.price, ...(currency === 'ryo' ? [] : [currency])])
        : JSON.stringify([input.kind, input.assetId, input.quantity, input.price, ...(currency === 'ryo' ? [] : [currency]), listingType, durationHours]);
    return withKvLock('sunscar-exchange:create', () => withKvLock(exchangeListingKey(id), async () => {
        let listing = await kv.get<StoredExchangeListing>(exchangeListingKey(id));
        if (listing && listing.fingerprint !== fingerprint) throw new ExchangeError('This request ID was already used for a different listing.');
        if (listing?.state === 'failed') throw new ExchangeError(listing.failure ?? 'This listing could not be created.');
        const catalogs = await loadSettlementCatalogs();
        if (!listing) {
            const live = await indexed(LIVE_INDEX);
            if (live.filter(l => l.seller === player && (pending(l) || l.state === 'active')).length >= EXCHANGE_LISTING_LIMIT) throw new ExchangeError(`You can have ${EXCHANGE_LISTING_LIMIT} open listings. Cancel or sell one first.`);
            if (live.length >= 2000) throw new ExchangeError('The Exchange is at capacity. Try again after a listing closes.');
            const record = await kv.get<Obj>(`save:${player}`);
            if (!record?.character) throw new ExchangeError('Player save not found.', 404);
            const sealed = sealAsset(await recoverExchangeDefinitions(record), catalogs, input.kind, input.assetId);
            const fee = exchangeFee(input.price);
            const createdAt = Date.now();
            listing = { id, seller: player, sellerName: String((record.character as Obj).name), sealed, asset: sealed.asset,
                quantity: input.quantity, price: input.price, currency, fee, proceeds: input.price - fee, createdAt, listingType,
                ...(listingType === 'auction' ? { auctionEndsAt: createdAt + durationHours * 3_600_000, bidCount: 0 } : {}), state: 'preparing', fingerprint };
            // Index first: an interruption can leave an inert pointer, never an
            // unfindable escrow. Nothing has been removed at this point.
            await kv.hset(LIVE_INDEX, { [id]: listing.createdAt });
            await kv.hset(playerIndex(player), { [id]: listing.createdAt });
            await kv.hset(PENDING_INDEX, { [id]: listing.createdAt });
            if (!await kv.set(exchangeListingKey(id), listing, { nx: true })) throw new ExchangeError('This listing is already being created. Refresh to recover it.');
        }
        const settled = await recoverLocked(listing, catalogs);
        return publicListing(settled);
    }, { failClosed: true, ttlSec: 60 }), { failClosed: true, ttlSec: 60 });
}

async function closeExpiredAuctionLocked(listing: StoredExchangeListing): Promise<StoredExchangeListing> {
    if (listing.listingType !== 'auction' || (listing.auctionEndsAt ?? Infinity) > Date.now() || listing.state !== 'active') return listing;
    if (!listing.highestBid) return recoverLocked(await transition(listing, { state: 'cancelling' }));
    const price = listing.highestBid.amount;
    const fee = exchangeFee(price);
    await kv.hset(playerIndex(listing.highestBid.player), { [listing.id]: listing.createdAt });
    return recoverLocked(await transition(listing, { state: 'buying', buyer: listing.highestBid.player, price, fee, proceeds: price - fee }));
}

export async function actOnExchangeListing(player: string, id: string, action: 'buy' | 'cancel' | 'bid', expectedPrice?: number, expectedCurrency?: unknown): Promise<ExchangeListing> {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new ExchangeError('Invalid listing.', 400);
    return withKvLock(exchangeListingKey(id), async () => {
        let listing = await kv.get<StoredExchangeListing>(exchangeListingKey(id));
        if (!listing) throw new ExchangeError('This listing was not found.', 404);
        if (listing.state === 'active' && listing.listingType === 'auction' && (listing.auctionEndsAt ?? Infinity) <= Date.now()) {
            listing = await closeExpiredAuctionLocked(listing);
        }
        if (action === 'bid') {
            if (listing.state !== 'active' || listing.listingType !== 'auction' || (listing.auctionEndsAt ?? 0) <= Date.now()) throw new ExchangeError('This auction is no longer accepting bids.');
            if (listing.seller === player) throw new ExchangeError('You cannot bid on your own auction.', 400);
            if (parseCurrency(expectedCurrency) !== exchangeCurrency(listing)) throw new ExchangeError('The bid currency does not match this auction.');
            // The bid can be committed just before the bidder index write fails.
            // Repair that pointer without raising the bid count or recharging it.
            if (listing.highestBid?.player === player && listing.highestBid.amount === expectedPrice) {
                await kv.hset(playerIndex(player), { [id]: listing.createdAt });
                return publicListing(listing);
            }
            await refuseSameConnection(player, listing.seller);
            if (!Number.isSafeInteger(expectedPrice) || expectedPrice! <= Math.max(listing.price, listing.highestBid?.amount ?? 0) || expectedPrice! > EXCHANGE_MAX_PRICE) throw new ExchangeError(`Your bid must be higher than ${(listing.highestBid?.amount ?? listing.price).toLocaleString()}.`, 400);
            const record = await kv.get<Obj>(`save:${player}`);
            const character = record?.character as Obj | undefined;
            if (!character || balance(character[exchangeCurrency(listing)] ?? 0) < expectedPrice!) throw new ExchangeError(`You need ${expectedPrice!.toLocaleString()} ${EXCHANGE_CURRENCIES[exchangeCurrency(listing)]} available to bid.`);
            // The winning bid is charged to the same rolling outbound budget as a
            // purchase (applyLeg). Refuse a bid that budget could not pay now, so
            // an account that can never settle cannot sit on top of the auction.
            // Close re-checks it authoritatively and falls through if it fails.
            const bidCurrency = exchangeCurrency(listing);
            if (isTradeCurrency(bidCurrency)) {
                const budget = await checkOutboundBudget(player, bidCurrency, expectedPrice!, await senderTrustTier(player, character));
                if (!budget.ok) throw new ExchangeError(`Exchange purchases share your daily transfer limit, so this bid could not be paid. ${budget.error}`, 409);
            }
            const grantBlocker = exchangeGrantBlocker(character, listing.sealed, listing.quantity);
            if (grantBlocker) throw new ExchangeError(`You cannot receive this item yet: ${grantBlocker.message}`);
            const bid: ExchangeBid = { player, playerName: String(character.name ?? player), amount: expectedPrice! };
            const bidHistory = [bid, ...auctionBids(listing).filter(b => b.player !== player)].slice(0, AUCTION_BID_HISTORY_LIMIT);
            listing = await transition(listing, { highestBid: bid, bidHistory, bidCount: (listing.bidCount ?? 0) + 1 });
            await kv.hset(playerIndex(player), { [id]: listing.createdAt });
            return publicListing(listing);
        }
        if (action === 'cancel' && listing.seller !== player) throw new ExchangeError('Only the seller may cancel this listing.', 403);
        if (action === 'buy' && listing.seller === player) throw new ExchangeError('You cannot buy your own listing.', 400);
        if (action === 'buy' && listing.listingType === 'auction') throw new ExchangeError('This listing is an auction. Place a bid instead.');
        if (action === 'buy' && expectedPrice !== listing.price) throw new ExchangeError('The quoted price does not match. Refresh before buying.');
        // Missing currency is a legacy ryo quote, never consent to spend shards.
        if (action === 'buy' && parseCurrency(expectedCurrency) !== exchangeCurrency(listing)) throw new ExchangeError('The quoted currency does not match. Refresh before buying.');
        if (listing.state === 'sold' && listing.buyer === player && action === 'buy') return publicListing(listing);
        if (listing.state === 'cancelled' && action === 'cancel') return publicListing(listing);
        if (listing.state === 'buying' && listing.buyer !== player && action === 'buy') throw new ExchangeError('Another player is purchasing this listing.');
        if (pending(listing)) listing = await recoverLocked(listing);
        if (listing.state === 'sold' && listing.buyer === player && action === 'buy') return publicListing(listing);
        if (listing.state === 'cancelled' && action === 'cancel') return publicListing(listing);
        if (listing.state !== 'active') throw new ExchangeError('This listing is no longer available.');
        // Once a bid stands the auction is binding on the seller: pulling it
        // when bids look low would turn every auction into free price
        // discovery at the bidders' expense. Account deletion/ban removal goes
        // through its own path and is unaffected.
        if (action === 'cancel' && listing.listingType === 'auction' && listing.highestBid) {
            throw new ExchangeError('This auction already has a bid, so it can no longer be cancelled. It will close for the highest bidder when the timer ends.', 409);
        }
        if (action === 'buy') await refuseSameConnection(player, listing.seller);
        if (action === 'buy') await kv.hset(playerIndex(player), { [id]: listing.createdAt });
        listing = await transition(listing, action === 'buy' ? { state: 'buying', buyer: player } : { state: 'cancelling' });
        return publicListing(await recoverLocked(listing));
    }, { failClosed: true, ttlSec: 60 });
}

/** What a market filter or sort reads from each listing row. Projected in the
 *  database (Postgres mgetProjected), so browsing never transfers the sealed
 *  definitions, stats or artwork of listings that are not on the page. The
 *  text a search matches is only read when there is a search term. */
const MARKET_PROJECTION = {
    state: ['state'], price: ['price'], highestBid: ['highestBid', 'amount'], currency: ['currency'], createdAt: ['createdAt'],
    category: ['asset', 'category'], rarity: ['asset', 'rarity'],
} as const;
const MARKET_SEARCH_PROJECTION = {
    ...MARKET_PROJECTION, sellerName: ['sellerName'], name: ['asset', 'name'], description: ['asset', 'description'],
} as const;
const MARKET_READ_CHUNK = 500;

/**
 * One page of the open market, filtered, sorted and paged on the server.
 *
 * Reads: the live-index hash (ids only), ONE projected read of the listing
 * rows it names — each row's filter/sort fields, not its sealed asset — and
 * the full records of the ≤ EXCHANGE_MARKET_PAGE_SIZE listings on the page.
 * The projected read still visits every live row (bounded by the Exchange's
 * 2,000-listing capacity): storage has no queryable index over listing
 * fields, and adding one is a schema change. What it no longer does is load
 * or ship every listing in full.
 *
 * A page is a view, not an authorization: buying re-validates the listing,
 * its price and currency, the buyer's funds and capacity under the lock.
 */
export async function exchangeMarketPage(player: string, query: ExchangeMarketQuery): Promise<ExchangeMarketPage> {
    const refs = await kv.hgetall<Record<string, number>>(LIVE_INDEX) ?? {};
    const ids = Object.keys(refs);
    const projection = query.search.trim() ? MARKET_SEARCH_PROJECTION : MARKET_PROJECTION;
    const projected: Array<Record<string, unknown> | null> = [];
    for (let i = 0; i < ids.length; i += MARKET_READ_CHUNK) {
        projected.push(...await readKvProjection(kv, ids.slice(i, i + MARKET_READ_CHUNK).map(exchangeListingKey), projection));
    }
    let balances = { ryo: 0, fateShards: 0 };
    if (query.affordable) {
        // The viewer's stored purse — the same balances a purchase is checked against.
        const [purse] = await readKvProjection(kv, [`save:${player}`], { ryo: ['character', 'ryo'], fateShards: ['character', 'fateShards'] });
        balances = { ryo: Number(purse?.ryo) || 0, fateShards: Number(purse?.fateShards) || 0 };
    }
    const rows: ExchangeMarketRow[] = [];
    for (const [index, row] of projected.entries()) {
        if (!row || row.state !== 'active') continue;
        rows.push({
            id: ids[index]!, sellerName: String(row.sellerName ?? ''), price: Number(row.highestBid) || Number(row.price) || 0,
            ...(row.currency === 'fateShards' || row.currency === 'ryo' ? { currency: row.currency } : {}),
            createdAt: Number(row.createdAt) || 0, name: String(row.name ?? ''), description: String(row.description ?? ''),
            category: String(row.category ?? ''), rarity: String(row.rarity ?? ''),
        });
    }
    const matching = rows.filter(row => exchangeMarketMatches(query, row, balances)).sort((a, b) => compareExchangeMarketRows(query.sort, a, b));
    const pages = Math.max(1, Math.ceil(matching.length / EXCHANGE_MARKET_PAGE_SIZE));
    // A page past the end (a listing sold since the viewer paged) lands on the last one.
    const page = Math.min(query.page, pages);
    const onPage = matching.slice((page - 1) * EXCHANGE_MARKET_PAGE_SIZE, page * EXCHANGE_MARKET_PAGE_SIZE);
    const records = onPage.length ? await kv.mget<StoredExchangeListing[]>(...onPage.map(row => exchangeListingKey(row.id))) : [];
    // The full record is re-checked: a listing bought or cancelled between the
    // two reads drops out rather than being offered.
    const listings = records.filter((l): l is StoredExchangeListing => !!l && l.state === 'active').map(publicListing);
    return { v: 2, query: { ...query, page }, page, pageSize: EXCHANGE_MARKET_PAGE_SIZE, pages, total: matching.length, listings };
}

/**
 * Everything the Exchange screen shows for `player`. With a `market` query
 * (current clients) the open market is one server-built page; without one
 * (a client from before server paging) it is every active listing, exactly as
 * that client expects — it filters and pages locally and would otherwise
 * conclude most of the market had vanished.
 */
export async function exchangeSnapshot(player: string, options: { market?: ExchangeMarketQuery } = {}) {
    const history = await indexed(playerIndex(player));
    const recoveryErrors: string[] = [];
    for (const listing of history.filter(l => (pending(l) || l.saleNoticePending) && (l.seller === player || l.buyer === player))) {
        try {
            await withKvLock(exchangeListingKey(listing.id), async () => {
                const fresh = await kv.get<StoredExchangeListing>(exchangeListingKey(listing.id));
                if (fresh) await recoverLocked(fresh);
            }, { failClosed: true, ttlSec: 60 });
        } catch (error) { recoveryErrors.push(error instanceof ExchangeError ? error.message : 'A trade is still settling. Refresh to retry safely.'); }
    }
    const [live, mine, catalogs] = await Promise.all([options.market ? null : indexed(LIVE_INDEX), indexed(playerIndex(player)), loadSettlementCatalogs()]);
    const out = await mutatePlayerSave(player, async ({ character, record }) => {
        // Browsing is a read. It persists something only when the Exchange's
        // own answer depends on work the stored save does not hold yet: a forged
        // definition recovered from the registry, or an elapsed settlement (a
        // finished barn, a pet-shape migration) that changes what can be listed.
        // Idle regen and the other projections every mutation applies are
        // re-derived by the next real write, so an unchanged browse no longer
        // rewrites the save or mints a new _saveVersion on every visit.
        // (`record` here carries only settled vitals, which the inventory never reads.)
        const recovered = await recoverExchangeDefinitions({ ...record, character });
        const creatorItems = objects(recovered.creatorItems);
        // The settle helpers hand back the very same character when they change
        // nothing, so the inventory only has to be compared when one of them did.
        const settled = character !== (record.character as Obj);
        const write = !isDeepStrictEqual(creatorItems, objects(record.creatorItems))
            || (settled && !isDeepStrictEqual(exchangeInventory({ ...recovered, character }, catalogs), exchangeInventory(record, catalogs)));
        return { ok: true, character, value: null, recordPatch: { creatorItems }, write };
    });
    if (!out.ok) throw new ExchangeError(out.error, out.status);
    // One record answers everything — the stored save at its stored version
    // when nothing needed persisting, the committed one otherwise — so the
    // character, inventory, definitions and version can never disagree.
    const record = out.record;
    const defenses = [await kv.get<Obj>(`petladder:tactical:def:${player}`)];
    const defenseIds = new Set(defenses.flatMap(defense => objects(defense?.pets).map(p => String(p.id))));
    const market = options.market
        ? { market: await exchangeMarketPage(player, options.market) }
        : { listings: live!.filter(l => l.state === 'active').map(publicListing) };
    return { ...market,
        activity: mine.filter(l => l.seller === player || l.buyer === player).sort((a, b) => b.createdAt - a.createdAt).map(publicListing),
        inventory: exchangeInventory(record, catalogs).map(asset => asset.kind === 'pet' && defenseIds.has(asset.id) ? { ...asset, unavailable: 'Remove this companion from your ladder defense before listing it.' } : asset), character: record.character as Obj, _saveVersion: out._saveVersion,
        creatorItems: objects(record.creatorItems),
        recoveryErrors: [...new Set(recoveryErrors)] };
}

/** Invoked by the existing five-minute settlement scheduler, including boot.
 * Pending pointers are written before any money or ownership changes, so
 * recovery also completes when both traders have gone offline. */
export async function recoverPendingExchangeListings(limit = 50) {
    const refs = await kv.hgetall<Record<string, number>>(PENDING_INDEX) ?? {};
    const ids = Object.keys(refs).sort((a, b) => refs[a] - refs[b]).slice(0, limit);
    const result = { recovered: 0, failures: [] as string[] };
    for (const ref of ids) {
        const id = ref.split(':')[0];
        try {
            await withKvLock(exchangeListingKey(id), async () => {
                const listing = await kv.get<StoredExchangeListing>(exchangeListingKey(id));
                if (listing) {
                    const recovered = await recoverLocked(listing);
                    if (recovered.saleNoticePending) throw new Error('Sale completed; seller notification is awaiting delivery.');
                    if (ref !== (listing.recoveryKey ?? id)) await kv.hdel(PENDING_INDEX, ref);
                } else if (Date.now() - refs[ref] > 120_000) {
                    await kv.hdel(PENDING_INDEX, ref);
                    await kv.hdel(LIVE_INDEX, id);
                }
            }, { failClosed: true, ttlSec: 60 });
            result.recovered++;
        } catch (error) {
            result.failures.push(`${id}: ${error instanceof Error ? error.message : 'recovery pending'}`);
            // A full collection waiting for a return must not starve later trades.
            await kv.hset(PENDING_INDEX, { [ref]: Date.now() });
        }
    }
    return result;
}

/** Fields read from each live listing to find a departing player's rows. */
const DELETION_PROJECTION = { seller: ['seller'], bidder: ['highestBid', 'player'] } as const;

/**
 * Close out every Exchange row that names a player whose account is being
 * deleted. Runs BEFORE the save is removed (account deletion composes it), so
 * any settlement that still needs the departing save can finish against it.
 *
 * Slugs are reusable. A listing left open would otherwise belong to whoever
 * registers the name next: their `cancel` would run the return leg and hand
 * them the escrowed asset, and a buyer's payment would land on them.
 *
 *  - A trade already in flight finishes through the normal recovery
 *    (recoverLocked), exactly as the five-minute scheduler would finish it, so
 *    a counterparty who already paid or delivered is made whole. An expired
 *    auction settles with its winning bid first, for the same reason.
 *  - The seller's listings that are still open are then VOIDED: moved straight
 *    to `cancelled` without a return leg. The escrowed asset was taken from the
 *    save being deleted, so it leaves with it. Bids are never escrowed (a bid
 *    only checks the bidder's balance; the purchase leg debits the winner), so
 *    there is nothing to refund to a live bidder.
 *  - The player's own standing high bid on someone else's open auction is
 *    withdrawn. Otherwise the auction would close against a reused name and
 *    charge an unrelated newcomer for it.
 *  - The player index row goes last, and only when nothing above failed, so a
 *    retried deletion can still find what is left.
 */
async function exchangeListingIdsNaming(player: string): Promise<Set<string>> {
    const ids = new Set(Object.keys(await kv.hgetall<Record<string, number>>(playerIndex(player)) ?? {}));
    // The player index already lists every listing the player created or bid
    // on; the live index is read too (two projected fields per row) so a lost
    // index pointer cannot hide an open listing.
    const liveIds = Object.keys(await kv.hgetall<Record<string, number>>(LIVE_INDEX) ?? {});
    for (let i = 0; i < liveIds.length; i += MARKET_READ_CHUNK) {
        const chunk = liveIds.slice(i, i + MARKET_READ_CHUNK);
        const rows = await readKvProjection(kv, chunk.map(exchangeListingKey), DELETION_PROJECTION);
        rows.forEach((row, index) => { if (row && (row.seller === player || row.bidder === player)) ids.add(chunk[index]!); });
    }
    return ids;
}

/**
 * Take a permanently banned player off the market (owner ruling 2026-11-04).
 * Unlike deletion the save stays, so the seller's open listings are cancelled
 * through the ordinary return leg (the escrow goes back to their save, exactly
 * as their own Cancel would), and a standing high bid on someone else's auction
 * is withdrawn so a player who can no longer log in cannot win it. Trades
 * already in flight finish first. A timed ban never calls this.
 */
export async function pullExchangeListingsOfBannedPlayer(player: string): Promise<{ closed: string[]; failures: string[] }> {
    const out = { closed: [] as string[], failures: [] as string[] };
    for (const id of await exchangeListingIdsNaming(player)) {
        if (!/^[a-f0-9]{32}$/.test(id)) continue;
        try {
            await withKvLock(exchangeListingKey(id), async () => {
                const key = exchangeListingKey(id);
                let listing = await kv.get<StoredExchangeListing>(key);
                if (!listing) return;
                if (listing.seller !== player && !bidsName(listing, player)) return;
                if (listing.state === 'active' && listing.listingType === 'auction' && (listing.auctionEndsAt ?? Infinity) <= Date.now()) {
                    listing = await closeExpiredAuctionLocked(listing);
                }
                if (pending(listing)) listing = await recoverLocked(listing);
                if (listing.state !== 'active') return;
                if (listing.seller === player) {
                    listing = await recoverLocked(await transition(listing, { state: 'cancelling' }));
                    if (listing.state === 'cancelled') out.closed.push(id);
                    else throw new Error(`the return leg left the listing ${listing.state}`);
                } else if (bidsName(listing, player)) {
                    await transition(listing, withdrawBidder(listing, player));
                }
            }, { failClosed: true, ttlSec: 60 });
        } catch (error) {
            out.failures.push(`exchange listing ${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    return out;
}

export async function settleExchangeForDeletedPlayer(player: string): Promise<{ closed: string[]; failures: string[] }> {
    // Deletion must retain its save lock/fence through teardown. Never queue
    // for a listing, gate, or another actor's save while holding that lock:
    // a normal settlement may own that lock and be waiting for this save.
    return withNonWaitingKvLocks(() => settleDeletedPlayerListings(player));
}

async function settleDeletedPlayerListings(player: string): Promise<{ closed: string[]; failures: string[] }> {
    const out = { closed: [] as string[], failures: [] as string[] };
    const ids = await exchangeListingIdsNaming(player);
    for (const id of ids) {
        if (!/^[a-f0-9]{32}$/.test(id)) continue;
        try {
            await withKvLock(exchangeListingKey(id), async () => {
                const key = exchangeListingKey(id);
                let listing = await kv.get<StoredExchangeListing>(key);
                if (!listing) return;
                if (listing.seller !== player && listing.buyer !== player && !bidsName(listing, player)) return;
                listing = await closeExpiredAuctionLocked(listing).catch(async (error) => {
                    if (!(error instanceof ExchangeError)) throw error;
                    return (await kv.get<StoredExchangeListing>(key)) ?? listing!;
                });
                if (pending(listing) || listing.saleNoticePending) {
                    try { listing = await recoverLocked(listing); }
                    catch (error) {
                        // A refusal leaves the listing in a definite state (a
                        // refused purchase reopens it; a refused return stays
                        // `cancelling`). Storage errors are ambiguous: stop.
                        if (!(error instanceof ExchangeError)) throw error;
                        listing = (await kv.get<StoredExchangeListing>(key)) ?? listing;
                    }
                }
                if (listing.seller === player && (listing.state === 'active' || listing.state === 'cancelling')) {
                    listing = await transition(listing, { state: 'cancelled', completedAt: Date.now(), failure: 'The seller account was deleted.' });
                    await cleanup(listing);
                    out.closed.push(id);
                } else if (listing.state === 'active' && bidsName(listing, player)) {
                    listing = await transition(listing, withdrawBidder(listing, player));
                }
                if (pending(listing)) throw new Error('a trade on this listing is still settling');
            }, { failClosed: true, ttlSec: 60 });
        } catch (error) {
            out.failures.push(`exchange listing ${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    if (!out.failures.length) await kv.del(playerIndex(player));
    return out;
}

/** Expire auctions from the live index and settle their winning bid through
 * the same recoverable purchase journal used by fixed price trades. */
export async function recoverExpiredExchangeAuctions(limit = 50) {
    const refs = await kv.hgetall<Record<string, number>>(LIVE_INDEX) ?? {};
    const ids = Object.keys(refs);
    let closed = 0;
    for (let i = 0; i < ids.length && closed < limit; i += 100) {
        const rows = await kv.mget<StoredExchangeListing[]>(...ids.slice(i, i + 100).map(exchangeListingKey));
        for (const candidate of rows) {
            if (!candidate || candidate.state !== 'active' || candidate.listingType !== 'auction' || (candidate.auctionEndsAt ?? Infinity) > Date.now()) continue;
            await withKvLock(exchangeListingKey(candidate.id), async () => {
                const listing = await kv.get<StoredExchangeListing>(exchangeListingKey(candidate.id));
                if (!listing || listing.state !== 'active' || listing.listingType !== 'auction' || (listing.auctionEndsAt ?? Infinity) > Date.now()) return;
                await closeExpiredAuctionLocked(listing);
            }, { failClosed: true, ttlSec: 60 });
            closed++;
            if (closed >= limit) break;
        }
    }
    return { closed };
}
