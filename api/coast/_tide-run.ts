/*
 * The Tide Run's server side (shared/coast-tide-run.ts has the rules;
 * docs/coast-of-exiles-plan.md, 10.2).
 *
 *   coast:tide-run:<week>     the week's row: both sides' bars, chests and raids
 *   coast:tide-run:points     all-time faction points and the weeks already scored
 *
 * Bars fill from the coast activities the faction jobs already count
 * (noteCoastJobActivity in api/coast/_faction-jobs.ts calls this), once per event
 * id. Chest fights are world fights of kind 'tide-run' (api/missions/_world-ai-fight.ts
 * starts them through tideRunFightStart, api/missions/report-ai-fight.ts scores a
 * win through recordTideRunWin); a win moves the chest and pays nothing.
 *
 * Every write to a row holds that row's lock. A week is scored once, lazily, the
 * first time anyone reads the Tide Run after its deadline.
 *
 * Contraband freight (Black Veil, plan 7): each side has one freight slot a
 * week. A Veil member (pledge, banner, Dojo) loads it while the side's chest is
 * at camp or carried, paying Tide Coins. Direct freight is inspected when the
 * chest is delivered (the server's 1-in-3 seizure roll). Detour freight skips
 * the inspection, but its loader must win the back-road fight. A raided chest
 * loses the freight. Delivered freight pays the loader once, with a receipt.
 */
import { createHash, randomInt } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { openedCoastRegion, parseQuestLines } from '../quests/_record.js';
import { recordEconomyTxn } from '../_economy.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { COAST_FREIGHT_COST, COAST_FREIGHT_PAYOUT, COAST_FREIGHT_SEIZE_ONE_IN } from '../../shared/coast-expeditions.js';
import { coastFactionActionCheck } from './_banner.js';
import { COAST_FACTIONS, COAST_FACTION_NAMES, cleanCoastPledge, type CoastFaction } from '../../shared/coast-factions.js';
import { coastSectorName } from '../../shared/coast-world.js';
import {
    TIDE_RUN_CAMP_SECTOR, TIDE_RUN_ESCORT_NEED, TIDE_RUN_MIN_REGION, TIDE_RUN_REFIT_NEED, TIDE_RUN_SLIP_SECTOR, TIDE_SIDES,
    coastHideoutSector, emptyTideSide, otherTideSide, parseTideRunFightSource, tideRunFightSource, tideRunResult, tideRunSideOf,
    tideRunSides, tideRunWeek, tideRunWeekEnds, tideRunWeekPoints, tideSideScore,
    type TideFreight, type TideRunFight, type TideRunStep, type TideRunView, type TideSide, type TideSideRow,
} from '../../shared/coast-tide-run.js';

type Row = { week: number; sides: Record<TideSide, TideSideRow>; seen: string[]; proofs: string[] };
type Points = { totals: Partial<Record<CoastFaction, number>>; settled: number[]; history: NonNullable<TideRunView['lastWeek']>[] };

export const tideRunKey = (week: number) => `coast:tide-run:${week}`;
export const TIDE_RUN_POINTS_KEY = 'coast:tide-run:points';
/** A week's row is kept five weeks, long past its own scoring. */
const ROW_TTL_SEC = 35 * 24 * 60 * 60;
const SEEN_MAX = 1500;
const PROOFS_MAX = 400;
/** How far back an unread week can still be scored. */
const SETTLE_LOOKBACK = 6;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
const isFaction = (value: unknown): value is CoastFaction => typeof value === 'string' && (COAST_FACTIONS as readonly string[]).includes(value);

function cleanSide(raw: unknown): TideSideRow {
    const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const chest = value.chest && typeof value.chest === 'object' ? value.chest as Record<string, unknown> : {};
    const state = chest.state === 'carried' || chest.state === 'stolen' || chest.state === 'delivered' ? chest.state : 'camp';
    const f = value.freight && typeof value.freight === 'object' ? value.freight as Record<string, unknown> : null;
    const freight: TideFreight | null = f && typeof f.by === 'string' && (f.way === 'direct' || f.way === 'detour') && (f.state === 'loading' || f.state === 'loaded')
        ? {
            by: f.by, way: f.way, state: f.state,
            ...(f.escorted === true ? { escorted: true } : {}),
            ...(f.result === 'delivered' || f.result === 'seized' || f.result === 'lost' ? { result: f.result } : {}),
            ...(f.paid === true ? { paid: true } : {}),
        }
        : null;
    return {
        ...(freight ? { freight } : {}),
        escort: whole(value.escort), refit: whole(value.refit), raided: value.raided === true, activity: whole(value.activity),
        chest: {
            state,
            ...(state === 'stolen' && isFaction(chest.heldBy) ? { heldBy: chest.heldBy } : {}),
            ...(typeof chest.by === 'string' ? { by: chest.by } : {}),
            ...(whole(chest.at) ? { at: whole(chest.at) } : {}),
        },
    };
}

