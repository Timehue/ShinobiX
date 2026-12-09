/*
 * What a coast bracket pays (docs/coast-of-exiles-plan.md, 10.1). Nothing is
 * paid in Tide Coins or rated; the prizes are broker goods:
 *
 *   picks     the champion picks two of this week's posted broker goods and the
 *             runner-up one, free. A pick is any common good on offer at any of
 *             the five brokers this week.
 *   restock   every member of the champion's faction gets one free broker
 *             restock within 24 hours: their purchase counts at their own
 *             faction's broker start over for the week. A repeat win while the
 *             window is open renews the window but does not give a second one.
 *
 *   coast:bracket-award:<eventId>      written once, so a bracket pays once
 *   coast:bracket-prize:<slug>         picks left and the requests that spent them
 *   coast:bracket-restock:<faction>    the faction's open window
 *   coast:bracket-restock-used:<slug>:<faction>:<window start>
 *
 * Every grant is one save write with a settlement receipt, so a retried pick
 * never grants twice.
 */
import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeLogValue } from '../_safe-log.js';
import { inventoryGrowthBlock } from '../_inventory-capacity.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave, type PlayerCharacter, type PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { COAST_FACTIONS, COAST_FACTION_NAMES, cleanCoastPledge, type CoastFaction } from '../../shared/coast-factions.js';
import { coastBrokerGood, coastBrokerOffers, COAST_SPECIALTY_GOODS } from '../../shared/coast-broker-catalog.js';
import type { Tournament } from '../../shared/tournaments.js';
import { coastBrokerCountKey, coastBrokerLockKey, coastBrokerWeekOf, COAST_BROKER_COUNT_TTL_SEC, grantCoastBrokerItem, readCoastBrokerCounts } from './_broker-shop.js';

export const COAST_BRACKET_CHAMPION_PICKS = 2;
export const COAST_BRACKET_RUNNER_UP_PICKS = 1;
export const COAST_BRACKET_RESTOCK_MS = 24 * 60 * 60 * 1000;
/** Unclaimed picks are kept a week. */
const PRIZE_TTL_SEC = 7 * 24 * 60 * 60;

const awardKey = (eventId: string) => `coast:bracket-award:${eventId}`;
export const coastBracketPrizeKey = (slug: string) => `coast:bracket-prize:${slug}`;
export const coastBracketRestockKey = (faction: CoastFaction) => `coast:bracket-restock:${faction}`;
const restockUsedKey = (slug: string, faction: CoastFaction, start: number) => `coast:bracket-restock-used:${slug}:${faction}:${start}`;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;

/** `awarded`: the bracket grants already added here, so a retried award never adds picks twice. */
type Prize = { picks: number; claimed: string[]; awarded: string[] };
type Restock = { startedAt: number; until: number };

const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
function cleanPrize(raw: unknown): Prize {
    const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const ids = (raw: unknown) => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string').slice(-20) : []);
    return { picks: whole(value.picks), claimed: ids(value.claimed), awarded: ids(value.awarded) };
}
function cleanRestock(raw: unknown): Restock | null {
    const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
    return value && whole(value.startedAt) && whole(value.until) ? { startedAt: whole(value.startedAt), until: whole(value.until) } : null;
}
const isFaction = (value: unknown): value is CoastFaction => typeof value === 'string' && (COAST_FACTIONS as readonly string[]).includes(value);

/** Add a bracket's picks once: `grantId` is recorded in the same write, so a retry after a crash adds nothing. */
async function addPicks(slug: string, picks: number, grantId: string) {
    await withKvLock(coastBracketPrizeKey(slug), async () => {
        const prize = cleanPrize(await kv.get(coastBracketPrizeKey(slug)));
        if (prize.awarded.includes(grantId)) return;
        await kv.set(coastBracketPrizeKey(slug), { ...prize, picks: prize.picks + picks, awarded: [...prize.awarded, grantId].slice(-20) }, { ex: PRIZE_TTL_SEC });
    }, lockOptions);
}

/**
 * Pay a finished coast bracket, once. Called by the tournament after its final,
 * and again by the tournament tick, which can overlap it; the award row's lock
 * and each grant's id keep that to one payout. Never throws, and a retry after
 * a partial payout finishes it.
 */
