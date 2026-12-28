/*
 * The weekly Operation (shared/weekly-operation.ts has the rules): each
 * player's own row, the writ, the fights at the captain's camp, and the pay.
 *
 * One row per player holds the week and how far they have got. Nothing here
 * trusts the browser:
 *   - parts 1 and 2 are recorded by the server's own infiltration and manhunt
 *     settlements (recordWeeklyOpStage), never by a request;
 *   - a camp fight is refused unless the server's own presence record puts the
 *     player in the camp's sector, and it is a sealed world fight scored once
 *     per fight token by api/missions/report-ai-fight.ts;
 *   - the writ is a quest-only item the server grants, tops up and takes back.
 * Pay is written once per week, behind a settlement receipt.
 */
import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { recordEconomyTxn } from '../_economy.js';
import { onlineStore } from '../_realtime/online-store.js';
import { eventMedallion, withMedallion } from './_event-medallion.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { addOwned, countOwned, removeOwned } from '../craft/_forge.js';
import { weekEndsAt, weekKey } from '../missions/_weekly-board.js';
import { merchantResourceDraws } from '../../shared/merchant-run.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, heldUnits } from '../../shared/stacked-materials.js';
import type { InfilRating } from '../../shared/infiltration.js';
import type { ManhuntOpening } from '../../shared/manhunt.js';
import type { BossTransformationPlan } from '../../shared/boss-transformations.js';
import {
    WKOP_HOLD_NAME, WKOP_RESOURCE_DRAWS, WKOP_WRIT_ID, newWeeklyOp, parseWkopFightSource, weeklyOpView, wkopCampSector, wkopFightSettled, wkopFightSpec,
    wkopFightStarted, wkopLedgerTaken, wkopLieutenantCaught, wkopPay, wkopPlan, wkopStage, wkopTimedOut,
    type WeeklyOp, type WeeklyOpPaid, type WeeklyOpView,
} from '../../shared/weekly-operation.js';

type Row = {
    version: 1; op: WeeklyOp;
    /** The lieutenant's writs have been put in the pack. */
    writsSet: boolean;
    /** Writs left over from an earlier week are still to be taken back. */
    sweep: boolean;
    paid: WeeklyOpPaid | null;
    proofs: string[];
    /** The save changed where no screen was looking, and the next look must hand it back. */
    untold?: boolean;
};
type Save = { character?: Record<string, unknown>; _saveVersion?: number } | null | undefined;
type Character = Record<string, unknown>;
/** A player's save as it was left, for the screen to show. */
type Saved = { character: Character; _saveVersion?: number };

/** Long enough that last week's row is still there to be replaced, and its writs taken back. */
const ROW_TTL_SEC = 21 * 24 * 60 * 60;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const rowKey = (slug: string) => `weekly-op:${slug}`;
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const levelOf = (character: Character | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

async function readRow(slug: string, now: number): Promise<Row> {
    const raw = await kv.get<Row>(rowKey(slug));
    const week = weekKey(now);
    const row: Row | null = raw && typeof raw === 'object' && raw.version === 1 && raw.op?.version === 1 ? raw : null;
    if (row && row.op.week === week) return row;
    // A new week replaces the old row. Writs the old week left in the pack are taken back before anything else.
    return { version: 1, op: newWeeklyOp(week), writsSet: false, sweep: !!row && (row.sweep || (row.writsSet && !row.paid)), paid: null, proofs: [] };
}
const writeRow = (slug: string, row: Row) => kv.set(rowKey(slug), row, { ex: ROW_TTL_SEC });

function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

async function changeRow<T>(slug: string, now: number, change: (row: Row) => { row: Row; value: T }): Promise<T> {
    return withKvLock(rowKey(slug), async () => {
        const seen = await readRow(slug, now);
        const timed = wkopTimedOut(seen.op, now);
        const fresh: Row = timed !== seen.op ? { ...seen, op: timed } : seen;
        const { row, value } = change(fresh);
        if (row !== seen) await writeRow(slug, row);
        return value;
    }, lockOptions);
}

// ─── the writ ───────────────────────────────────────────────────────────────

const hasRoom = (character: Character, itemId: string, units: number): boolean => {
    const stacks = Array.isArray(character.itemStacks) ? character.itemStacks as Array<Record<string, unknown>> : [];
    return heldUnits(character, itemId) + units <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === itemId) || stacks.length < ITEM_STACK_KEY_CAP);
};
const withoutWrits = (character: Character): Character => countOwned(character, WKOP_WRIT_ID) > 0 ? removeOwned(character, WKOP_WRIT_ID, countOwned(character, WKOP_WRIT_ID)) : character;