async function readRow(week: number): Promise<Row | null> {
    const raw = await kv.get<Record<string, unknown>>(tideRunKey(week));
    if (!raw || typeof raw !== 'object') return null;
    const sides = raw.sides && typeof raw.sides === 'object' ? raw.sides as Record<string, unknown> : {};
    const ids = (value: unknown) => Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
    return { week, sides: { flood: cleanSide(sides.flood), ebb: cleanSide(sides.ebb) }, seen: ids(raw.seen), proofs: ids(raw.proofs) };
}

/** A past or present week's two sides, or null when nobody ran that week. */
export async function readTideRunWeekSides(week: number): Promise<Record<TideSide, TideSideRow> | null> {
    return (await readRow(week))?.sides ?? null;
}

const freshRow = (week: number): Row => ({ week, sides: { flood: emptyTideSide(), ebb: emptyTideSide() }, seen: [], proofs: [] });
const writeRow = (row: Row) => kv.set(tideRunKey(row.week), row, { ex: ROW_TTL_SEC });

/** Who the player is in this week's Tide Run, or why they cannot take part. */
function participant(save: Record<string, unknown> | null | undefined, week: number): { faction: CoastFaction; side: TideSide } | { blocked: 'no-pledge' | 'region' } {
    const character = save?.character as Record<string, unknown> | undefined;
    const pledge = cleanCoastPledge(character?.coastPledge)?.faction;
    if (!pledge) return { blocked: 'no-pledge' };
    if (openedCoastRegion(parseQuestLines(save?.questLines)) < TIDE_RUN_MIN_REGION) return { blocked: 'region' };
    return { faction: pledge, side: tideRunSideOf(pledge, week) };
}

// ─── the bars ───────────────────────────────────────────────────────────────

const BAR_OF: Readonly<Record<string, 'escort' | 'refit'>> = { patrol: 'escort', garrison: 'escort', gather: 'refit' };

/** Count one coast activity toward the player's side. Once per event id. Never throws. */
export async function noteTideRunActivity(slug: string, kind: string, eventId: string, now = Date.now()): Promise<void> {
    try {
        const bar = BAR_OF[kind];
        if (!bar || !slug || !eventId) return;
        const week = tideRunWeek(now);
        const who = participant(await kv.get<Record<string, unknown>>(`save:${safeName(slug)}`), week);
        if ('blocked' in who) return;
        await withKvLock(tideRunKey(week), async () => {
            const row = (await readRow(week)) ?? freshRow(week);
            if (row.seen.includes(eventId)) return;
            const side = row.sides[who.side];
            const need = bar === 'escort' ? TIDE_RUN_ESCORT_NEED : TIDE_RUN_REFIT_NEED;
            side[bar] = Math.min(need, side[bar] + 1);
            side.activity += 1;
            row.seen = [...row.seen, eventId].slice(-SEEN_MAX);
            await writeRow(row);
        }, lockOptions);
    } catch (error) {
        console.warn('[coast/tide-run] activity not counted', error instanceof Error ? error.message : String(error));
    }
}

// ─── the chest fights ───────────────────────────────────────────────────────

type Allowed = { ok: true; sector: number; name: string; statBonus: number } | { ok: false; error: string };

