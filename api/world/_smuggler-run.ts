/*
 * The smuggler's run (shared/smuggler-run.ts has the rules): each player's own
 * row, where they really are, the fights, and the pay.
 *
 * One row per player holds the run and how many they have started today.
 * Nothing here trusts the browser:
 *   - every step is refused unless the server's own presence record puts the
 *     player in the sector the step happens in;
 *   - what waits on a road, and whether a slip works, are fixed by the run's
 *     id, which the server makes;
 *   - a fight for the road is a sealed world fight, scored once per fight token
 *     by api/missions/report-ai-fight.ts.
 * Pay is worked out here from the row and written once per run, behind a
 * settlement receipt: Ryō and resources, by the cargo that arrived.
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
import { merchantHash, merchantResourceDraws } from '../../shared/merchant-run.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, heldUnits } from '../../shared/stacked-materials.js';
import {
    SMUGGLER_HAZARDS, SMUGGLER_RUNS_PER_DAY, SMUGGLER_RYO_SHARE, isSmugglerLoad, newSmugglerRun, parseSmugglerFightSource, smugglerAbandon, smugglerArrive, smugglerCharms,
    smugglerBribe, smugglerChooseRoad, smugglerDraws, smugglerFightSettled, smugglerFightStarted, smugglerHop, smugglerLive, smugglerOffer, smugglerRunView,
    smugglerRyo, smugglerScout, smugglerSector, smugglerSlip, smugglerTimedOut,
    type SmugglerHazard, type SmugglerOffer, type SmugglerPaid, type SmugglerResult, type SmugglerRun, type SmugglerRunView,
} from '../../shared/smuggler-run.js';

type Row = { version: 1; day: string; started: number; run: SmugglerRun | null; paid: SmugglerPaid | null; proofs: string[] };
type Save = { character?: Record<string, unknown> } | null | undefined;

const ROW_TTL_SEC = 36 * 60 * 60;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const rowKey = (slug: string) => `smuggler-run:${slug}`;
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const levelOf = (character: Record<string, unknown> | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

/**
 * 100 cargo delivered pays half a
 * daily-login purse of Ryō for the player's level (shared/smuggler-run.ts has
 * every other amount).
 */
export const smugglerFullRyo = (level: number): number => Math.round(dailyLoginRyo(level) * SMUGGLER_RYO_SHARE);

async function readRow(slug: string, now: number): Promise<Row> {
    const raw = await kv.get<Row>(rowKey(slug));
    const row: Row = raw && typeof raw === 'object' && raw.version === 1 ? raw : { version: 1, day: dayOf(now), started: 0, run: null, paid: null, proofs: [] };
    // A new day gives the starts back. A run still being walked carries over.
    return row.day === dayOf(now) ? row : { ...row, day: dayOf(now), started: 0 };
}
const writeRow = (slug: string, row: Row) => kv.set(rowKey(slug), row, { ex: ROW_TTL_SEC });

/** The server's own word on whether this player is standing in that sector now. */
function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

/** The id of the run this player would start next: fixed by the player, the day and how many they have started, so the offer shows the road they will get. */
const nextId = (slug: string, row: Row) => createHash('sha256').update(`smuggler:${slug}:${row.day}:${row.started}`).digest('hex').slice(0, 16);

async function changeRow<T>(slug: string, now: number, change: (row: Row) => { row: Row; value: T }): Promise<T> {
    return withKvLock(rowKey(slug), async () => {
        const seen = await readRow(slug, now);
        const timed = seen.run ? smugglerTimedOut(seen.run, now) : null;
        const fresh: Row = timed !== seen.run ? { ...seen, run: timed } : seen;
        const { row, value } = change(fresh);
        if (row !== seen) await writeRow(slug, row);
        return value;
    }, lockOptions);
}

// ─── the pay ────────────────────────────────────────────────────────────────

const receiptId = (runId: string, slug: string) => `smug-${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 40)}`;
type Payout = { paid: SmugglerPaid; character?: Record<string, unknown>; _saveVersion?: number };

/**
 * Pay a delivered run, once. Null when it could not be written yet. Ryō goes to
 * the wallet and the resources into the pack in the one save write, behind one
 * receipt per run. A second call finds the receipt and hands back what it says.
 */
