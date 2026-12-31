/*
 * The infiltration (shared/infiltration.ts has the rules): each player's own
 * row, where they really are, the fight when a sentry catches them, and the pay.
 *
 * One row per player holds the job and how many they have taken today. Nothing
 * here trusts the browser:
 *   - going in is refused unless the server's own presence record puts the
 *     player in the storehouse's sector;
 *   - every step is played by the server from its own row; the browser sends a
 *     direction and nothing else;
 *   - a fight is a sealed world fight, scored once per fight token by
 *     api/missions/report-ai-fight.ts.
 * Pay is written once per job, behind a settlement receipt: Ryō and resources.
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
    INFIL_BOX_PAY, INFIL_JOBS_PER_DAY, INFIL_RATINGS, INFIL_RESOURCE_DRAWS, INFIL_RYO_SHARE, INFIL_SENTRIES, INFIL_SENTRY_STAT_BONUS, infilCharms,
    infilAbandon, infilEnter, infilExtract, infilFightSettled, infilRyo, infilStep, infilThrow, infilTimedOut, infiltrationView, newInfiltration, parseInfilFightSource,
    type InfilPaid, type InfilRating, type InfilResult, type Infiltration, type InfiltrationView,
} from '../../shared/infiltration.js';

type Row = { version: 1; day: string; started: number; run: Infiltration | null; paid: InfilPaid | null; proofs: string[] };
type Save = { character?: Record<string, unknown> } | null | undefined;

const ROW_TTL_SEC = 36 * 60 * 60;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const rowKey = (slug: string) => `infiltration:${slug}`;
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const levelOf = (character: Record<string, unknown> | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

/** A quiet job pays this share of a daily-login purse of Ryō for the player's level. */
export const infilFullRyo = (level: number): number => Math.round(dailyLoginRyo(level) * INFIL_RYO_SHARE);

async function readRow(slug: string, now: number): Promise<Row> {
    const raw = await kv.get<Row>(rowKey(slug));
    const row: Row = raw && typeof raw === 'object' && raw.version === 1 ? raw : { version: 1, day: dayOf(now), started: 0, run: null, paid: null, proofs: [] };
    return row.day === dayOf(now) ? row : { ...row, day: dayOf(now), started: 0 };
}
const writeRow = (slug: string, row: Row) => kv.set(rowKey(slug), row, { ex: ROW_TTL_SEC });

function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

async function changeRow<T>(slug: string, now: number, change: (row: Row) => { row: Row; value: T }): Promise<T> {
    return withKvLock(rowKey(slug), async () => {
        const seen = await readRow(slug, now);
        const timed = seen.run ? infilTimedOut(seen.run, now) : null;
        const fresh: Row = timed !== seen.run ? { ...seen, run: timed } : seen;
        const { row, value } = change(fresh);
        if (row !== seen) await writeRow(slug, row);
        return value;
    }, lockOptions);
}

// ─── the pay ────────────────────────────────────────────────────────────────

const receiptId = (runId: string, slug: string) => `infil-${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 40)}`;
type Payout = { paid: InfilPaid; character?: Record<string, unknown>; _saveVersion?: number };