/** Whether a member of `side` (`player`, when known) may fight this chest step now. */
function chestFight(row: Row, owner: TideSide, step: TideRunStep, side: TideSide, player?: string): Allowed {
    const chest = row.sides[owner].chest;
    const own = side === owner;
    if (step === 'freight') {
        const freight = row.sides[owner].freight;
        if (!own) return { ok: false, error: 'That freight is the other side\'s.' };
        if (!freight || freight.state !== 'loaded' || freight.way !== 'detour' || freight.escorted || freight.result) return { ok: false, error: 'No freight waits on the back road.' };
        if (player !== undefined && freight.by !== player) return { ok: false, error: 'Only the freight\'s loader runs the back road.' };
        return { ok: true, sector: TIDE_RUN_SLIP_SECTOR, name: 'Watch Outrider', statBonus: 4 };
    }
    if (step === 'camp') {
        if (chest.state !== 'camp') return { ok: false, error: 'The chest is no longer at the Wreck Camp.' };
        if (!own && row.sides[side].raided) return { ok: false, error: 'Your side has already raided a chest this week.' };
        return { ok: true, sector: TIDE_RUN_CAMP_SECTOR, name: 'Wreck Camp Guard', statBonus: 4 };
    }
    if (!own) return { ok: false, error: 'That chest is the other side\'s to move.' };
    if (step === 'slip') {
        if (chest.state !== 'carried') return { ok: false, error: 'Nobody on your side is carrying the chest.' };
        return { ok: true, sector: TIDE_RUN_SLIP_SECTOR, name: 'Watch at the Crossing', statBonus: 4 };
    }
    if (chest.state !== 'stolen' || !chest.heldBy) return { ok: false, error: 'Your chest is not in a raider\'s hideout.' };
    return { ok: true, sector: coastHideoutSector(chest.heldBy), name: `${COAST_FACTION_NAMES[chest.heldBy]} Chest Keeper`, statBonus: 5 };
}

/** Start check for a 'tide-run' world fight. Throws with the reason a fight cannot start. */
export async function tideRunFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<{ name: string; statBonus: number }> {
    const source = parseTideRunFightSource(sourceId);
    const week = tideRunWeek(now);
    if (!source || source.week !== week) throw new Error('This Tide Run is over.');
    const who = participant(save, week);
    if ('blocked' in who) throw new Error(who.blocked === 'no-pledge' ? 'Only pledged players run the tide.' : 'The Tide Run is in Brackwater Fields, which you have not opened.');
    const row = (await readRow(week)) ?? freshRow(week);
    const player = safeName(String((save.character as Record<string, unknown> | undefined)?.name ?? ''));
    const allowed = chestFight(row, source.owner, source.step, who.side, player);
    if (!allowed.ok) throw new Error(allowed.error);
    if (allowed.sector !== sector) throw new Error('That fight is somewhere else.');
    return { name: allowed.name, statBonus: allowed.statBonus };
}

export type TideRunScore = { counted: boolean; reason?: string; state?: string };

/** Score a chest fight the server has settled, once per fight token. */
export async function recordTideRunWin(input: { playerName: string; sourceId: string; proofId: string; now?: number }): Promise<TideRunScore> {
    try {
        const now = input.now ?? Date.now();
        const source = parseTideRunFightSource(input.sourceId);
        if (!source || source.week !== tideRunWeek(now)) return { counted: false, reason: 'over' };
        const player = safeName(input.playerName);
        const who = participant(await kv.get<Record<string, unknown>>(`save:${player}`), source.week);
        if ('blocked' in who) return { counted: false, reason: who.blocked };
        const proof = createHash('sha256').update(input.proofId).digest('hex').slice(0, 32);
        const scored = await withKvLock(tideRunKey(source.week), async (): Promise<TideRunScore & { pay?: string }> => {
            const row = (await readRow(source.week)) ?? freshRow(source.week);
            if (row.proofs.includes(proof)) return { counted: false, reason: 'replay' };
            const allowed = chestFight(row, source.owner, source.step, who.side, player);
            if (!allowed.ok) return { counted: false, reason: 'moved' };
            const owner = row.sides[source.owner];
            if (source.step === 'freight') owner.freight = { ...owner.freight!, escorted: true };
            else if (source.step === 'camp' && who.side !== source.owner) {
                owner.chest = { state: 'stolen', heldBy: who.faction, by: player, at: now };
                row.sides[who.side].raided = true;
            } else if (source.step === 'camp') owner.chest = { state: 'carried', by: player, at: now };
            else if (source.step === 'slip') owner.chest = { state: 'delivered', by: player, at: now };
            else owner.chest = { state: 'camp', by: player, at: now };
            owner.freight = settleFreight(owner);
            row.sides[who.side].activity += 1;
            row.proofs = [...row.proofs, proof].slice(-PROOFS_MAX);
            await writeRow(row);
            const pay = owner.freight?.result === 'delivered' && !owner.freight.paid ? owner.freight.by : undefined;
            return { counted: true, state: owner.chest.state, ...(pay ? { pay } : {}) };
        }, lockOptions);
        if (scored.pay) await payTideFreight(source.week, source.owner, scored.pay, now);
        const { pay: _pay, ...score } = scored;
        return score;
    } catch (error) {
        console.warn('[coast/tide-run] chest fight not scored', error instanceof Error ? error.message : String(error));
        return { counted: false, reason: 'error' };
    }
}

