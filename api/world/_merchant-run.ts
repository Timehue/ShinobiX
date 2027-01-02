/*
 * The merchant run (shared/merchant-run.ts has the rules): the one live run,
 * who is really standing beside him, the fights, and the pay.
 *
 * One row holds the whole event. Nothing ticks: every read brings the row up to
 * the present under the row's lock, so he keeps walking however rarely he is
 * looked at. Nothing here trusts the browser for where a player is, which side
 * they are on, or how a fight ended:
 *   - a player's side is the village on their save;
 *   - "beside him" is the server's own presence record for that player;
 *   - a fight with his guards or the bandits is a sealed world fight, scored
 *     once per fight token by api/missions/report-ai-fight.ts;
 *   - a duel between the two villages is scored from the finished PvP session
 *     by the PvP terminal settlement, once per battle id.
 * Pay is worked out here from the row and written once per player per run,
 * behind a settlement receipt: Ryō, Bone Charms, resources and, for a defender
 * of level 30 or more, a basic schematic.
 *
 * Every other day the calendar starts two runs, one after the other
 * (startScheduledMerchantRun), the villages taking turns to guard and to raid.
 * An admin can start or stop one by hand (api/admin/merchant-run.ts).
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
import {
    MERCHANT_FOE_NAMES, MERCHANT_RYO_LOGIN_PURSES, MERCHANT_VILLAGES, advanceMerchantRun, merchantAboard, merchantAttack, merchantChooseRoad, merchantDefended, merchantDueRuns, merchantDuelGoing,
    merchantDuelSettled, merchantFightSettled, merchantFightSource, merchantFightStarted, merchantFreeNpcGuards,
    merchantHop, merchantLeaveGuard, merchantMatchLapsed, merchantNoShow, merchantOnWatch, merchantPayOff, merchantPushOn, merchantReward, merchantRoads, merchantRunView,
    merchantScoutAhead, merchantSector, merchantStandGuard, newMerchantRun, parseMerchantFightSource,
    type MerchantFoe, type MerchantPaid, type MerchantResult, type MerchantRun, type MerchantRunView, type MerchantSide,
} from '../../shared/merchant-run.js';
import { isSchematicSupplyId } from '../../shared/schematic-roll.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, grantItemIds, heldUnits } from '../../shared/stacked-materials.js';
import { addOwned } from '../craft/_forge.js';
import { scheduledJobsDisabled } from '../_launch-controls.js';

export const MERCHANT_RUN_KEY = 'merchant-run:current';
/** A finished one stays readable this long, so that players who took part and come back days later are still paid. */
const ROW_TTL_SEC = 14 * 24 * 60 * 60;
const PROOFS_MAX = 400;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;

/**
 * A defender's Ryō for bringing every bit of cargo home: one and a half
 * daily-login purses for their level (owner ruling 2026-12-25). Less cargo pays
 * that share of it, and an attacker's win pays a fixed part of it.
 */
export function merchantRunFullPay(level: number): number {
    return Math.round(dailyLoginRyo(level) * MERCHANT_RYO_LOGIN_PURSES);
}