/** Set the writs the player holds to exactly `writs`. Null when the save could not be written or has no room. */
async function setWrits(slug: string, writs: number): Promise<Saved | null> {
    const saved = await mutatePlayerSave(slug, ({ character }) => {
        if (countOwned(character, WKOP_WRIT_ID) === writs) return { ok: true as const, character, write: false, value: null };
        const cleared = withoutWrits(character);
        if (writs > 0 && !hasRoom(cleared, WKOP_WRIT_ID, writs)) return { ok: false as const, status: 409, error: 'Your pack has no room for the writ.' };
        return { ok: true as const, character: writs > 0 ? addOwned(cleared, WKOP_WRIT_ID, writs, true) : cleared, value: null };
    });
    return saved.ok ? { character: saved.character, _saveVersion: saved._saveVersion } : null;
}

// ─── the pay ────────────────────────────────────────────────────────────────

const receiptId = (week: string, slug: string) => `wkop-${createHash('sha256').update(`${week}:${slug}`).digest('hex').slice(0, 40)}`;
type Payout = { paid: WeeklyOpPaid; saved: Saved };
const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

/** Pay the week, once, and take back any writ left over. Null when it could not be written yet; the receipt makes the retry safe. */
async function payWeeklyOp(op: WeeklyOp, slug: string, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(op.week, slug);
        const fingerprint = `weekly-op:${op.week}:${slug}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') {
                const value = seen.receipt.value as Record<string, unknown>;
                const paid: WeeklyOpPaid = { ryo: whole(value.ryo), boneCharms: whole(value.boneCharms), fateShards: whole(value.fateShards), items: Array.isArray(value.items) ? value.items as WeeklyOpPaid['items'] : [] };
                return { ok: true as const, character, write: false, value: { paid, balances: null as { ryo: number; boneCharms: number; fateShards: number } | null } };
            }
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The operation receipt could not be read.' };
            const pay = wkopPay(dailyLoginRyo(levelOf(character)));
            const balances = { ryo: whole(character.ryo) + pay.ryo, boneCharms: whole(character.boneCharms) + pay.boneCharms, fateShards: whole(character.fateShards) + pay.fateShards };
            // The writ has done its work: whatever is left is taken back with the pay.
            let stocked: Character = { ...withoutWrits(character), ...balances };
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            const items = merchantResourceDraws(`weekly-op:${op.week}`, slug, WKOP_RESOURCE_DRAWS).filter((item) => {
                const fits = hasRoom(stocked, item.itemId, item.count);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const medallion = eventMedallion('weekly', `weekly-op:${op.week}`, slug);
            stocked = withMedallion(stocked, medallion);
            const paid: WeeklyOpPaid = { ...pay, items: [...items, ...medallion] };
            return {
                ok: true as const, value: { paid, balances },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { week: op.week, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balances } = saved.value;
        if (balances !== null) {
            if (paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.weekly-op', balanceAfter: balances.ryo }, { list: false });
            if (paid.boneCharms > 0) void recordEconomyTxn({ txnId: `${requestId}:bc`, player: slug, currency: 'boneCharms', delta: paid.boneCharms, source: 'world.weekly-op', balanceAfter: balances.boneCharms }, { list: false });
            if (paid.fateShards > 0) void recordEconomyTxn({ txnId: `${requestId}:fs`, player: slug, currency: 'fateShards', delta: paid.fateShards, source: 'world.weekly-op', balanceAfter: balances.fateShards }, { list: false });
        }
        await changeRow(slug, now, (row) => ({ row: row.op.week === op.week && !row.paid ? { ...row, paid, writsSet: false, untold: true } : row, value: null }));
        return { paid, saved: { character: saved.character, _saveVersion: saved._saveVersion } };
    } catch (error) {
        console.warn('[weekly-op] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

// ─── keeping the pack and the row in step ───────────────────────────────────

type Kept = { row: Row; saved?: Saved };

/**
 * Whatever the row still owes the pack, in order: take back last week's writs,
 * hand over this week's, pay a beaten captain. Each step is safe to repeat, and
 * one that fails is tried again the next time the row is looked at.
 */
async function keep(slug: string, seen: Row, now: number): Promise<Kept> {
    let row = seen, saved: Saved | undefined;
    const mark = async (patch: Partial<Row>) => changeRow(slug, now, (fresh) => {
        const next = fresh.op.week === row.op.week ? { ...fresh, ...patch } : fresh;
        return { row: next, value: next };
    });
    try {
        if (row.sweep) {
            const swept = await setWrits(slug, 0);
            if (!swept) return { row };
            saved = swept;
            row = await mark({ sweep: false });
        }
        if (row.op.lieutenant && !row.writsSet && !row.paid && row.op.captainDownAt === null) {
            const handed = await setWrits(slug, wkopPlan(row.op).writs);
            if (!handed) return { row, saved };
            saved = handed;
            row = await mark({ writsSet: true, untold: true });
        }
        if (row.op.captainDownAt !== null && !row.paid) {
            const payout = await payWeeklyOp(row.op, slug, now);
            if (payout) return { row: { ...row, paid: payout.paid, writsSet: false, untold: true }, saved: payout.saved };
        }
    } catch (error) {
        console.warn('[weekly-op] upkeep failed', error instanceof Error ? error.message : String(error));
    }
    return { row, saved };
}

// ─── parts 1 and 2 ──────────────────────────────────────────────────────────

/**
 * A daily Field assignment was finished and paid. `at` is when it ended: a hunt
 * that ended before the ledger was taken does not count, and nothing from
 * another week does. Safe to call again for the same job. Never throws, so the
 * job's own pay never waits on it.
 */
export async function recordWeeklyOpStage(
    slugRaw: string, kind: 'infiltration' | 'manhunt',
    detail: { rating?: InfilRating | null; opening?: ManhuntOpening | null; at?: number | null }, now = Date.now(),
): Promise<{ counted: boolean }> {
    try {
        const slug = safeName(slugRaw);
        const at = Number.isFinite(Number(detail.at)) && Number(detail.at) > 0 ? Number(detail.at) : now;
        if (!slug || weekKey(at) !== weekKey(now)) return { counted: false };
        const changed = await changeRow<Row | null>(slug, now, (row) => {
            const op = kind === 'infiltration' ? wkopLedgerTaken(row.op, detail.rating ?? 'loud', at) : wkopLieutenantCaught(row.op, detail.opening ?? 'alert', at);
            if (op === row.op) return { row, value: null };
            const next = { ...row, op };
            return { row: next, value: next };
        });
        if (!changed) return { counted: false };
        // The lieutenant's writs go into the pack now; if that cannot be written, the next look at the operation tries again.
        if (kind === 'manhunt') await keep(slug, changed, now);
        return { counted: true };
    } catch (error) {
        console.warn('[weekly-op] stage not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false };
    }
}

// ─── what the player sees ───────────────────────────────────────────────────

export type WeeklyOperationState = { op: WeeklyOpView; saved?: Saved };

/** The operation as this player sees it now. Hands over the writ and pays a beaten captain on the way. */
export async function weeklyOperationFor(slug: string, save: Save, now = Date.now()): Promise<WeeklyOperationState | null> {
    const saved = save?.character;
    if (!saved) return null;
    const seen = await readRow(slug, now);
    const row = wkopTimedOut(seen.op, now) !== seen.op ? await changeRow(slug, now, (fresh) => ({ row: fresh, value: fresh })) : seen;
    const kept = await keep(slug, row, now);
    const character = kept.saved?.character ?? saved;
    const op = weeklyOpView(kept.row.op, { endsAt: weekEndsAt(now), loginRyo: dailyLoginRyo(levelOf(character)), writs: countOwned(character, WKOP_WRIT_ID), day: dayOf(now), now, paid: kept.row.paid });
    // Writs and pay are often written while a fight or a hunt is being settled, where no screen can show them.
    // The next look hands the save back once, so the pack and wallet are right.
    if (kept.row.untold) await changeRow(slug, now, (fresh) => ({ row: { ...fresh, untold: false }, value: null }));
    const shown = kept.saved ?? (kept.row.untold ? { character: saved, _saveVersion: save?._saveVersion } : undefined);
    return { op, ...(shown ? { saved: shown } : {}) };
}

export type WeeklyOpAction = 'claim';
export const WKOP_ACTIONS: readonly WeeklyOpAction[] = ['claim'];
export type WeeklyOpActResult = { ok: true; state: WeeklyOperationState } | { ok: false; status: number; error: string };

/** Collect the week's pay. The pay is also written the moment the captain falls; this is the same step, asked for. */
export async function weeklyOperationAct(slug: string, save: Save, action: WeeklyOpAction, now = Date.now()): Promise<WeeklyOpActResult> {
    if (!save?.character) return { ok: false, status: 404, error: 'No character.' };
    if (action !== 'claim') return { ok: false, status: 400, error: 'Unknown action.' };
    const row = await readRow(slug, now);
    if (wkopStage(row.op) !== 4) return { ok: false, status: 409, error: 'The captain is not beaten yet.' };
    const state = await weeklyOperationFor(slug, save, now);
    if (!state) return { ok: false, status: 404, error: 'No character.' };
    if (!state.op.paid) return { ok: false, status: 503, error: 'The pay could not be written. Try again in a moment.' };
    return { ok: true, state };
}

// ─── the fights at the camp ─────────────────────────────────────────────────

export type WeeklyOpFightStart = {
    name: string; levelOffset: number; statBonus: number; archetype: 'bruiser' | 'boss';
    forms?: BossTransformationPlan;
    hold?: { breakerItemId: string; name: string; charges: number };
};

/**
 * The start of the next fight at the captain's camp, for api/missions/_world-ai-fight.ts:
 * an outer guard while any stands, then the captain. Before a fight with the
 * captain is built, a player with no writ left is given one, since a writ is
 * spent whether the fight is won or lost. Throws the reason when the fight is
 * not theirs to start.
 */
export async function weeklyOpFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<WeeklyOpFightStart> {
    const source = parseWkopFightSource(sourceId);
    let character = save.character as Character | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!source) throw new Error('There is no fight for you at the camp.');
    if (!slug || !character) throw new Error('world-save-missing');
    const day = dayOf(now);
    const seen = await readRow(slug, now);
    if (source.week !== seen.op.week) throw new Error('That crew has moved on. A new week has begun.');
    // Checked against the row as read before anything is written, so a refused fight changes nothing.
    const trial = wkopFightStarted(seen.op, sector, source.attempt, now, day);
    if (!trial.ok) throw new Error(trial.error);
    if (!presentIn(slug, sector, now)) throw new Error(`The captain's camp is in sector ${wkopCampSector(seen.op.week)}.`);
    const kept = await keep(slug, seen, now);
    character = kept.saved?.character ?? character;
    const stage = trial.op.fight!.stage;
    if (stage === 'captain' && countOwned(character, WKOP_WRIT_ID) < 1) {
        const topped = await setWrits(slug, 1);
        if (!topped) throw new Error('Your pack has no room for the writ. Free a stack and come back.');
        character = topped.character;
    }
    const started = await changeRow<{ ok: true; op: WeeklyOp } | { ok: false; error: string }>(slug, now, (row) => {
        const done = wkopFightStarted(row.op, sector, source.attempt, now, day);
        if (!done.ok) return { row, value: done };
        return { row: { ...row, op: done.op }, value: done };
    });
    if (!started.ok) throw new Error(started.error);
    const spec = wkopFightSpec(started.op, started.op.fight!.stage);
    return {
        name: spec.name, levelOffset: spec.levelOffset, statBonus: spec.statBonus, archetype: spec.archetype,
        ...(spec.forms ? { forms: spec.forms } : {}),
        ...(spec.holdName ? { hold: { breakerItemId: WKOP_WRIT_ID, name: WKOP_HOLD_NAME, charges: countOwned(character, WKOP_WRIT_ID) } } : {}),
    };
}

/** Score a camp fight the server has settled, once per fight token, and pay when the captain falls. Never throws. */
export async function recordWeeklyOpFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; now?: number }): Promise<{ counted: boolean }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseWkopFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        if (!source || !slug) return { counted: false };
        const proof = createHash('sha256').update(`fight:${input.proofId}`).digest('hex').slice(0, 32);
        const settled = await changeRow<Row | null>(slug, now, (row) => {
            if (row.op.week !== source.week || row.proofs.includes(proof)) return { row, value: null };
            const op = wkopFightSettled(row.op, source.attempt, input.won, now);
            if (op === row.op) return { row, value: null };
            const next = { ...row, op, proofs: [...row.proofs, proof].slice(-20) };
            return { row: next, value: next };
        });
        if (!settled) return { counted: false };
        if (settled.op.captainDownAt !== null) await keep(slug, settled, now);
        return { counted: true };
    } catch (error) {
        console.warn('[weekly-op] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false };
    }
}

/** For tests: the row as stored. */
export const readWeeklyOpRow = (slug: string, now = Date.now()) => readRow(slug, now);