// ─── contraband freight ─────────────────────────────────────────────────────

/** Decide loaded freight once its chest's fate is known. The seizure roll is the server's. */
function settleFreight(side: TideSideRow): TideFreight | undefined {
    const freight = side.freight;
    if (!freight || freight.state !== 'loaded' || freight.result) return freight;
    if (side.chest.state === 'stolen') return { ...freight, result: 'lost' };
    if (side.chest.state !== 'delivered') return freight;
    if (freight.way === 'direct') return { ...freight, result: randomInt(COAST_FREIGHT_SEIZE_ONE_IN) === 0 ? 'seized' : 'delivered' };
    return freight.escorted ? { ...freight, result: 'delivered' } : freight;
}

const freightReceipt = (week: number, side: TideSide, kind: 'load' | 'pay') =>
    `coast-tide-freight-${createHash('sha256').update(`${week}:${side}:${kind}`).digest('hex').slice(0, 40)}`;

type Refusal = { ok: false; status: number; code: string; error: string };
const refuse = (status: number, code: string, error: string): Refusal => ({ ok: false, status, code, error });

/** A Black Veil member loads their side's freight slot. One slot a side a week. */
export async function loadTideFreight(slug: string, wayRaw: unknown, now = Date.now()): Promise<{ ok: true; tideCoins: number | null } | Refusal> {
    const way = wayRaw === 'direct' || wayRaw === 'detour' ? wayRaw : null;
    if (!way) return refuse(400, 'bad-way', 'Choose the direct crossing or the back road.');
    const week = tideRunWeek(now);
    const who = participant(await kv.get<Record<string, unknown>>(`save:${slug}`), week);
    if ('blocked' in who) return refuse(403, who.blocked, who.blocked === 'no-pledge' ? 'Only pledged players run the tide.' : 'You have not opened Brackwater Fields.');
    const check = await coastFactionActionCheck(slug, 'veil');
    if (!check.ok) return check;
    const held = await withKvLock(tideRunKey(week), async (): Promise<Refusal | { ok: true; replay: boolean }> => {
        const row = (await readRow(week)) ?? freshRow(week);
        const side = row.sides[who.side];
        if (side.freight?.state === 'loaded') return side.freight.by === slug ? { ok: true, replay: true } : refuse(409, 'freight-taken', 'Your side\'s freight slot is already loaded this week.');
        if (side.freight) return side.freight.by === slug ? { ok: true, replay: false } : refuse(409, 'freight-taken', 'Your side\'s freight slot is already loaded this week.');
        if (side.chest.state !== 'camp' && side.chest.state !== 'carried') return refuse(409, 'wrong-stage', 'Freight rides with the chest, before it reaches the Refit Slip.');
        side.freight = { by: slug, way, state: 'loading' };
        await writeRow(row);
        return { ok: true, replay: false };
    }, lockOptions);
    if (!held.ok) return held;
    if (held.replay) return { ok: true, tideCoins: null };

    const requestId = freightReceipt(week, who.side, 'load');
    const fingerprint = `coast-tide-freight-load:${week}:${who.side}:${slug}:${COAST_FREIGHT_COST}`;
    const paid = await mutatePlayerSave(slug, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, fingerprint);
        if (seen.status === 'replay') return { ok: true as const, character, write: false, value: null as number | null };
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The freight receipt could not be read.' };
        const coins = Math.max(0, Math.floor(Number(character.tideCoins) || 0));
        if (coins < COAST_FREIGHT_COST) return { ok: false as const, status: 409, error: `Freight costs ${COAST_FREIGHT_COST} Tide Coins.` };
        const balance = coins - COAST_FREIGHT_COST;
        return { ok: true as const, value: balance as number | null, character: appendSettlementReceipt({ ...character, tideCoins: balance }, seen.receipts,
            { requestId, fingerprint, value: { week, side: who.side, cost: COAST_FREIGHT_COST }, settledAt: now }) };
    });
    await withKvLock(tideRunKey(week), async () => {
        const row = await readRow(week);
        const freight = row?.sides[who.side].freight;
        if (!row || !freight || freight.by !== slug || freight.state !== 'loading') return;
        // If the chest moved on while the charge went through, its fate decides the freight now.
        if (paid.ok) row.sides[who.side].freight = settleFreight({ ...row.sides[who.side], freight: { ...freight, state: 'loaded' } });
        else delete row.sides[who.side].freight;
        await writeRow(row);
    }, lockOptions);
    if (!paid.ok) return refuse(409, paid.status === 409 ? 'tide-coins' : 'save-failed', paid.error);
    if (paid.value !== null) {
        void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'tideCoins', delta: -COAST_FREIGHT_COST, source: 'coast.tide-freight.stake', balanceAfter: paid.value }, { list: false });
    }
    return { ok: true, tideCoins: paid.value };
}

