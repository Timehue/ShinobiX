/*
 * The sealed messenger (shared/sealed-messenger.ts has the rules): the one live
 * event, who is really standing where, the fights, the informant's price, and
 * the pay.
 *
 * One row holds the whole event. Nothing ticks: every read brings the row up to
 * the present under the row's lock. Nothing here trusts the browser for where a
 * player is, which side they are on, or how a fight ended:
 *   - a player's side is the village on their save;
 *   - "beside a courier" and "with the informant" are the server's own presence
 *     record for that player;
 *   - a fight with a courier's guard or the informant's minder is a sealed world
 *     fight, scored once per fight token by api/missions/report-ai-fight.ts;
 *   - a duel between a raider and an escort is scored from the finished PvP
 *     session by the PvP terminal settlement, once per battle id;
 *   - the second mark's price is taken from the raider's save here, once, behind
 *     a settlement receipt.
 * Which courier is real never leaves this file except through messengerView,
 * which tells only the defending village until a satchel is opened. Nothing
 * hidden can be worked out from the event's id either: the marks, the roads,
 * the tie-break and each raider's clues are drawn from a random secret made
 * here at the start, kept on the row and shown in no view.
 * Pay is worked out from the row and written once per player per event, behind
 * a settlement receipt: Ryō, Bone Charms and resources.
 *
 * The calendar starts it on its day (api/world/_event-calendar.ts), and an
 * admin can start or stop one by hand (api/admin/sealed-messenger.ts).
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { postVillageHerald } from '../_announce.js';
import { recordEconomyTxn } from '../_economy.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { hasRecentIpOrFpOverlapStrict } from '../_player-ips.js';
import { onlineStore } from '../_realtime/online-store.js';
import { ATTACKABLE_MIN_LEVEL } from '../_realtime/presence-gating.js';
import { eventMedallion, withMedallion } from './_event-medallion.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { pvpWorldBattleSector } from '../pvp/_sector-war-continuation.js';
import { classifyPvpTerminal, pvpWinShortMult } from '../pvp/_valid-fight.js';
import { pvpSessionMayGrantProgress, type PvpSession } from '../pvp/session.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { isPvpNoShowForfeit } from '../../shared/pvp-cancellation.js';
import { addOwned } from '../craft/_forge.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, heldUnits } from '../../shared/stacked-materials.js';
import {
    MESSENGER_GUARD_NAME, MESSENGER_GUARD_STAT_BONUS, MESSENGER_MINDER_NAME, MESSENGER_MINDER_STAT_BONUS, MESSENGER_VILLAGES,
    advanceMessenger, messengerAskInformant, messengerClueCost, messengerCourierSector, messengerDuelGoing, messengerDuelSettled, messengerEscort, messengerEscortsOf,
    messengerGuardFightSettled, messengerGuardFightStarted, messengerGuardSource, messengerLeaveEscort, messengerLive, messengerMatchLapsed, messengerMinderCheck, messengerMinderSettled,
    messengerNews, messengerNoShow, messengerOver, messengerOwed, messengerReward, messengerSecondClue, messengerSecondClueCheck, messengerView, messengerVote, messengerWaylay,
    newMessengerRun, parseMessengerFightSource,
    type MessengerNews, type MessengerPaid, type MessengerResult, type MessengerRun, type MessengerSide, type MessengerView,
} from '../../shared/sealed-messenger.js';
import { merchantRunFullPay } from './_merchant-run.js';

export const MESSENGER_KEY = 'messenger:current';
/** A finished one stays readable this long, so that players who took part and come back days later are still paid. */
const ROW_TTL_SEC = 14 * 24 * 60 * 60;
const PROOFS_MAX = 400;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;