export async function awardCoastBracket(event: Tournament, now = Date.now()): Promise<void> {
    try {
        if (!event.coast || event.status !== 'complete' || !event.champion) return;
        await withKvLock(awardKey(event.id), () => payCoastBracket(event, now), lockOptions);
    } catch (error) {
        console.error('[coast/bracket] prize not paid yet', safeLogValue(event.id), error instanceof Error ? error.message : String(error));
    }
}

async function payCoastBracket(event: Tournament, now: number): Promise<void> {
    // The award row is kept for good. The tournament tick calls this for as long as the finished
    // event stands, and a row that expired would let a later call pay the bracket a second time.
    const award = await kv.get<{ champion?: boolean; runnerUp?: boolean; restock?: boolean }>(awardKey(event.id)) ?? {};
    const done = { ...award };
    if (done.champion && done.runnerUp && done.restock) return;
    const final = event.matches.filter((match) => match.round === event.rounds).find((match) => match.winner === event.champion);
    const runnerUpId = final ? (final.a === event.champion ? final.b : final.a) : null;
    const member = (entryId: string | null) => event.entries.find((entry) => entry.id === entryId)?.members[0];
    const champion = member(event.champion);
    const runnerUp = member(runnerUpId);
    if (champion && !done.champion) { await addPicks(champion.id, COAST_BRACKET_CHAMPION_PICKS, `${event.id}:champion`); done.champion = true; await kv.set(awardKey(event.id), done); }
    if (runnerUp && !done.runnerUp) { await addPicks(runnerUp.id, COAST_BRACKET_RUNNER_UP_PICKS, `${event.id}:runner-up`); done.runnerUp = true; await kv.set(awardKey(event.id), done); }
    if (champion && isFaction(champion.faction) && !done.restock) {
        const faction = champion.faction;
        await withKvLock(coastBracketRestockKey(faction), async () => {
            const open = cleanRestock(await kv.get(coastBracketRestockKey(faction)));
            const window = open && open.until > now ? { startedAt: open.startedAt, until: now + COAST_BRACKET_RESTOCK_MS } : { startedAt: now, until: now + COAST_BRACKET_RESTOCK_MS };
            await kv.set(coastBracketRestockKey(faction), window, { ex: Math.ceil(COAST_BRACKET_RESTOCK_MS / 1000) + 3600 });
        }, lockOptions);
        done.restock = true;
        await kv.set(awardKey(event.id), done);
    }
}

// ─── the player's side ──────────────────────────────────────────────────────

export type CoastBracketPrizeView = { picks: number; restock: { faction: CoastFaction; until: number; used: boolean } | null };

export async function coastBracketPrizeView(slug: string, pledge: CoastFaction | null, now = Date.now()): Promise<CoastBracketPrizeView> {
    const prize = cleanPrize(await kv.get(coastBracketPrizeKey(slug)));
    if (!pledge) return { picks: prize.picks, restock: null };
    const window = cleanRestock(await kv.get(coastBracketRestockKey(pledge)));
    if (!window || window.until <= now) return { picks: prize.picks, restock: null };
    const used = (await kv.get(restockUsedKey(slug, pledge, window.startedAt))) !== null;
    return { picks: prize.picks, restock: { faction: pledge, until: window.until, used } };
}

type Refusal = { ok: false; status: number; code: string; error: string };
const refuse = (status: number, code: string, error: string): Refusal => ({ ok: false, status, code, error });