/** Pay delivered freight to its loader. Safe to repeat: a receipt on the save and `paid` on the row. */
async function payTideFreight(week: number, side: TideSide, by: string, now: number): Promise<void> {
    try {
        const requestId = freightReceipt(week, side, 'pay');
        const fingerprint = `coast-tide-freight-pay:${week}:${side}:${by}:${COAST_FREIGHT_PAYOUT}`;
        const saved = await mutatePlayerSave(by, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') return { ok: true as const, character, write: false, value: null as number | null };
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The freight payout receipt could not be read.' };
            const balance = Math.max(0, Math.floor(Number(character.tideCoins) || 0)) + COAST_FREIGHT_PAYOUT;
            return { ok: true as const, value: balance as number | null, character: appendSettlementReceipt({ ...character, tideCoins: balance }, seen.receipts,
                { requestId, fingerprint, value: { week, side, tideCoins: COAST_FREIGHT_PAYOUT }, settledAt: now }) };
        });
        if (!saved.ok) throw new Error(saved.error);
        if (saved.value !== null) {
            void recordEconomyTxn({ txnId: requestId, player: by, currency: 'tideCoins', delta: COAST_FREIGHT_PAYOUT, source: 'coast.tide-freight', balanceAfter: saved.value }, { list: false });
        }
        await withKvLock(tideRunKey(week), async () => {
            const row = await readRow(week);
            const freight = row?.sides[side].freight;
            if (!row || !freight || freight.paid) return;
            row.sides[side].freight = { ...freight, paid: true };
            await writeRow(row);
        }, lockOptions);
    } catch (error) {
        // The receipt makes a later retry safe; the view retries any delivered, unpaid freight.
        console.warn('[coast/tide-run] freight payout failed', error instanceof Error ? error.message : String(error));
    }
}

// ─── scoring the weeks ──────────────────────────────────────────────────────

function cleanPoints(raw: unknown): Points {
    const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const totals: Partial<Record<CoastFaction, number>> = {};
    const rawTotals = value.totals && typeof value.totals === 'object' ? value.totals as Record<string, unknown> : {};
    for (const faction of COAST_FACTIONS) if (whole(rawTotals[faction])) totals[faction] = whole(rawTotals[faction]);
    return {
        totals,
        settled: Array.isArray(value.settled) ? value.settled.map(whole) : [],
        history: Array.isArray(value.history) ? value.history as Points['history'] : [],
    };
}

/** Score every finished week not yet scored (up to SETTLE_LOOKBACK back). Safe to call often. */
export async function settleTideRunWeeks(now = Date.now()): Promise<Points> {
    const current = tideRunWeek(now);
    const points = cleanPoints(await kv.get(TIDE_RUN_POINTS_KEY));
    const due = Array.from({ length: SETTLE_LOOKBACK }, (_, index) => current - 1 - index).filter((week) => !points.settled.includes(week));
    if (!due.length) return points;
    return withKvLock(TIDE_RUN_POINTS_KEY, async () => {
        const fresh = cleanPoints(await kv.get(TIDE_RUN_POINTS_KEY));
        for (const week of due.sort((a, b) => a - b)) {
            if (fresh.settled.includes(week)) continue;
            const row = await readRow(week);
            const sides = row?.sides ?? { flood: emptyTideSide(), ebb: emptyTideSide() };
            const earned = tideRunWeekPoints(week, sides);
            for (const [faction, value] of Object.entries(earned) as Array<[CoastFaction, number]>) fresh.totals[faction] = (fresh.totals[faction] ?? 0) + value;
            fresh.settled = [...fresh.settled, week].slice(-30);
            if (row) fresh.history = [...fresh.history, { week, ...tideRunResult(sides), points: earned }].slice(-12);
        }
        await kv.set(TIDE_RUN_POINTS_KEY, fresh);
        return fresh;
    }, lockOptions);
}