type Save = { character?: Record<string, unknown> } | null | undefined;
const levelOf = (character: Record<string, unknown> | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

async function readRun(): Promise<MessengerRun | null> {
    const raw = await kv.get<MessengerRun>(MESSENGER_KEY);
    return raw && typeof raw === 'object' && raw.version === 1 && typeof raw.secret === 'string' && raw.secret.length >= 16 && Array.isArray(raw.couriers) && raw.couriers.length === 3 && raw.escorts && raw.clues && raw.wins ? raw : null;
}
const writeRun = (run: MessengerRun) => kv.set(MESSENGER_KEY, run, { ex: ROW_TTL_SEC });

export function messengerSideOf(run: MessengerRun, character: Record<string, unknown> | undefined): MessengerSide | null {
    const village = typeof character?.village === 'string' ? character.village : '';
    return village === run.defendVillage ? 'defend' : village === run.raidVillage ? 'raid' : null;
}

/** The sector the server's own presence record has this player standing in now, or null. */
function standingIn(slug: string, now: number): number | null {
    const presence = onlineStore.get(slug);
    if (!presence || now - presence.lastSeenAt >= PRESENT_MS || (presence.travelingUntil && presence.travelingUntil > now)) return null;
    return Number.isFinite(presence.sector) ? presence.sector : null;
}
const presentIn = (slug: string, sector: number, now: number): boolean => standingIn(slug, now) === sector;

/**
 * What only the server can see: escorts still beside their courier keep their
 * place without each having to ask; an escort matched with a raider is held
 * while they are really in a fight, and let go if no fight ever began. (One who
 * leaves a real duel unjoined is dropped by settleMessengerDuel.) `keepDuels`
 * leaves the holds alone, for the moment a finished duel is being scored.
 */
function tend(run: MessengerRun, now: number, keepDuels = false): MessengerRun {
    if (!messengerLive(run)) return run;
    let next = run;
    for (const [slug, seat] of Object.entries(run.escorts)) {
        const courier = run.couriers[seat.courier]!;
        // Carried into a new sector and not yet seen there: the first sight of them counts at once.
        const unconfirmed = courier.at > 0 && seat.seenAt <= courier.stop.enteredAt;
        if (courier.status !== 'walking' || (now - seat.seenAt < 15_000 && !unconfirmed) || now <= seat.seenAt || !presentIn(slug, messengerCourierSector(courier), now)) continue;
        if (next === run) next = { ...run, escorts: { ...run.escorts } };
        next.escorts[slug] = { ...seat, seenAt: now };
    }
    if (keepDuels || run.status !== 'running') return next;
    run.couriers.forEach((courier, index) => {
        for (const defender of Object.keys(courier.stop.duels)) {
            next = onlineStore.get(defender)?.inBattle ? messengerDuelGoing(next, index, defender, now) : messengerMatchLapsed(next, index, defender, now);
        }
    });
    return next;
}
const tended = (run: MessengerRun, now: number, keepDuels = false) => tend(advanceMessenger(tend(run, now, keepDuels), now).run, now, keepDuels);

/** Tell the villages what changed. Each herald is posted once, by its own receipt. Never throws. */
async function announce(run: MessengerRun, news: MessengerNews[]): Promise<void> {
    const posts: Array<Promise<boolean>> = [];
    for (const entry of news) {
        if (entry.to !== 'raid') posts.push(postVillageHerald(run.defendVillage, entry.title, entry.text, { receiptId: `messenger:${run.id}:${entry.key}:defend` }));
        if (entry.to !== 'defend') posts.push(postVillageHerald(run.raidVillage, entry.title, entry.text, { receiptId: `messenger:${run.id}:${entry.key}:raid` }));
    }
    await Promise.all(posts).catch((error) => console.warn('[sealed-messenger] herald failed', error instanceof Error ? error.message : String(error)));
}

/** The event as it stands now. Takes the lock only when time has moved it. */
async function currentRun(now: number): Promise<MessengerRun | null> {
    const seen = await readRun();
    if (!seen) return null;
    if (tended(seen, now) === seen) return seen;
    let news: MessengerNews[] = [];
    const run = await withKvLock(MESSENGER_KEY, async () => {
        const fresh = await readRun();
        if (!fresh) return null;
        const moved = tended(fresh, now);
        if (moved !== fresh) { await writeRun(moved); news = messengerNews(fresh, moved); }
        return moved;
    }, lockOptions);
    if (run && news.length) await announce(run, news);
    return run;
}

/** Change the event under its lock. `change` sees it brought up to now, and may do its own awaited work while the lock is held. */
async function changeRun(now: number, change: (run: MessengerRun) => MessengerResult | Promise<MessengerResult>, keepDuels = false): Promise<MessengerResult> {
    const told: { run: MessengerRun | null; news: MessengerNews[] } = { run: null, news: [] };
    const result = await withKvLock(MESSENGER_KEY, async (): Promise<MessengerResult> => {
        const fresh = await readRun();
        if (!fresh) return { ok: false, error: 'No message is on the road.' };
        const moved = tended(fresh, now, keepDuels);
        const done = await change(moved);
        const next = done.ok ? done.run : moved;
        if (next !== fresh) { await writeRun(next); told.news = messengerNews(fresh, next); told.run = next; }
        return done;
    }, lockOptions);
    if (told.run && told.news.length) await announce(told.run, told.news);
    return result;
}

// ─── the view and the pay ───────────────────────────────────────────────────

const receiptId = (runId: string, slug: string) => `msgr-${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 40)}`;
const clueReceiptId = (runId: string, slug: string) => `msgr-clue-${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 36)}`;

type Payout = { paid: MessengerPaid; character?: Record<string, unknown>; _saveVersion?: number };
const NOTHING: MessengerPaid = { ryo: 0, boneCharms: 0, items: [] };
const wallet = (character: Record<string, unknown>, field: 'ryo' | 'boneCharms') => Math.max(0, Math.floor(Number(character[field]) || 0));

/** A stored receipt's own record of what it handed over. */
function paidFromReceipt(value: Record<string, unknown>): MessengerPaid {
    const items = Array.isArray(value.items) ? value.items as MessengerPaid['items'] : [];
    return { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), boneCharms: Math.max(0, Math.floor(Number(value.boneCharms) || 0)), items };
}