/** Take one free pick: a common good posted at any broker this week. Safe to repeat with the same `requestId`. */
export async function claimCoastBracketPick(input: { slug: string; goodId: unknown; requestId: string }, now = Date.now()): Promise<{ ok: true; replayed: boolean; itemId: string; count: number; picks: number; character: PlayerCharacter; _saveVersion: number } | Refusal> {
    const { slug, requestId } = input;
    const good = coastBrokerGood(input.goodId);
    const week = coastBrokerWeekOf(now);
    if (!good || !coastBrokerOffers(good.faction, week).some((offer) => offer.id === good.id)) return refuse(409, 'not-on-offer', 'No broker has that posted this week.');
    if (!ITEM_CATALOG[good.itemId]) return refuse(409, 'not-configured', 'That good is not in the item catalog.');
    const digest = createHash('sha256').update(`${slug}:${requestId}`).digest('hex').slice(0, 40);
    const receiptId = `coast-bracket-pick-${digest}`;
    const fingerprint = `coast-bracket-pick:${good.id}`;
    return withKvLock(coastBracketPrizeKey(slug), async () => {
        const prize = cleanPrize(await kv.get(coastBracketPrizeKey(slug)));
        const already = prize.claimed.includes(requestId);
        if (!already && prize.picks < 1) return refuse(409, 'no-picks', 'You have no bracket picks to take.');
        const out: { refused: Refusal | null } = { refused: null };
        const stop = (why: Refusal): PlayerSaveMutation<never> => { out.refused = why; return { ok: false, status: why.status, error: why.error }; };
        const saved = await mutatePlayerSave<{ replayed: boolean }>(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, receiptId, fingerprint);
            if (seen.status === 'replay') return { ok: true, character, write: false, value: { replayed: true } };
            if (seen.status !== 'fresh') return stop(refuse(409, 'request-conflict', 'That request was already used for a different pick.'));
            // The prize row says this request was spent, but the save's receipt has rolled off: never grant it twice.
            if (already) return stop(refuse(409, 'already-claimed', 'That pick was already taken.'));
            const granted = grantCoastBrokerItem(character, good.itemId, good.count);
            if (!granted.ok) return stop(refuse(granted.status, granted.errorCode, granted.error));
            const grew = inventoryGrowthBlock(character, granted.character);
            if (grew) return stop(refuse(grew.status, grew.reason, grew.error));
            return {
                ok: true,
                character: appendSettlementReceipt(granted.character, seen.receipts, { requestId: receiptId, fingerprint, value: { goodId: good.id }, settledAt: now }),
                value: { replayed: false },
            };
        });
        if (!saved.ok) return out.refused ?? refuse(saved.status, saved.code ?? 'save-failed', saved.error);
        const left = already ? prize.picks : Math.max(0, prize.picks - 1);
        if (!already) await kv.set(coastBracketPrizeKey(slug), { ...prize, picks: left, claimed: [...prize.claimed, requestId].slice(-20) }, { ex: PRIZE_TTL_SEC });
        return { ok: true as const, replayed: saved.value.replayed, itemId: good.itemId, count: good.count, picks: left, character: saved.character, _saveVersion: saved._saveVersion };
    }, lockOptions);
}

/** Use the faction's free restock: this week's purchase counts at the player's own broker start over. Once per window. */
export async function useCoastBracketRestock(slug: string, now = Date.now()): Promise<{ ok: true; faction: CoastFaction } | Refusal> {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    const pledge = cleanCoastPledge(save?.character?.coastPledge)?.faction;
    if (!pledge) return refuse(403, 'not-pledged', 'Only pledged players share in a bracket win.');
    const window = cleanRestock(await kv.get(coastBracketRestockKey(pledge)));
    if (!window || window.until <= now) return refuse(409, 'no-restock', `${COAST_FACTION_NAMES[pledge]} has no bracket restock open.`);
    const used = await kv.set(restockUsedKey(slug, pledge, window.startedAt), now, { nx: true, ex: Math.ceil((window.until - now) / 1000) + 7 * 86400 });
    if (used === null) return refuse(409, 'restock-used', 'You have already used this restock.');
    const week = coastBrokerWeekOf(now);
    const countKey = coastBrokerCountKey(slug, week);
    const ids = new Set([...coastBrokerOffers(pledge, week).map((good) => good.id), ...COAST_SPECIALTY_GOODS.filter((good) => good.faction === pledge).map((good) => good.id)]);
    try {
        await withKvLock(coastBrokerLockKey(slug), async () => {
            const counts = await readCoastBrokerCounts(countKey);
            const kept = Object.fromEntries(Object.entries(counts).filter(([id]) => !ids.has(id)));
            await kv.set(countKey, kept, { ex: COAST_BROKER_COUNT_TTL_SEC });
        }, lockOptions);
    } catch (error) {
        // Nothing was restocked, so the restock is not spent: give the marker back and let the player retry.
        await kv.del(restockUsedKey(slug, pledge, window.startedAt)).catch(() => undefined);
        throw error;
    }
    return { ok: true, faction: pledge };
}