type Save = { character?: Record<string, unknown> } | null | undefined;
const levelOf = (character: Record<string, unknown> | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

async function readRun(): Promise<MerchantRun | null> {
    const raw = await kv.get<MerchantRun>(MERCHANT_RUN_KEY);
    return raw && typeof raw === 'object' && raw.version === 1 && Array.isArray(raw.path) && raw.path.length > 0 && raw.stop?.duels && raw.wins ? raw : null;
}
const writeRun = (run: MerchantRun) => kv.set(MERCHANT_RUN_KEY, run, { ex: ROW_TTL_SEC });

export function merchantSideOf(run: MerchantRun, character: Record<string, unknown> | undefined): MerchantSide | null {
    const village = typeof character?.village === 'string' ? character.village : '';
    return village === run.guardVillage ? 'guard' : village === run.raidVillage ? 'raid' : null;
}

/** The server's own word on whether this player is standing in that sector now. */
function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

/**
 * What only the server can see of the cart: riders still beside it are kept
 * aboard without each having to ask; a rider matched with an attacker is held
 * while they are really in a fight, and let go if no fight ever began. (One who
 * leaves a real duel unjoined is dropped by settleMerchantDuel.) `keepDuels`
 * leaves the holds alone, for the moment a finished duel is being scored.
 */
function tendCart(run: MerchantRun, now: number, keepDuels = false): MerchantRun {
    if (run.status !== 'travelling') return run;
    const sector = merchantSector(run);
    let next = run;
    for (const [slug, guard] of Object.entries(run.guards)) {
        if (now - guard.seenAt < 15_000 || !presentIn(slug, sector, now)) continue;
        if (next === run) next = { ...run, guards: { ...run.guards } };
        next.guards[slug] = { ...guard, seenAt: now };
    }
    if (keepDuels) return next;
    for (const defender of Object.keys(run.stop.duels)) {
        next = onlineStore.get(defender)?.inBattle ? merchantDuelGoing(next, defender, now) : merchantMatchLapsed(next, defender, now);
    }
    return next;
}
const tended = (run: MerchantRun, now: number, keepDuels = false) => tendCart(advanceMerchantRun(tendCart(run, now, keepDuels), now).run, now, keepDuels);

/** The players riding the cart who are really beside it. */
const ridersHere = (run: MerchantRun, now: number) => merchantAboard(run, now).filter((slug) => presentIn(slug, merchantSector(run), now));

/** The run as it stands now. Takes the lock only when time has moved it. */
async function currentRun(now: number): Promise<MerchantRun | null> {
    const seen = await readRun();
    if (!seen) return null;
    if (tended(seen, now) === seen) return seen;
    return withKvLock(MERCHANT_RUN_KEY, async () => {
        const fresh = await readRun();
        if (!fresh) return null;
        const moved = tended(fresh, now);
        if (moved !== fresh) await writeRun(moved);
        return moved;
    }, lockOptions);
}

/** Change the run under its lock. `change` sees the run brought up to now. */
async function changeRun(now: number, change: (run: MerchantRun) => MerchantResult, keepDuels = false): Promise<MerchantResult> {
    return withKvLock(MERCHANT_RUN_KEY, async (): Promise<MerchantResult> => {
        const fresh = await readRun();
        if (!fresh) return { ok: false, error: 'No merchant is on the road.' };
        const moved = tended(fresh, now, keepDuels);
        const result = change(moved);
        const next = result.ok ? result.run : moved;
        if (next !== fresh) await writeRun(next);
        return result;
    }, lockOptions);
}

// ─── the view and the pay ───────────────────────────────────────────────────

const receiptId = (runId: string, slug: string) => `mrun-${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 40)}`;

type Payout = { paid: MerchantPaid; character?: Record<string, unknown>; _saveVersion?: number };
const NOTHING: MerchantPaid = { ryo: 0, boneCharms: 0, items: [] };
const wallet = (character: Record<string, unknown>, field: 'ryo' | 'boneCharms') => Math.max(0, Math.floor(Number(character[field]) || 0));

/** A stored receipt's own record of what it handed over. */
function paidFromReceipt(value: Record<string, unknown>): MerchantPaid {
    const items = Array.isArray(value.items) ? value.items as MerchantPaid['items'] : [];
    return { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), boneCharms: Math.max(0, Math.floor(Number(value.boneCharms) || 0)), items };
}

/**
 * Pay one player for a finished run, once. Null when it could not be written
 * yet. Ryō and Bone Charms go to the wallet and the resources into the pack in
 * the one save write, behind one receipt per player per run. A second call
 * finds the receipt and hands back what it says, whatever the player's level is
 * by then.
 */