/**
 * Pay one player for a finished event, once. Null when it could not be written
 * yet. Ryō and Bone Charms go to the wallet and the resources into the pack in
 * the one save write, behind one receipt per player per event. A second call
 * finds the receipt and hands back what it says.
 */
async function payMessenger(run: MessengerRun, slug: string, side: MessengerSide, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(run.id, slug);
        const fingerprint = `sealed-messenger:${run.id}:${slug}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') return { ok: true as const, character, write: false, value: { paid: paidFromReceipt(seen.receipt.value), balances: null as { ryo: number; boneCharms: number } | null } };
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The sealed messenger receipt could not be read.' };
            const reward = messengerReward(run, slug, side, merchantRunFullPay(levelOf(character)));
            if (!reward.ryo && !reward.boneCharms && !reward.items.length) return { ok: true as const, character, write: false, value: { paid: NOTHING, balances: null } };
            const balances = { ryo: wallet(character, 'ryo') + reward.ryo, boneCharms: wallet(character, 'boneCharms') + reward.boneCharms };
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            let stocked: Record<string, unknown> = { ...character, ...balances };
            const items = reward.items.filter((item) => {
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const medallion = side === 'defend' ? eventMedallion('world', run.id, slug) : [];
            stocked = withMedallion(stocked, medallion);
            const paid: MessengerPaid = { ryo: reward.ryo, boneCharms: reward.boneCharms, items: [...items, ...medallion] };
            return {
                ok: true as const, value: { paid, balances },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { runId: run.id, side, wins: reward.wins, caughtReal: reward.caughtReal, share: reward.share, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balances } = saved.value;
        if (balances) {
            if (paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.sealed-messenger', balanceAfter: balances.ryo }, { list: false });
            if (paid.boneCharms > 0) void recordEconomyTxn({ txnId: `${requestId}:boneCharms`, player: slug, currency: 'boneCharms', delta: paid.boneCharms, source: 'world.sealed-messenger', balanceAfter: balances.boneCharms }, { list: false });
        }
        await withKvLock(MESSENGER_KEY, async () => {
            const fresh = await readRun();
            if (!fresh || fresh.id !== run.id || fresh.paid[slug] !== undefined) return;
            await writeRun({ ...fresh, paid: { ...fresh.paid, [slug]: paid } });
        }, lockOptions);
        return { paid, ...(balances ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        // The receipt makes the next read's retry safe.
        console.warn('[sealed-messenger] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

/**
 * Pay everyone a finished event still owes. A player is normally paid by their
 * own next look at it; this is for the ones who have not looked by the time the
 * next event is about to take the row. Never throws.
 */
async function payEveryoneOwed(run: MessengerRun | null, now: number): Promise<void> {
    if (!run || !messengerOver(run)) return;
    const owed = [...new Set([...run.defenders, ...Object.keys(run.wins), ...(run.caughtRealBy ? [run.caughtRealBy] : [])])].filter((slug) => run.paid[slug] === undefined);
    for (const slug of owed) {
        try {
            const side = messengerSideOf(run, (await kv.get<Save>(`save:${slug}`))?.character);
            if (side) await payMessenger(run, slug, side, now);
        } catch (error) {
            console.warn('[sealed-messenger] late payout failed', error instanceof Error ? error.message : String(error));
        }
    }
}

function viewOf(run: MessengerRun, slug: string, side: MessengerSide | null, now: number, character?: Record<string, unknown>): MessengerView {
    const level = levelOf(character);
    return messengerView(run, { slug, side, sector: standingIn(slug, now), fullRyo: merchantRunFullPay(level), loginRyo: dailyLoginRyo(level) }, now);
}

/**
 * What this player sees of the event, or null when there is none. Pays a
 * finished event on the way; `payout` carries the saved character on the read that paid.
 */
export async function messengerFor(slug: string, save: Save, now = Date.now()): Promise<(MessengerView & { payout?: Payout }) | null> {
    const run = await currentRun(now);
    if (!run) return null;
    const side = messengerSideOf(run, save?.character);
    const view: MessengerView & { payout?: Payout } = viewOf(run, slug, side, now, save?.character);
    if (side && run.paid[slug] === undefined && messengerOwed(run, slug)) {
        const payout = await payMessenger(run, slug, side, now);
        if (payout) { view.paid = payout.paid; view.payout = payout; }
    }
    return view;
}

export type MessengerAction = 'vote' | 'escort' | 'leave' | 'waylay' | 'ask' | 'buy';
export const MESSENGER_ACTIONS: readonly MessengerAction[] = ['vote', 'escort', 'leave', 'waylay', 'ask', 'buy'];
const DEFEND_ACTIONS: readonly MessengerAction[] = ['vote', 'escort', 'leave'];

/** Who the server picked to answer a waylay: an escort (an ordinary world attack on them) or the courier's guard (a world fight). */
export type MessengerMatch = { kind: 'escort'; slug: string; name: string; village: string } | { kind: 'guard'; sourceId: string; name: string };
export type MessengerActResult =
    | { ok: true; view: MessengerView; match?: MessengerMatch; character?: Record<string, unknown>; _saveVersion?: number }
    | { ok: false; status: number; error: string };

/** Whether a save's character is someone an ordinary world attack can be started on (api/player/attack.ts refuses the rest). */
const fitToFight = (character: Record<string, unknown> | undefined, now: number): boolean =>
    !!character && levelOf(character) >= ATTACKABLE_MIN_LEVEL && !isIncapacitated(character, now) && Math.floor(Number(character.pvpShieldUntil) || 0) <= now;

/** Escort name by slug, from their saves; empty for one a world attack would refuse. Read before the lock. */
async function escortsFit(now: number): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const run = await readRun();
    if (!run) return names;
    await Promise.all(Object.keys(run.escorts).map(async (slug) => {
        const character = (await kv.get<Save>(`save:${slug}`))?.character;
        names.set(slug, fitToFight(character, now) ? String(character!.name ?? slug) : '');
    }));
    return names;
}

/**
 * Take the second mark's price from a raider's save, once per raider per event.
 * A retry after a charge that went through finds the receipt and charges nothing.
 */
async function chargeForClue(run: MessengerRun, slug: string, now: number): Promise<{ ok: true; character?: Record<string, unknown>; _saveVersion?: number } | { ok: false; error: string }> {
    const requestId = clueReceiptId(run.id, slug);
    const fingerprint = `sealed-messenger-clue:${run.id}:${slug}`;
    const saved = await mutatePlayerSave(slug, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, fingerprint);
        if (seen.status === 'replay') return { ok: true as const, character, write: false, value: { cost: 0, balance: null as number | null } };
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The informant\'s receipt could not be read.' };
        const cost = messengerClueCost(dailyLoginRyo(levelOf(character)));
        const held = wallet(character, 'ryo');
        if (held < cost) return { ok: false as const, status: 409, error: `The informant wants ${cost.toLocaleString('en-US')} Ryō. You do not have it.` };
        const balance = held - cost;
        return {
            ok: true as const, value: { cost, balance },
            character: appendSettlementReceipt({ ...character, ryo: balance }, seen.receipts, { requestId, fingerprint, value: { runId: run.id, cost }, settledAt: now }),
        };
    });
    if (!saved.ok) return { ok: false, error: saved.error };
    const { cost, balance } = saved.value;
    if (balance === null) return { ok: true };
    void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: -cost, source: 'world.sealed-messenger.clue', balanceAfter: balance }, { list: false });
    return { ok: true, character: saved.character, _saveVersion: saved._saveVersion };
}

/** One thing a player does in the event. `courier` is the courier's number, 0 to 2, for vote, escort and waylay. */
export async function messengerAct(slug: string, save: Save, action: MessengerAction, input: { courier?: unknown }, now = Date.now(), random: () => number = Math.random): Promise<MessengerActResult> {
    const character = save?.character;
    if (!character) return { ok: false, status: 404, error: 'No character.' };
    if (isIncapacitated(character, now)) return { ok: false, status: 409, error: 'You are in the hospital.' };
    const index = Math.floor(Number(input.courier));
    let side: MessengerSide | null = null;
    let match: MessengerMatch | undefined;
    let charged: { character?: Record<string, unknown>; _saveVersion?: number } = {};
    const fit = action === 'waylay' ? await escortsFit(now) : new Map<string, string>();
    const result = await changeRun(now, async (run): Promise<MessengerResult> => {
        const refuse = (error: string): MessengerResult => ({ ok: false, error });
        side = messengerSideOf(run, character);
        if (!side) return refuse(`This message is between ${run.defendVillage} and ${run.raidVillage}.`);
        if (DEFEND_ACTIONS.includes(action) !== (side === 'defend')) return refuse(side === 'defend' ? 'You are defending this message.' : 'That is the defenders\' work.');
        if (action === 'leave') return messengerLeaveEscort(run, slug);
        if (onlineStore.get(slug)?.inBattle) return refuse('Finish your fight first.');
        if (action === 'vote') {
            if (!presentIn(slug, run.gate, now)) return refuse(`The couriers are mustering at the gate in sector ${run.gate}. Go there to vote.`);
            return messengerVote(run, slug, index);
        }
        if (action === 'ask' || action === 'buy') {
            if (!presentIn(slug, run.informantSector, now)) return refuse(`The informant is in sector ${run.informantSector}. Go to him first.`);
            if (action === 'ask') return messengerAskInformant(run, slug);
            const blocked = messengerSecondClueCheck(run, slug);
            if (blocked) return refuse(blocked);
            // The row's lock is held while the price is taken, so the mark is sold once and to an event still running.
            const paid = await chargeForClue(run, slug, now);
            if (!paid.ok) return refuse(paid.error);
            charged = paid;
            return messengerSecondClue(run, slug);
        }
        const courier = run.couriers[index];
        if (!courier) return refuse('There is no such courier.');
        const sector = messengerCourierSector(courier);
        if (courier.status === 'walking' && !presentIn(slug, sector, now)) return refuse(`That courier is in sector ${sector}. Go to it first.`);
        if (action === 'escort') {
            if (levelOf(character) < ATTACKABLE_MIN_LEVEL) return refuse(`You must be level ${ATTACKABLE_MIN_LEVEL} to escort a courier.`);
            return messengerEscort(run, slug, index, now);
        }
        // A waylay. An escort who cannot be fought (in the hospital, or shielded) cannot hold a courier: they lose their place.
        let cleared = run;
        for (const escort of messengerEscortsOf(run, index, now)) {
            if (fit.get(escort) === '') { const left = messengerLeaveEscort(cleared, escort); if (left.ok) cleared = left.run; }
        }
        // Every escort free to answer has the same chance; the courier's own guard answers only when none is.
        const free = messengerEscortsOf(cleared, index, now).filter((escort) => fit.get(escort) && presentIn(escort, sector, now) && !courier.stop.duels[escort]
            && !onlineStore.get(escort)?.inBattle && !onlineStore.get(escort)?.pendingAttacker);
        const escort = free.length ? free[Math.min(free.length - 1, Math.floor(random() * free.length))]! : null;
        const waylaid = messengerWaylay(cleared, slug, index, escort, now);
        if (waylaid.ok && waylaid.run.couriers[index]!.status === 'walking') {
            match = escort ? { kind: 'escort', slug: escort, name: fit.get(escort)!, village: run.defendVillage }
                : { kind: 'guard', sourceId: messengerGuardSource(run.id, index, courier.at), name: MESSENGER_GUARD_NAME };
        }
        return waylaid;
    });
    if (!result.ok) return { ok: false, status: 409, error: result.error };
    return { ok: true, view: viewOf(result.run, slug, side, now, charged.character ?? character), ...(match ? { match } : {}), ...(charged.character ? charged : {}) };
}

// ─── the fights ─────────────────────────────────────────────────────────────

/**
 * The start of a fight with a courier's guard or the informant's minder, for
 * api/missions/_world-ai-fight.ts. Throws the reason when the fight is not this
 * player's to start. A guard fight ties that guard up from here.
 */
export async function messengerFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<{ name: string; statBonus: number; foe: 'guard' | 'minder' }> {
    const source = parseMessengerFightSource(sourceId);
    if (!source) throw new Error('This event is over.');
    const character = save.character as Record<string, unknown> | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!slug) throw new Error('world-save-missing');
    const result = await changeRun(now, (run): MessengerResult => {
        const refuse = (error: string): MessengerResult => ({ ok: false, error });
        if (run.id !== source.id || run.status !== 'running') return refuse('This event is over.');
        if (messengerSideOf(run, character) !== 'raid') return refuse('That fight is for the raiding village.');
        if (!presentIn(slug, sector, now)) return refuse('You are not there.');
        if (source.foe === 'minder') {
            if (sector !== run.informantSector) return refuse('The informant is not here.');
            const blocked = messengerMinderCheck(run, slug);
            return blocked ? refuse(blocked) : { ok: true, run };
        }
        const courier = run.couriers[source.courier];
        if (!courier || messengerCourierSector(courier) !== sector) return refuse('The courier has moved on.');
        return messengerGuardFightStarted(run, slug, source.courier, source.hop, now);
    });
    if (!result.ok) throw new Error(result.error);
    return source.foe === 'minder' ? { name: MESSENGER_MINDER_NAME, statBonus: MESSENGER_MINDER_STAT_BONUS, foe: 'minder' } : { name: MESSENGER_GUARD_NAME, statBonus: MESSENGER_GUARD_STAT_BONUS, foe: 'guard' };
}

const proofOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32);

/** Score a fight the server has settled, once per fight token. Never throws. */
export async function recordMessengerFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; now?: number }): Promise<{ counted: boolean; reason?: string }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseMessengerFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        if (!source || !slug) return { counted: false, reason: 'unknown' };
        const proof = proofOf(`fight:${input.proofId}`);
        let reason = '';
        const result = await changeRun(now, (run): MessengerResult => {
            if (run.id !== source.id) { reason = 'over'; return { ok: false, error: reason }; }
            if (run.proofs.includes(proof)) { reason = 'replay'; return { ok: false, error: reason }; }
            const settled = source.foe === 'minder' ? messengerMinderSettled(run, slug, input.won) : messengerGuardFightSettled(run, slug, source.courier, source.hop, input.won, now);
            if (settled === run) { reason = 'moved'; return { ok: false, error: reason }; }
            return { ok: true, run: { ...settled, proofs: [...settled.proofs, proof].slice(-PROOFS_MAX) } };
        });
        return result.ok ? { counted: true } : { counted: false, reason: reason || 'none' };
    } catch (error) {
        console.warn('[sealed-messenger] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false, reason: 'error' };
    }
}

/**
 * A finished world duel, fought beside a courier between a raider and one of
 * its escorts. Called from the PvP terminal settlement for either fighter's
 * retry, so nothing here trusts a browser. Counted once per battle id. The same
 * limits as the merchant run's duel: a real fight with a winner, and never two
 * accounts that share an address or a browser. An escort who left the duel
 * unjoined loses their place, and nobody is paid for it.
 */
export async function settleMessengerDuel(session: PvpSession, now = Date.now()): Promise<{ counted: boolean; reason?: string } | null> {
    const noShow = isPvpNoShowForfeit(session);
    if (session.firstPactRoad || session.rewardAuthority !== 'world' || !(noShow || pvpSessionMayGrantProgress(session))) return null;
    if (session.winner !== 'p1' && session.winner !== 'p2') return null;
    const seen = await readRun();
    if (!seen || seen.status !== 'running') return null;
    const winner = safeName(String((session.winner === 'p1' ? session.p1 : session.p2).name ?? ''));
    const loser = safeName(String((session.winner === 'p1' ? session.p2 : session.p1).name ?? ''));
    if (!winner || !loser || winner === loser) return null;
    const [winnerSave, loserSave] = await Promise.all([kv.get<Save>(`save:${winner}`), kv.get<Save>(`save:${loser}`)]);
    const winnerSide = messengerSideOf(seen, winnerSave?.character);
    const loserSide = messengerSideOf(seen, loserSave?.character);
    if (!winnerSide || !loserSide || winnerSide === loserSide) return null;
    // Only a duel beside the courier the defending fighter escorts has anything to do with the event.
    const seat = seen.escorts[winnerSide === 'defend' ? winner : loser];
    const courier = seat ? seen.couriers[seat.courier]! : null;
    if (!seat || !courier || courier.status !== 'walking' || pvpWorldBattleSector(session) !== messengerCourierSector(courier)) return null;
    const endedAt = Number(session.endedAt);
    const foughtAt = Number.isFinite(endedAt) && endedAt > 0 ? Math.min(endedAt, now) : now;
    if (foughtAt < courier.stop.enteredAt) return null;
    if (noShow) {
        await changeRun(now, (run) => run.id === seen.id && run.couriers[seat.courier]!.at === courier.at && loserSide === 'defend'
            ? { ok: true, run: messengerNoShow(run, loser, now) } : { ok: false, error: 'moved' }, true);
        return { counted: false, reason: 'no-show' };
    }
    if (pvpWinShortMult(classifyPvpTerminal(session, now)) <= 0) return { counted: false, reason: 'no-fight' };
    if (await hasRecentIpOrFpOverlapStrict(winner, loser, kv)) return { counted: false, reason: 'shared-device' };
    const proof = proofOf(`duel:${session.battleId}`);
    let reason = '';
    const result = await changeRun(now, (run): MessengerResult => {
        if (run.id !== seen.id || run.status !== 'running' || run.couriers[seat.courier]!.at !== courier.at) { reason = 'moved'; return { ok: false, error: reason }; }
        if (run.proofs.includes(proof)) { reason = 'replay'; return { ok: false, error: reason }; }
        const settled = messengerDuelSettled(run, winner, loser, winnerSide, now);
        if (settled === run) { reason = 'none'; return { ok: false, error: reason }; }
        return { ok: true, run: { ...settled, proofs: [...settled.proofs, proof].slice(-PROOFS_MAX) } };
        // The fight is over, so its fighters no longer read as in battle: the escort's hold must not be taken for a no-show.
    }, true);
    return result.ok ? { counted: true } : { counted: false, reason: reason || 'none' };
}

// ─── starting and stopping (admin) ──────────────────────────────────────────

const isVillage = (value: unknown): value is string => typeof value === 'string' && MESSENGER_VILLAGES.includes(value);

export async function readMessengerRun(now = Date.now()): Promise<MessengerRun | null> {
    return currentRun(now);
}

/** Muster three couriers and tell the two villages. Villages left out are drawn at random. */
export async function startMessengerRun(input: { defendVillage?: unknown; raidVillage?: unknown; hopMs?: unknown; musterMs?: unknown; npcGuards?: unknown }, now = Date.now()): Promise<{ ok: true; run: MessengerRun } | { ok: false; error: string }> {
    const pick = (not?: string) => {
        const pool = MESSENGER_VILLAGES.filter((village) => village !== not);
        return pool[Math.floor(Math.random() * pool.length)]!;
    };
    const defendVillage = isVillage(input.defendVillage) ? input.defendVillage : pick(isVillage(input.raidVillage) ? input.raidVillage : undefined);
    const raidVillage = isVillage(input.raidVillage) ? input.raidVillage : pick(defendVillage);
    if (defendVillage === raidVillage) return { ok: false, error: 'The defending and raiding villages must differ.' };
    // The new event takes the row, and with it the last event's record of who is owed. Pay them first.
    await payEveryoneOwed(await currentRun(now), now);
    const started = await withKvLock(MESSENGER_KEY, async () => {
        const current = await readRun();
        if (current && messengerLive(advanceMessenger(current, now).run)) return { ok: false as const, error: 'A message is already on the road.' };
        // The id is public. Everything hidden is drawn from a secret of its own that never leaves the row.
        const run = newMessengerRun({ id: randomUUID().replace(/-/g, '').slice(0, 16), secret: randomBytes(16).toString('hex'), defendVillage, raidVillage, now, hopMs: input.hopMs, musterMs: input.musterMs, npcGuards: input.npcGuards });
        if (!run) return { ok: false as const, error: 'No three roads join that village to a relay post.' };
        if ((await writeRun(run)) === null) throw new Error('Sealed messenger write rejected.');
        return { ok: true as const, run };
    }, lockOptions);
    if (started.ok) {
        const { run } = started;
        const minutes = Math.max(1, Math.round((run.musterEndsAt - now) / 60_000));
        const wait = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
        await Promise.all([
            postVillageHerald(defendVillage, 'Three couriers are mustering', `They stand at our gate in sector ${run.gate} and leave in ${wait} for the relay post in sector ${run.relay}. Go to the gate, vote for the courier who should carry the real message, and sign on as an escort.`, { receiptId: `messenger:${run.id}:muster:defend` }),
            postVillageHerald(raidVillage, 'Three couriers are mustering', `They stand at the gate of ${defendVillage} in sector ${run.gate} and leave in ${wait} for a relay post beside Central. Only one carries the real message. Stop it before it arrives.`, { receiptId: `messenger:${run.id}:muster:raid` }),
        ]).catch((error) => console.warn('[sealed-messenger] herald failed', error instanceof Error ? error.message : String(error)));
    }
    return started;
}

export async function stopMessengerRun(now = Date.now()): Promise<boolean> {
    return withKvLock(MESSENGER_KEY, async () => {
        const run = await readRun();
        if (!run || !messengerLive(run)) return false;
        await writeRun({ ...run, status: 'stopped', endedAt: now });
        return true;
    }, lockOptions);
}
