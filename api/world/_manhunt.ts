/*
 * The manhunt (shared/manhunt.ts has the rules): each hunter's own row, where
 * they really are, the fight, and the pay.
 *
 * One row per player holds the hunt and how many they have taken today. The
 * deserter's road and where he is on it stay on the server: a hunter is told
 * what their own sector holds, and nothing else. Nothing here trusts the
 * browser:
 *   - every step is refused unless the server's own presence record puts the
 *     hunter in a sector, and it is that sector the step is taken in;
 *   - whether they were waiting before he walked in is the server's own record
 *     of when it first saw them there;
 *   - the fight is a sealed world fight, scored once per fight token by
 *     api/missions/report-ai-fight.ts.
 * Pay is written once per hunt, behind a settlement receipt: Ryō and resources.
 */
import { createHash, randomBytes } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { recordEconomyTxn } from '../_economy.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { onlineStore } from '../_realtime/online-store.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { addOwned } from '../craft/_forge.js';
import { recordWeeklyOpStage } from './_weekly-operation.js';
import { merchantResourceDraws } from '../../shared/merchant-run.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, heldUnits } from '../../shared/stacked-materials.js';
import {
    MANHUNTS_PER_DAY, MANHUNT_OPENINGS, MANHUNT_RESOURCE_DRAWS, MANHUNT_RYO_SHARE, manhuntAbandon, manhuntCharms, manhuntFightSettled, manhuntFightStarted, manhuntRyo,
    manhuntSearch, manhuntSeen, manhuntStudy, manhuntTimedOut, manhuntView, manhuntWatch, newManhunt, parseManhuntFightSource,
    type Manhunt, type ManhuntOpening, type ManhuntPaid, type ManhuntResult, type ManhuntView,
} from '../../shared/manhunt.js';

type Row = { version: 1; day: string; started: number; hunt: Manhunt | null; paid: ManhuntPaid | null; proofs: string[] };
type Save = { character?: Record<string, unknown> } | null | undefined;