/** Pay a finished job, once. Null when it could not be written yet; the receipt makes the retry safe. */
async function payInfiltration(run: Infiltration, slug: string, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(run.id, slug);
        const fingerprint = `infiltration:${run.id}:${slug}`;
        const rating: InfilRating = run.rating ?? 'loud';
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') {
                const value = seen.receipt.value as Record<string, unknown>;
                return { ok: true as const, character, write: false, value: { paid: { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), boneCharms: Math.max(0, Math.floor(Number(value.boneCharms) || 0)), items: Array.isArray(value.items) ? value.items as InfilPaid['items'] : [] }, balance: null as number | null, charms: 0 } };
            }
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The infiltration receipt could not be read.' };
            const ryo = infilRyo(rating, run.hasBox, infilFullRyo(levelOf(character)));
            const balance = Math.max(0, Math.floor(Number(character.ryo) || 0)) + ryo;
            const boneCharms = infilCharms(rating), charms = Math.max(0, Math.floor(Number(character.boneCharms) || 0)) + boneCharms;
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            let stocked: Record<string, unknown> = { ...character, ryo: balance, boneCharms: charms };
            const draws = Math.max(1, Math.round(INFIL_RESOURCE_DRAWS * (INFIL_RATINGS[rating].pay + (run.hasBox ? INFIL_BOX_PAY : 0))));
            const items = merchantResourceDraws(run.id, slug, draws).filter((item) => {
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const paid: InfilPaid = { ryo, boneCharms, items };
            return {
                ok: true as const, value: { paid, balance, charms },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { runId: run.id, rating, box: run.hasBox, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balance, charms } = saved.value;
        if (balance !== null && paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.infiltration', balanceAfter: balance }, { list: false });
        if (balance !== null && paid.boneCharms > 0) void recordEconomyTxn({ txnId: `${requestId}:boneCharms`, player: slug, currency: 'boneCharms', delta: paid.boneCharms, source: 'world.infiltration', balanceAfter: charms }, { list: false });
        await changeRow(slug, now, (row) => ({ row: row.run?.id === run.id && !row.paid ? { ...row, paid } : row, value: null }));
        // The week's Operation hears of the job (api/world/_weekly-operation.ts). It never throws, so the pay above never waits on it.
        await recordWeeklyOpStage(slug, 'infiltration', { rating, at: run.endedAt }, now);
        return { paid, ...(balance !== null ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        console.warn('[infiltration] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

// ─── what the player sees and does ──────────────────────────────────────────

export type InfilOffer = { jobsLeft: number; pay: Record<InfilRating, number>; box: number };
export type InfiltrationState = { run: InfiltrationView | null; offer: InfilOffer | null; payout?: Payout };

const live = (run: Infiltration | null | undefined) => !!run && (run.status === 'briefed' || run.status === 'inside' || run.status === 'fight');

function stateOf(row: Row, character: Record<string, unknown>, now: number): InfiltrationState {
    const fullRyo = infilFullRyo(levelOf(character));
    const offer = live(row.run) ? null : {
        jobsLeft: Math.max(0, INFIL_JOBS_PER_DAY - row.started),
        pay: { ghost: infilRyo('ghost', false, fullRyo), quiet: infilRyo('quiet', false, fullRyo), loud: infilRyo('loud', false, fullRyo) },
        box: Math.round(fullRyo * INFIL_BOX_PAY),
    };
    return { run: row.run ? infiltrationView(row.run, fullRyo, now, row.paid) : null, offer };
}

async function withPay(slug: string, row: Row, character: Record<string, unknown>, now: number): Promise<InfiltrationState> {
    const state = stateOf(row, character, now);
    if (row.run?.status === 'done' && !row.paid) {
        const payout = await payInfiltration(row.run, slug, now);
        if (payout && state.run) { state.run.paid = payout.paid; state.payout = payout; }
    }
    return state;
}

/** The job and the offer as this player sees them now. Pays a finished job on the way. */
export async function infiltrationFor(slug: string, save: Save, now = Date.now()): Promise<InfiltrationState | null> {
    const character = save?.character;
    if (!character) return null;
    const seen = await readRow(slug, now);
    const row = seen.run && infilTimedOut(seen.run, now) !== seen.run ? await changeRow(slug, now, (fresh) => ({ row: fresh, value: fresh })) : seen;
    return withPay(slug, row, character, now);
}

export type InfilAction = 'accept' | 'enter' | 'step' | 'throw' | 'extract' | 'abandon';
export const INFIL_ACTIONS: readonly InfilAction[] = ['accept', 'enter', 'step', 'throw', 'extract', 'abandon'];
export type InfilActResult = { ok: true; state: InfiltrationState } | { ok: false; status: number; error: string };

/** One thing the player does. A step's `dx` and `dy` are both zero for a wait. */
export async function infiltrationAct(slug: string, save: Save, action: InfilAction, input: { dx?: unknown; dy?: unknown }, now = Date.now()): Promise<InfilActResult> {
    const character = save?.character;
    if (!character) return { ok: false, status: 404, error: 'No character.' };
    if (isIncapacitated(character, now)) return { ok: false, status: 409, error: 'You are in the hospital.' };
    const village = typeof character.village === 'string' ? character.village : '';
    const dx = Number(input.dx), dy = Number(input.dy);
    const result = await changeRow<{ ok: true; row: Row } | { ok: false; error: string }>(slug, now, (row) => {
        const refuse = (error: string) => ({ row, value: { ok: false as const, error } });
        if (action === 'accept') {
            if (live(row.run)) return refuse('You already have a job.');
            if (row.run?.status === 'done' && !row.paid) return refuse('Your last job is still being paid. Try again in a moment.');
            if (row.started >= INFIL_JOBS_PER_DAY) return refuse('There is no new job today.');
            const run = newInfiltration({ id: createHash('sha256').update(`infiltration:${slug}:${row.day}:${row.started}`).digest('hex').slice(0, 16), village, now, key: randomBytes(16).toString('hex') });
            if (!run) return refuse('No job has reached your village.');
            const next: Row = { ...row, started: row.started + 1, run, paid: null };
            return { row: next, value: { ok: true as const, row: next } };
        }
        const run = row.run;
        if (!run || !live(run)) return refuse('You have no job.');
        let done: InfilResult;
        if (action === 'abandon') done = infilAbandon(run, now);
        else {
            // The cellars are under the storehouse: every step is taken from its sector.
            if (!presentIn(slug, run.sector, now)) return refuse(`The storehouse is in sector ${run.sector}. Go there first.`);
            done = action === 'enter' ? infilEnter(run, now) : action === 'step' ? infilStep(run, dx, dy, now)
                : action === 'throw' ? infilThrow(run, dx, dy, now) : infilExtract(run, now);
        }
        if (!done.ok) return refuse(done.error);
        const next: Row = { ...row, run: done.run };
        return { row: next, value: { ok: true as const, row: next } };
    });
    if (!result.ok) return { ok: false, status: 409, error: result.error };
    return { ok: true, state: await withPay(slug, result.row, character, now) };
}

// ─── the fight ──────────────────────────────────────────────────────────────

/** The start of the fight with the sentry who caught the player, for api/missions/_world-ai-fight.ts. Throws the reason when it is not theirs to start. */
export async function infilFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<{ name: string; statBonus: number }> {
    const source = parseInfilFightSource(sourceId);
    const character = save.character as Record<string, unknown> | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!source) throw new Error('No sentry has you.');
    if (!slug) throw new Error('world-save-missing');
    const row = await readRow(slug, now);
    const run = row.run ? infilTimedOut(row.run, now) : null;
    if (!run || run.id !== source.id || run.status !== 'fight' || !run.fight || source.attempt !== run.fights + run.fightsLost) throw new Error('No sentry has you.');
    if (run.sector !== sector || !presentIn(slug, sector, now)) throw new Error(`The storehouse is in sector ${run.sector}.`);
    const name = INFIL_SENTRIES[run.fight.guard]!;
    return { name: name.replace(/^the /, 'The ').replace(/\b(key-room|strongbox|strongroom|roving) sentry/, (text) => text.charAt(0).toUpperCase() + text.slice(1).replace('sentry', 'Sentry')), statBonus: INFIL_SENTRY_STAT_BONUS };
}

/** Score a fight the server has settled, once per fight token. Never throws. */
export async function recordInfilFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; now?: number }): Promise<{ counted: boolean }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseInfilFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        if (!source || !slug) return { counted: false };
        const proof = createHash('sha256').update(`fight:${input.proofId}`).digest('hex').slice(0, 32);
        return await changeRow<{ counted: boolean }>(slug, now, (row) => {
            const run = row.run;
            if (!run || run.id !== source.id || row.proofs.includes(proof)) return { row, value: { counted: false } };
            const settled = infilFightSettled(run, source.attempt, input.won, now);
            if (settled === run) return { row, value: { counted: false } };
            return { row: { ...row, run: settled, proofs: [...row.proofs, proof].slice(-20) }, value: { counted: true } };
        });
    } catch (error) {
        console.warn('[infiltration] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false };
    }
}

/** For tests: the row as stored. */
export const readInfiltrationRow = (slug: string, now = Date.now()) => readRow(slug, now);