async function payMerchantRun(run: MerchantRun, slug: string, side: MerchantSide, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(run.id, slug);
        const fingerprint = `merchant-run:${run.id}:${slug}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') return { ok: true as const, character, write: false, value: { paid: paidFromReceipt(seen.receipt.value), balances: null as { ryo: number; boneCharms: number } | null } };
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The merchant run receipt could not be read.' };
            const level = levelOf(character);
            const reward = merchantReward(run, slug, side, level, merchantRunFullPay(level));
            if (!reward.ryo && !reward.boneCharms && !reward.items.length) return { ok: true as const, character, write: false, value: { paid: NOTHING, balances: null } };
            const balances = { ryo: wallet(character, 'ryo') + reward.ryo, boneCharms: wallet(character, 'boneCharms') + reward.boneCharms };
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            // A schematic is never left out: like every schematic drop, it is credited even to a full pack.
            let stocked: Record<string, unknown> = { ...character, ...balances };
            const items = reward.items.filter((item) => {
                if (isSchematicSupplyId(item.itemId)) {
                    stocked = grantItemIds(stocked, [item.itemId]);
                    return true;
                }
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const medallion = side === 'guard' ? eventMedallion('world', run.id, slug) : [];
            stocked = withMedallion(stocked, medallion);
            const paid: MerchantPaid = { ryo: reward.ryo, boneCharms: reward.boneCharms, items: [...items, ...medallion] };
            return {
                ok: true as const, value: { paid, balances },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { runId: run.id, side, wins: reward.wins, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balances } = saved.value;
        if (balances) {
            if (paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.merchant-run', balanceAfter: balances.ryo }, { list: false });
            if (paid.boneCharms > 0) void recordEconomyTxn({ txnId: `${requestId}:boneCharms`, player: slug, currency: 'boneCharms', delta: paid.boneCharms, source: 'world.merchant-run', balanceAfter: balances.boneCharms }, { list: false });
        }
        await withKvLock(MERCHANT_RUN_KEY, async () => {
            const fresh = await readRun();
            if (!fresh || fresh.id !== run.id || fresh.paid[slug] !== undefined) return;
            await writeRun({ ...fresh, paid: { ...fresh.paid, [slug]: paid } });
        }, lockOptions);
        return { paid, ...(balances ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        // The receipt makes the next read's retry safe.
        console.warn('[merchant-run] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

/**
 * Pay everyone a finished run still owes. A player is normally paid by their
 * own next look at the run; this is for the ones who have not looked by the
 * time the next merchant is about to take the row. Never throws.
 */
async function payEveryoneOwed(run: MerchantRun | null, now: number): Promise<void> {
    if (!run || (run.status !== 'arrived' && run.status !== 'robbed')) return;
    const owed = [...new Set([...Object.keys(run.score), ...Object.keys(run.wins)])].filter((slug) => run.paid[slug] === undefined);
    for (const slug of owed) {
        try {
            const side = merchantSideOf(run, (await kv.get<Save>(`save:${slug}`))?.character);
            if (side) await payMerchantRun(run, slug, side, now);
        } catch (error) {
            console.warn('[merchant-run] late payout failed', error instanceof Error ? error.message : String(error));
        }
    }
}

function viewOf(run: MerchantRun, slug: string, side: MerchantSide | null, now: number, character?: Record<string, unknown>): MerchantRunView {
    const here = presentIn(slug, merchantSector(run), now);
    return merchantRunView(run, { slug, side, here, riders: ridersHere(run, now).length, fullRyo: merchantRunFullPay(levelOf(character)), level: levelOf(character) }, now);
}

/**
 * What this player sees of the run, or null when no merchant is out. Pays a
 * finished run on the way; `payout` carries the saved character on the read that paid.
 */
export async function merchantRunFor(slug: string, save: Save, now = Date.now()): Promise<(MerchantRunView & { payout?: Payout }) | null> {
    const run = await currentRun(now);
    if (!run) return null;
    const side = merchantSideOf(run, save?.character);
    const view: MerchantRunView & { payout?: Payout } = viewOf(run, slug, side, now, save?.character);
    const over = run.status === 'arrived' || run.status === 'robbed';
    if (over && side && run.paid[slug] === undefined && ((run.score[slug] ?? 0) > 0 || (run.wins[slug] ?? 0) > 0)) {
        const payout = await payMerchantRun(run, slug, side, now);
        if (payout) { view.paid = payout.paid; view.payout = payout; }
    }
    return view;
}

export type MerchantAction = 'stand' | 'leave' | 'road' | 'scout' | 'push' | 'payoff' | 'attack';
export const MERCHANT_ACTIONS: readonly MerchantAction[] = ['stand', 'leave', 'road', 'scout', 'push', 'payoff', 'attack'];
const GUARD_ACTIONS: readonly MerchantAction[] = ['stand', 'leave', 'road', 'scout', 'push', 'payoff'];

/** Who the server picked to answer an attack on the cart: a rider (an ordinary world attack on them) or a caravan guard (a world fight). */
export type MerchantMatch = { kind: 'rider'; slug: string; name: string; village: string } | { kind: 'guard'; sourceId: string; name: string };
export type MerchantActResult = { ok: true; view: MerchantRunView; match?: MerchantMatch } | { ok: false; status: number; error: string };

/**
 * The riders an attacker cannot be sent against, from their saves: the same
 * people an ordinary world attack refuses (api/player/attack.ts), so the pick
 * is someone the fight can really start with.
 */
async function ridersUnfit(now: number): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const run = await readRun();
    if (!run) return names;
    await Promise.all(Object.keys(run.guards).map(async (slug) => {
        const character = (await kv.get<Save>(`save:${slug}`))?.character;
        const shielded = Math.floor(Number(character?.pvpShieldUntil) || 0) > now;
        names.set(slug, !character || levelOf(character) < ATTACKABLE_MIN_LEVEL || isIncapacitated(character, now) || shielded ? '' : String(character.name ?? slug));
    }));
    return names;
}

/** One thing a player does beside the merchant. */
export async function merchantRunAct(slug: string, save: Save, action: MerchantAction, input: { sector?: unknown }, now = Date.now(), random: () => number = Math.random): Promise<MerchantActResult> {
    const character = save?.character;
    if (!character) return { ok: false, status: 404, error: 'No character.' };
    if (isIncapacitated(character, now)) return { ok: false, status: 409, error: 'You are in the hospital.' };
    let side: MerchantSide | null = null;
    let match: MerchantMatch | undefined;
    // Rider name by slug; empty for one a world attack would refuse. Read before the lock.
    const riders = action === 'attack' ? await ridersUnfit(now) : new Map<string, string>();
    const result = await changeRun(now, (run) => {
        side = merchantSideOf(run, character);
        if (!side) return { ok: false, error: `This run is between ${run.guardVillage} and ${run.raidVillage}.` };
        if (GUARD_ACTIONS.includes(action) !== (side === 'guard')) return { ok: false, error: side === 'guard' ? 'You are guarding this cargo.' : 'That is the guards\' work.' };
        const sector = merchantSector(run);
        if (action !== 'leave' && !presentIn(slug, sector, now)) return { ok: false, error: `The merchant is in sector ${sector}. Go to him first.` };
        if (action !== 'leave' && onlineStore.get(slug)?.inBattle) return { ok: false, error: 'Finish your fight first.' };
        switch (action) {
            case 'stand': return merchantStandGuard(run, slug, now);
            case 'leave': return merchantLeaveGuard(run, slug);
            case 'road': return merchantChooseRoad(run, slug, Math.floor(Number(input.sector)), now);
            case 'scout': {
                const raiders: Record<number, number> = {};
                for (const road of merchantRoads(run)) {
                    raiders[road.sector] = onlineStore.listSector(road.sector, now).filter((player) => player.character?.village === run.raidVillage).length;
                }
                return merchantScoutAhead(run, slug, now, raiders);
            }
            case 'push': return merchantPushOn(run, slug, now);
            case 'payoff': return merchantPayOff(run, slug, now);
            default: {
                // Every defender free to answer, each with the same chance: riders who are here and
                // able, and the caravan guards still standing and not already fighting.
                const free = ridersHere(run, now).filter((rider) => merchantOnWatch(run, rider, now) && riders.get(rider) && !run.stop.duels[rider]
                    && !(run.stop.engaged[rider] && run.stop.engaged[rider]!.until > now) && !onlineStore.get(rider)?.inBattle && !onlineStore.get(rider)?.pendingAttacker);
                const guards = merchantFreeNpcGuards(run, now);
                if (!free.length && !guards && merchantDefended(run, now)) return { ok: false, error: 'Every defender on the cart is already fighting. Wait for one to be free.' };
                const pick = Math.min(free.length + guards - 1, Math.floor(random() * (free.length + guards)));
                const rider = pick >= 0 && pick < free.length ? free[pick]! : null;
                const attacked = merchantAttack(run, slug, rider, now);
                if (attacked.ok && attacked.run.status === 'travelling') {
                    match = rider ? { kind: 'rider', slug: rider, name: riders.get(rider)!, village: run.guardVillage }
                        : { kind: 'guard', sourceId: merchantFightSource(run.id, merchantHop(run), 'guard'), name: MERCHANT_FOE_NAMES.guard };
                }
                return attacked;
            }
        }
    });
    if (!result.ok) return { ok: false, status: 409, error: result.error };
    return { ok: true, view: viewOf(result.run, slug, side, now, character), ...(match ? { match } : {}) };
}

// ─── the fights ─────────────────────────────────────────────────────────────

/**
 * The start of a fight with his caravan guards or the road bandits, for
 * api/missions/_world-ai-fight.ts. Throws the reason when the fight is not this
 * player's to start. From here the fighter ties that foe up.
 */
export async function merchantFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<{ name: string; statBonus: number; foe: MerchantFoe }> {
    const source = parseMerchantFightSource(sourceId);
    if (!source) throw new Error('This merchant run is over.');
    const character = save.character as Record<string, unknown> | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!slug) throw new Error('world-save-missing');
    const result = await changeRun(now, (run) => {
        if (run.id !== source.id || run.status !== 'travelling') return { ok: false, error: 'This merchant run is over.' };
        if (source.hop !== merchantHop(run) || merchantSector(run) !== sector) return { ok: false, error: 'The merchant has moved on.' };
        const side = merchantSideOf(run, character);
        if (!side) return { ok: false, error: `This run is between ${run.guardVillage} and ${run.raidVillage}.` };
        if (!presentIn(slug, sector, now)) return { ok: false, error: 'You are not beside the merchant.' };
        return merchantFightStarted(run, slug, side, source.foe, now);
    });
    if (!result.ok) throw new Error(result.error);
    return { name: MERCHANT_FOE_NAMES[source.foe], statBonus: source.foe === 'guard' ? 4 : 3, foe: source.foe };
}

const proofOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32);

/** Score a fight the server has settled, once per fight token. Never throws. */
export async function recordMerchantFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; now?: number }): Promise<{ counted: boolean; reason?: string }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseMerchantFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        if (!source || !slug) return { counted: false, reason: 'unknown' };
        const proof = proofOf(`fight:${input.proofId}`);
        let reason = '';
        const result = await changeRun(now, (run) => {
            if (run.id !== source.id) { reason = 'over'; return { ok: false, error: reason }; }
            if (run.proofs.includes(proof)) { reason = 'replay'; return { ok: false, error: reason }; }
            const settled = merchantFightSettled(run, slug, source.hop, source.foe, input.won, now);
            if (settled === run) { reason = 'moved'; return { ok: false, error: reason }; }
            return { ok: true, run: { ...settled, proofs: [...settled.proofs, proof].slice(-PROOFS_MAX) } };
        });
        return result.ok ? { counted: true } : { counted: false, reason: reason || 'none' };
    } catch (error) {
        console.warn('[merchant-run] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false, reason: 'error' };
    }
}

/**
 * A finished world duel, fought where the merchant is standing between a player
 * of each village. Called from the PvP terminal settlement for either fighter's
 * retry, so nothing here trusts a browser. Counted once per battle id. The same
 * limits as a coast contest duel (api/coast/_land-duel.ts): a real fight with a
 * winner, and never two accounts that share an address or a browser. A rider
 * who left the duel unjoined falls off the cart, and nobody is paid for it.
 */
export async function settleMerchantDuel(session: PvpSession, now = Date.now()): Promise<{ counted: boolean; reason?: string } | null> {
    const noShow = isPvpNoShowForfeit(session);
    if (session.firstPactRoad || session.rewardAuthority !== 'world' || !(noShow || pvpSessionMayGrantProgress(session))) return null;
    if (session.winner !== 'p1' && session.winner !== 'p2') return null;
    const seen = await readRun();
    if (!seen || seen.status !== 'travelling' || pvpWorldBattleSector(session) !== merchantSector(seen)) return null;
    const endedAt = Number(session.endedAt);
    const foughtAt = Number.isFinite(endedAt) && endedAt > 0 ? Math.min(endedAt, now) : now;
    if (foughtAt < seen.times[seen.times.length - 1]!) return null;
    const winner = safeName(String((session.winner === 'p1' ? session.p1 : session.p2).name ?? ''));
    const loser = safeName(String((session.winner === 'p1' ? session.p2 : session.p1).name ?? ''));
    if (!winner || !loser || winner === loser) return null;
    const [winnerSave, loserSave] = await Promise.all([kv.get<Save>(`save:${winner}`), kv.get<Save>(`save:${loser}`)]);
    const winnerSide = merchantSideOf(seen, winnerSave?.character);
    const loserSide = merchantSideOf(seen, loserSave?.character);
    if (!winnerSide || !loserSide || winnerSide === loserSide) return null;
    if (noShow) {
        await changeRun(now, (run) => run.id === seen.id && merchantHop(run) === merchantHop(seen) && loserSide === 'guard'
            ? { ok: true, run: merchantNoShow(run, loser, now) } : { ok: false, error: 'moved' }, true);
        return { counted: false, reason: 'no-show' };
    }
    if (pvpWinShortMult(classifyPvpTerminal(session, now)) <= 0) return { counted: false, reason: 'no-fight' };
    if (await hasRecentIpOrFpOverlapStrict(winner, loser, kv)) return { counted: false, reason: 'shared-device' };
    const proof = proofOf(`duel:${session.battleId}`);
    let reason = '';
    const result = await changeRun(now, (run) => {
        if (run.id !== seen.id || run.status !== 'travelling' || merchantHop(run) !== merchantHop(seen)) { reason = 'moved'; return { ok: false, error: reason }; }
        if (run.proofs.includes(proof)) { reason = 'replay'; return { ok: false, error: reason }; }
        const settled = merchantDuelSettled(run, winner, loser, winnerSide, now);
        return { ok: true, run: { ...settled, proofs: [...settled.proofs, proof].slice(-PROOFS_MAX) } };
        // The fight is over, so its fighters no longer read as in battle: the rider's hold must not be taken for a no-show.
    }, true);
    return result.ok ? { counted: true } : { counted: false, reason: reason || 'none' };
}

// ─── starting and stopping (admin) ──────────────────────────────────────────

const isVillage = (value: unknown): value is string => typeof value === 'string' && MERCHANT_VILLAGES.includes(value);

export async function readMerchantRun(now = Date.now()): Promise<MerchantRun | null> {
    return currentRun(now);
}

/**
 * Put a merchant on the road and tell the two villages. Villages left out are
 * drawn at random. `slot` is the calendar run this one is (the calendar's own
 * starts only); a run started by hand keeps the row's memory of the calendar.
 */
export async function startMerchantRun(input: { guardVillage?: unknown; raidVillage?: unknown; hopMs?: unknown; caravanGuards?: unknown; slot?: number }, now = Date.now()): Promise<{ ok: true; run: MerchantRun } | { ok: false; error: string }> {
    const pick = (not?: string) => {
        const pool = MERCHANT_VILLAGES.filter((village) => village !== not);
        return pool[Math.floor(Math.random() * pool.length)]!;
    };
    const guardVillage = isVillage(input.guardVillage) ? input.guardVillage : pick(isVillage(input.raidVillage) ? input.raidVillage : undefined);
    const raidVillage = isVillage(input.raidVillage) ? input.raidVillage : pick(guardVillage);
    if (guardVillage === raidVillage) return { ok: false, error: 'The guarding and raiding villages must differ.' };
    // The new run takes the row, and with it the last run's record of who is owed. Pay them first.
    await payEveryoneOwed(await currentRun(now), now);
    const started = await withKvLock(MERCHANT_RUN_KEY, async () => {
        const current = await readRun();
        if (current && advanceMerchantRun(current, now).run.status === 'travelling') return { ok: false as const, error: 'A merchant is already on the road.' };
        const before = current?.slot ?? null;
        if (input.slot !== undefined && before !== null && before >= input.slot) return { ok: false as const, error: 'That calendar run has already started.' };
        const id = input.slot === undefined ? randomUUID().replace(/-/g, '').slice(0, 16) : createHash('sha256').update(`merchant-calendar:${input.slot}`).digest('hex').slice(0, 16);
        const run = newMerchantRun({ id, key: randomBytes(16).toString('hex'), guardVillage, raidVillage, now, hopMs: input.hopMs, caravanGuards: input.caravanGuards, slot: input.slot ?? before });
        if (!run) return { ok: false as const, error: 'No road joins those villages.' };
        if ((await writeRun(run)) === null) throw new Error('Merchant run write rejected.');
        return { ok: true as const, run };
    }, lockOptions);
    if (started.ok) {
        const from = merchantSector(started.run);
        await Promise.all([
            postVillageHerald(guardVillage, 'A merchant is on the road', `He has set out from sector ${from}, beside Central, and is bound for our gate. Board his cart and bring his cargo home.`, { receiptId: `merchant-run:${started.run.id}:guard` }),
            postVillageHerald(raidVillage, 'A merchant is on the road', `He has set out from sector ${from}, beside Central, and is bound for the gate of ${guardVillage}. Attack his cart before he gets there.`, { receiptId: `merchant-run:${started.run.id}:raid` }),
        ]).catch((error) => console.warn('[merchant-run] herald failed', error instanceof Error ? error.message : String(error)));
    }
    return started;
}

/** The newest calendar run this server has already dealt with, so most reads skip the check below. */
let calendarSeen = -Infinity;

/**
 * The calendar (shared/merchant-run.ts): every other day two merchants walk,
 * one after the other, the villages taking turns. Nothing ticks, so the player
 * endpoint calls this on a read and the first player seen after a run's hour
 * sets him off. Only one merchant is ever out: a run whose hour has come waits
 * for the one on the road to finish. The row remembers the newest calendar run
 * it has held, so no run starts twice, on this server or another. Off wherever
 * scheduled jobs are off. Never throws.
 */
export async function startScheduledMerchantRun(now = Date.now(), env: NodeJS.ProcessEnv = process.env): Promise<MerchantRun | null> {
    try {
        const waiting = merchantDueRuns(now).filter((run) => run.slot > calendarSeen);
        if (!waiting.length || scheduledJobsDisabled(env)) return null;
        const current = await readRun();
        const held = current?.slot ?? -Infinity;
        const due = waiting.find((run) => run.slot > held);
        if (!due) { calendarSeen = waiting[waiting.length - 1]!.slot; return null; }
        // A merchant is still out (the day's first, or one started by hand): this one waits, while its window lasts.
        if (current && advanceMerchantRun(current, now).run.status === 'travelling') return null;
        const started = await startMerchantRun({ guardVillage: due.guardVillage, raidVillage: due.raidVillage, slot: due.slot }, now);
        if (!started.ok) return null;
        calendarSeen = due.slot;
        return started.run;
    } catch (error) {
        console.warn('[merchant-run] calendar start failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

/** For tests: forget what this process has seen of the calendar. */
export function resetMerchantCalendarForTests(): void { calendarSeen = -Infinity; }

export async function stopMerchantRun(now = Date.now()): Promise<boolean> {
    return withKvLock(MERCHANT_RUN_KEY, async () => {
        const run = await readRun();
        if (!run || run.status !== 'travelling') return false;
        await writeRun({ ...run, status: 'stopped', endedAt: now });
        return true;
    }, lockOptions);
}