async function paySmugglerRun(run: SmugglerRun, slug: string, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(run.id, slug);
        const fingerprint = `smuggler-run:${run.id}:${slug}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') {
                const value = seen.receipt.value as Record<string, unknown>;
                return { ok: true as const, character, write: false, value: { paid: { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), boneCharms: Math.max(0, Math.floor(Number(value.boneCharms) || 0)), items: Array.isArray(value.items) ? value.items as SmugglerPaid['items'] : [] }, balance: null as number | null, charms: 0 } };
            }
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The smuggler run receipt could not be read.' };
            const ryo = smugglerRyo(run.cargo, smugglerFullRyo(levelOf(character)));
            const balance = Math.max(0, Math.floor(Number(character.ryo) || 0)) + ryo;
            const boneCharms = smugglerCharms(run), charms = Math.max(0, Math.floor(Number(character.boneCharms) || 0)) + boneCharms;
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            let stocked: Record<string, unknown> = { ...character, ryo: balance, boneCharms: charms };
            const items = merchantResourceDraws(run.id, slug, smugglerDraws(run.cargo)).filter((item) => {
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const paid: SmugglerPaid = { ryo, boneCharms, items };
            return {
                ok: true as const, value: { paid, balance, charms },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { runId: run.id, cargo: run.cargo, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balance, charms } = saved.value;
        if (balance !== null && paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.smuggler-run', balanceAfter: balance }, { list: false });
        if (balance !== null && paid.boneCharms > 0) void recordEconomyTxn({ txnId: `${requestId}:boneCharms`, player: slug, currency: 'boneCharms', delta: paid.boneCharms, source: 'world.smuggler-run', balanceAfter: charms }, { list: false });
        await changeRow(slug, now, (row) => ({ row: row.run?.id === run.id && !row.paid ? { ...row, paid } : row, value: null }));
        return { paid, ...(balance !== null ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        // The receipt makes the next read's retry safe.
        console.warn('[smuggler-run] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

// ─── what the player sees and does ──────────────────────────────────────────

export type SmugglerState = { run: SmugglerRunView | null; offer: SmugglerOffer | null; payout?: Payout };

function stateOf(slug: string, row: Row, character: Record<string, unknown>, now: number): SmugglerState {
    const fullRyo = smugglerFullRyo(levelOf(character));
    const village = typeof character.village === 'string' ? character.village : '';
    const offer = row.run && smugglerLive(row.run) ? null : smugglerOffer(village, merchantHash(nextId(slug, row)), fullRyo, Math.max(0, SMUGGLER_RUNS_PER_DAY - row.started));
    return { run: row.run ? smugglerRunView(row.run, fullRyo, now, row.paid) : null, offer };
}

/** The run and the offer as this player sees them. Pays a delivered run on the way. */
export async function smugglerRunFor(slug: string, save: Save, now = Date.now()): Promise<SmugglerState | null> {
    const character = save?.character;
    if (!character) return null;
    const seen = await readRow(slug, now);
    // Take the lock only when time has ended the run.
    const row = seen.run && smugglerTimedOut(seen.run, now) !== seen.run ? await changeRow(slug, now, (fresh) => ({ row: fresh, value: fresh })) : seen;
    const state = stateOf(slug, row, character, now);
    if (row.run?.status === 'delivered' && !row.paid) {
        const payout = await paySmugglerRun(row.run, slug, now);
        if (payout && state.run) { state.run.paid = payout.paid; state.payout = payout; }
    }
    return state;
}

export type SmugglerAction = 'accept' | 'arrive' | 'road' | 'scout' | 'bribe' | 'slip' | 'abandon';
export const SMUGGLER_ACTIONS: readonly SmugglerAction[] = ['accept', 'arrive', 'road', 'scout', 'bribe', 'slip', 'abandon'];
export type SmugglerActResult = { ok: true; state: SmugglerState } | { ok: false; status: number; error: string };

/** One thing a player does on their run. */
export async function smugglerRunAct(slug: string, save: Save, action: SmugglerAction, input: { load?: unknown; sector?: unknown }, now = Date.now()): Promise<SmugglerActResult> {
    const character = save?.character;
    if (!character) return { ok: false, status: 404, error: 'No character.' };
    if (isIncapacitated(character, now)) return { ok: false, status: 409, error: 'You are in the hospital.' };
    const village = typeof character.village === 'string' ? character.village : '';
    const result = await changeRow<{ ok: true; row: Row } | { ok: false; error: string }>(slug, now, (row) => {
        const refuse = (error: string) => ({ row, value: { ok: false as const, error } });
        if (action === 'accept') {
            if (row.run && smugglerLive(row.run)) return refuse('You are already carrying a load.');
            if (row.run?.status === 'delivered' && !row.paid) return refuse('Your last delivery is still being paid. Try again in a moment.');
            if (row.started >= SMUGGLER_RUNS_PER_DAY) return refuse('The buyer has no more work for you today.');
            if (!isSmugglerLoad(input.load)) return refuse('Choose a load.');
            const run = newSmugglerRun({ id: nextId(slug, row), village, load: input.load, now, key: randomBytes(16).toString('hex') });
            if (!run) return refuse('No buyer can be reached from your village.');
            const next: Row = { ...row, started: row.started + 1, run, paid: null };
            return { row: next, value: { ok: true as const, row: next } };
        }
        const run = row.run;
        if (!run || !smugglerLive(run)) return refuse('You are not carrying a load.');
        if (action !== 'abandon') {
            const sector = action === 'arrive' ? run.next : smugglerSector(run);
            if (!presentIn(slug, sector, now)) return refuse(`This happens in sector ${sector}. Go there first.`);
            if (onlineStore.get(slug)?.inBattle) return refuse('Finish your fight first.');
        }
        const done: SmugglerResult = action === 'arrive' ? smugglerArrive(run, run.next, now)
            : action === 'road' ? smugglerChooseRoad(run, Math.floor(Number(input.sector)))
                : action === 'scout' ? smugglerScout(run)
                    : action === 'bribe' ? smugglerBribe(run, now)
                        : action === 'slip' ? smugglerSlip(run, now)
                            : smugglerAbandon(run, now);
        if (!done.ok) return refuse(done.error);
        const next: Row = { ...row, run: done.run };
        return { row: next, value: { ok: true as const, row: next } };
    });
    if (!result.ok) return { ok: false, status: 409, error: result.error };
    const state = stateOf(slug, result.row, character, now);
    if (result.row.run?.status === 'delivered' && !result.row.paid) {
        const payout = await paySmugglerRun(result.row.run, slug, now);
        if (payout && state.run) { state.run.paid = payout.paid; state.payout = payout; }
    }
    return { ok: true, state };
}

// ─── the fights ─────────────────────────────────────────────────────────────

/**
 * The start of a fight for the road, for api/missions/_world-ai-fight.ts.
 * Throws the reason when the fight is not this player's to start.
 */
export async function smugglerFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<{ name: string; statBonus: number; hazard: SmugglerHazard }> {
    const source = parseSmugglerFightSource(sourceId);
    const character = save.character as Record<string, unknown> | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!source) throw new Error('This crossing is behind you.');
    if (!slug) throw new Error('world-save-missing');
    const started = await changeRow<{ ok: true; hazard: SmugglerHazard } | { ok: false; error: string }>(slug, now, (row) => {
        const refuse = (error: string) => ({ row, value: { ok: false as const, error } });
        const run = row.run;
        if (!run || run.id !== source.id || !run.crossing) return refuse('This crossing is behind you.');
        if (smugglerSector(run) !== sector || !presentIn(slug, sector, now)) return refuse('You are not at the crossing.');
        const done = smugglerFightStarted(run, source.hop, now);
        if (!done.ok) return refuse(done.error);
        return { row: { ...row, run: done.run }, value: { ok: true as const, hazard: run.crossing.hazard } };
    });
    if (!started.ok) throw new Error(started.error);
    return { name: SMUGGLER_HAZARDS[started.hazard].name, statBonus: SMUGGLER_HAZARDS[started.hazard].statBonus, hazard: started.hazard };
}

/** Score a fight the server has settled, once per fight token. Never throws. */
export async function recordSmugglerFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; now?: number }): Promise<{ counted: boolean }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseSmugglerFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        if (!source || !slug) return { counted: false };
        const proof = createHash('sha256').update(`fight:${input.proofId}`).digest('hex').slice(0, 32);
        return await changeRow<{ counted: boolean }>(slug, now, (row) => {
            const run = row.run;
            if (!run || run.id !== source.id || source.hop !== smugglerHop(run) || row.proofs.includes(proof)) return { row, value: { counted: false } };
            const settled = smugglerFightSettled(run, source.hop, input.won, now);
            if (settled === run) return { row, value: { counted: false } };
            return { row: { ...row, run: settled, proofs: [...row.proofs, proof].slice(-20) }, value: { counted: true } };
        });
    } catch (error) {
        console.warn('[smuggler-run] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false };
    }
}

/** For tests: the row as stored. */
export const readSmugglerRow = (slug: string, now = Date.now()) => readRow(slug, now);