const ROW_TTL_SEC = 36 * 60 * 60;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const rowKey = (slug: string) => `manhunt:${slug}`;
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const levelOf = (character: Record<string, unknown> | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

/** A clean catch pays this share of a daily-login purse of Ryō for the hunter's level. */
export const manhuntFullRyo = (level: number): number => Math.round(dailyLoginRyo(level) * MANHUNT_RYO_SHARE);

async function readRow(slug: string, now: number): Promise<Row> {
    const raw = await kv.get<Row>(rowKey(slug));
    const row: Row = raw && typeof raw === 'object' && raw.version === 1 ? raw : { version: 1, day: dayOf(now), started: 0, hunt: null, paid: null, proofs: [] };
    return row.day === dayOf(now) ? row : { ...row, day: dayOf(now), started: 0 };
}
const writeRow = (slug: string, row: Row) => kv.set(rowKey(slug), row, { ex: ROW_TTL_SEC });

/** The sector the server's own presence record has this player standing in now, or null. */
function standingIn(slug: string, now: number): number | null {
    const presence = onlineStore.get(slug);
    if (!presence || now - presence.lastSeenAt >= PRESENT_MS || (presence.travelingUntil && presence.travelingUntil > now)) return null;
    return Number.isFinite(presence.sector) ? presence.sector : null;
}

async function changeRow<T>(slug: string, now: number, change: (row: Row) => { row: Row; value: T }): Promise<T> {
    return withKvLock(rowKey(slug), async () => {
        const seen = await readRow(slug, now);
        const timed = seen.hunt ? manhuntTimedOut(seen.hunt, now) : null;
        const fresh: Row = timed !== seen.hunt ? { ...seen, hunt: timed } : seen;
        const { row, value } = change(fresh);
        if (row !== seen) await writeRow(slug, row);
        return value;
    }, lockOptions);
}

// ─── the pay ────────────────────────────────────────────────────────────────

const receiptId = (huntId: string, slug: string) => `hunt-${createHash('sha256').update(`${huntId}:${slug}`).digest('hex').slice(0, 40)}`;
type Payout = { paid: ManhuntPaid; character?: Record<string, unknown>; _saveVersion?: number };

/** Pay a catch, once. Null when it could not be written yet; the receipt makes the retry safe. */
async function payManhunt(hunt: Manhunt, slug: string, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(hunt.id, slug);
        const fingerprint = `manhunt:${hunt.id}:${slug}`;
        const opening: ManhuntOpening = hunt.opening ?? 'alert';
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') {
                const value = seen.receipt.value as Record<string, unknown>;
                return { ok: true as const, character, write: false, value: { paid: { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), boneCharms: Math.max(0, Math.floor(Number(value.boneCharms) || 0)), items: Array.isArray(value.items) ? value.items as ManhuntPaid['items'] : [] }, balance: null as number | null, charms: 0 } };
            }
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The manhunt receipt could not be read.' };
            const ryo = manhuntRyo(opening, manhuntFullRyo(levelOf(character)));
            const balance = Math.max(0, Math.floor(Number(character.ryo) || 0)) + ryo;
            const boneCharms = manhuntCharms(opening), charms = Math.max(0, Math.floor(Number(character.boneCharms) || 0)) + boneCharms;
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            let stocked: Record<string, unknown> = { ...character, ryo: balance, boneCharms: charms };
            const items = merchantResourceDraws(hunt.id, slug, Math.max(1, Math.round(MANHUNT_RESOURCE_DRAWS * MANHUNT_OPENINGS[opening].pay))).filter((item) => {
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const paid: ManhuntPaid = { ryo, boneCharms, items };
            return {
                ok: true as const, value: { paid, balance, charms },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { huntId: hunt.id, opening, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balance, charms } = saved.value;
        if (balance !== null && paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.manhunt', balanceAfter: balance }, { list: false });
        if (balance !== null && paid.boneCharms > 0) void recordEconomyTxn({ txnId: `${requestId}:boneCharms`, player: slug, currency: 'boneCharms', delta: paid.boneCharms, source: 'world.manhunt', balanceAfter: charms }, { list: false });
        await changeRow(slug, now, (row) => ({ row: row.hunt?.id === hunt.id && !row.paid ? { ...row, paid } : row, value: null }));
        // The week's Operation hears of the catch (api/world/_weekly-operation.ts). It never throws, so the pay above never waits on it.
        await recordWeeklyOpStage(slug, 'manhunt', { opening, at: hunt.endedAt }, now);
        return { paid, ...(balance !== null ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        console.warn('[manhunt] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

// ─── what the hunter sees and does ──────────────────────────────────────────

export type ManhuntOffer = { huntsLeft: number; pay: Record<ManhuntOpening, number> };
export type ManhuntState = { hunt: ManhuntView | null; offer: ManhuntOffer | null; payout?: Payout };

function stateOf(slug: string, row: Row, character: Record<string, unknown>, now: number): ManhuntState {
    const fullRyo = manhuntFullRyo(levelOf(character));
    const offer = row.hunt?.status === 'hunting' ? null : {
        huntsLeft: Math.max(0, MANHUNTS_PER_DAY - row.started),
        pay: { ambush: manhuntRyo('ambush', fullRyo), cornered: manhuntRyo('cornered', fullRyo), alert: manhuntRyo('alert', fullRyo) },
    };
    return { hunt: row.hunt ? manhuntView(row.hunt, standingIn(slug, now), fullRyo, now, row.paid) : null, offer };
}

async function withPay(slug: string, row: Row, character: Record<string, unknown>, now: number): Promise<ManhuntState> {
    const state = stateOf(slug, row, character, now);
    if (row.hunt?.status === 'caught' && !row.paid) {
        const payout = await payManhunt(row.hunt, slug, now);
        if (payout && state.hunt) { state.hunt.paid = payout.paid; state.payout = payout; }
    }
    return state;
}

/**
 * The hunt and the offer as this player sees them now. Also the hunter's
 * "look": it notes which sector the server has them in, which is what makes
 * waiting ahead of him an ambush. Pays a catch on the way.
 */
export async function manhuntFor(slug: string, save: Save, now = Date.now()): Promise<ManhuntState | null> {
    const character = save?.character;
    if (!character) return null;
    const seen = await readRow(slug, now);
    const sector = standingIn(slug, now);
    const stale = !!seen.hunt && (manhuntTimedOut(seen.hunt, now) !== seen.hunt || (sector !== null && manhuntSeen(seen.hunt, sector, now) !== seen.hunt));
    const row = stale ? await changeRow(slug, now, (fresh) => {
        const noted = fresh.hunt && sector !== null ? manhuntSeen(fresh.hunt, sector, now) : fresh.hunt;
        const next = noted !== fresh.hunt ? { ...fresh, hunt: noted } : fresh;
        return { row: next, value: next };
    }) : seen;
    return withPay(slug, row, character, now);
}

export type ManhuntAction = 'accept' | 'search' | 'study' | 'watch' | 'abandon';
export const MANHUNT_ACTIONS: readonly ManhuntAction[] = ['accept', 'search', 'study', 'watch', 'abandon'];
export type ManhuntActResult = { ok: true; state: ManhuntState } | { ok: false; status: number; error: string };

/** One thing a hunter does. */
export async function manhuntAct(slug: string, save: Save, action: ManhuntAction, now = Date.now()): Promise<ManhuntActResult> {
    const character = save?.character;
    if (!character) return { ok: false, status: 404, error: 'No character.' };
    if (isIncapacitated(character, now)) return { ok: false, status: 409, error: 'You are in the hospital.' };
    const village = typeof character.village === 'string' ? character.village : '';
    const sector = standingIn(slug, now);
    const result = await changeRow<{ ok: true; row: Row } | { ok: false; error: string }>(slug, now, (row) => {
        const refuse = (error: string) => ({ row, value: { ok: false as const, error } });
        if (action === 'accept') {
            if (row.hunt?.status === 'hunting') return refuse('You are already on a hunt.');
            if (row.hunt?.status === 'caught' && !row.paid) return refuse('Your last catch is still being paid. Try again in a moment.');
            if (row.started >= MANHUNTS_PER_DAY) return refuse('There is no new notice today.');
            const hunt = newManhunt({ id: createHash('sha256').update(`manhunt:${slug}:${row.day}:${row.started}`).digest('hex').slice(0, 16), village, now, key: randomBytes(16).toString('hex') });
            if (!hunt) return refuse('No notice has reached your village.');
            const next: Row = { ...row, started: row.started + 1, hunt, paid: null };
            return { row: next, value: { ok: true as const, row: next } };
        }
        const hunt = row.hunt;
        if (!hunt || hunt.status !== 'hunting') return refuse('You are not on a hunt.');
        let done: ManhuntResult;
        if (action === 'abandon') done = manhuntAbandon(hunt, now);
        else {
            if (sector === null) return refuse('You have to be standing in a sector to do that.');
            if (onlineStore.get(slug)?.inBattle) return refuse('Finish your fight first.');
            const noted = manhuntSeen(hunt, sector, now);
            done = action === 'search' ? manhuntSearch(noted, sector, now) : action === 'study' ? manhuntStudy(noted, sector, now) : manhuntWatch(noted, sector, now);
        }
        if (!done.ok) return refuse(done.error);
        const next: Row = done.hunt === hunt ? row : { ...row, hunt: done.hunt };
        return { row: next, value: { ok: true as const, row: next } };
    });
    if (!result.ok) return { ok: false, status: 409, error: result.error };
    return { ok: true, state: await withPay(slug, result.row, character, now) };
}

// ─── the fight ──────────────────────────────────────────────────────────────

/** The start of the fight with him, for api/missions/_world-ai-fight.ts. Throws the reason when it is not this hunter's to start. */
export async function manhuntFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<{ name: string; opening: ManhuntOpening; hpShare: number; statBonus: number }> {
    const source = parseManhuntFightSource(sourceId);
    const character = save.character as Record<string, unknown> | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!source) throw new Error('He is not here.');
    if (!slug) throw new Error('world-save-missing');
    const started = await changeRow<{ ok: true; hunt: Manhunt } | { ok: false; error: string }>(slug, now, (row) => {
        const refuse = (error: string) => ({ row, value: { ok: false as const, error } });
        const hunt = row.hunt;
        if (!hunt || hunt.id !== source.id) return refuse('This hunt is over.');
        if (standingIn(slug, now) !== sector) return refuse('You are not where he is.');
        // The look that found him already noted when the hunter got here; noting it again changes nothing.
        const done = manhuntFightStarted(manhuntSeen(hunt, sector, now), sector, source.attempt, now);
        if (!done.ok) return refuse(done.error);
        return { row: { ...row, hunt: done.hunt }, value: { ok: true as const, hunt: done.hunt } };
    });
    if (!started.ok) throw new Error(started.error);
    const opening = started.hunt.opening ?? 'alert';
    return { name: started.hunt.name, opening, hpShare: MANHUNT_OPENINGS[opening].hpShare, statBonus: MANHUNT_OPENINGS[opening].statBonus };
}

/** Score a fight the server has settled, once per fight token. Never throws. */
export async function recordManhuntFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; now?: number }): Promise<{ counted: boolean }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseManhuntFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        if (!source || !slug) return { counted: false };
        const proof = createHash('sha256').update(`fight:${input.proofId}`).digest('hex').slice(0, 32);
        return await changeRow<{ counted: boolean }>(slug, now, (row) => {
            const hunt = row.hunt;
            if (!hunt || hunt.id !== source.id || row.proofs.includes(proof)) return { row, value: { counted: false } };
            const settled = manhuntFightSettled(hunt, source.attempt, input.won, now);
            if (settled === hunt) return { row, value: { counted: false } };
            return { row: { ...row, hunt: settled, proofs: [...row.proofs, proof].slice(-20) }, value: { counted: true } };
        });
    } catch (error) {
        console.warn('[manhunt] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false };
    }
}

/** For tests: the row as stored. */
export const readManhuntRow = (slug: string, now = Date.now()) => readRow(slug, now);