// ─── the view ───────────────────────────────────────────────────────────────

const STEP_DETAIL: Readonly<Record<TideRunStep, string>> = {
    camp: 'at the Wreck Camp',
    slip: 'at the Refit Slip',
    hideout: 'in the raiders\' hideout',
    freight: 'on the back road',
};

export async function tideRunView(slug: string, now = Date.now()): Promise<TideRunView> {
    const week = tideRunWeek(now);
    const [save, row, points] = await Promise.all([
        kv.get<Record<string, unknown>>(`save:${safeName(slug)}`),
        readRow(week),
        settleTideRunWeeks(now),
    ]);
    const current = row ?? freshRow(week);
    const who = participant(save, week);
    const split = tideRunSides(week);
    const fights: TideRunFight[] = [];
    if (!('blocked' in who)) {
        for (const owner of [who.side, otherTideSide(who.side)]) {
            for (const step of ['camp', 'slip', 'hideout', 'freight'] as const) {
                const allowed = chestFight(current, owner, step, who.side, safeName(slug));
                if (!allowed.ok) continue;
                const raid = owner !== who.side;
                fights.push({
                    sourceId: tideRunFightSource(week, owner, step), step, owner, sector: allowed.sector, name: allowed.name,
                    detail: `${raid ? 'Raid the other side\'s chest' : step === 'camp' ? 'Take your side\'s chest' : step === 'slip' ? 'Deliver your chest' : step === 'freight' ? 'Run your freight round the Watch' : 'Win your chest back'} ${STEP_DETAIL[step]}, ${coastSectorName(allowed.sector) ?? `sector ${allowed.sector}`} (${allowed.sector}).`,
                });
            }
        }
    }
    const sides = Object.fromEntries(TIDE_SIDES.map((side) => {
        const entry = current.sides[side];
        return [side, { factions: split[side], score: tideSideScore(entry), escort: entry.escort, refit: entry.refit,
            chest: entry.chest.state, heldBy: entry.chest.heldBy ?? null, raided: entry.raided }];
    })) as TideRunView['sides'];
    // A delivered freight whose payout failed earlier is paid on the next read.
    if (!('blocked' in who)) {
        const own = current.sides[who.side].freight;
        if (own?.result === 'delivered' && !own.paid) await payTideFreight(week, who.side, own.by, now);
    }
    const slot = 'blocked' in who ? undefined : current.sides[who.side].freight;
    const pledgedVeil = cleanCoastPledge((save?.character as Record<string, unknown> | undefined)?.coastPledge)?.faction === 'veil';
    const ownChest = 'blocked' in who ? null : current.sides[who.side].chest.state;
    const reason = 'blocked' in who ? null : !pledgedVeil ? 'Only Black Veil members load freight.'
        : slot ? 'Your side\'s freight slot is taken this week.'
        : ownChest !== 'camp' && ownChest !== 'carried' ? 'Freight rides with the chest, before it reaches the Refit Slip.' : null;
    return {
        freight: 'blocked' in who ? null : {
            cost: COAST_FREIGHT_COST, payout: COAST_FREIGHT_PAYOUT, seizeOneIn: COAST_FREIGHT_SEIZE_ONE_IN,
            slot: slot ? { mine: slot.by === safeName(slug), way: slot.way, state: slot.state, escorted: !!slot.escorted, result: slot.result ?? null } : null,
            canLoad: reason === null, reason,
        },
        week, endsAt: tideRunWeekEnds(week), now,
        side: 'blocked' in who ? null : who.side,
        blocked: 'blocked' in who ? who.blocked : null,
        sides, fights,
        points: COAST_FACTIONS.map((faction) => ({ faction, points: points.totals[faction] ?? 0 })).sort((a, b) => b.points - a.points || a.faction.localeCompare(b.faction)),
        lastWeek: points.history.at(-1) ?? null,
    };
}
