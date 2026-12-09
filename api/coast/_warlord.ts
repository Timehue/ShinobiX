/*
 * The road to the Warlord trials (docs/coast-of-exiles-plan.md, section 11).
 *
 * Each coast region is a territory with its own expedition. A clear counts
 * when the player is level 100, the run fought at an effective level of 100,
 * the run carried Infamy 8, and the champion fell (which means all three acts
 * were won before it). Each such clear earns one Conqueror's Seal; the first
 * one in a territory also records its stamp. All five stamps open the three
 * trials (shared/coast-warlord-trials.ts); all three trials cleared open the
 * Throne of Exiles.
 *
 *   coast:warlord:<slug>   { seals, stamps: { <region>: { at, runId } }, runs,
 *                            trials: { <trial or throne id>: { at, runId } } }
 *
 * The row is the server's record, and a repeated payout of the same run counts
 * once. The one thing written to the save is a cleared trial's title, into the
 * server-owned title vault, under a receipt.
 */
import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { COAST_EXPEDITIONS, COAST_INFAMY_MAX, type CoastExpeditionDef } from '../../shared/coast-expeditions.js';
import { COAST_TRIAL_IDS, COAST_TRIAL_LEVEL, COAST_WARLORD_RUNS, THRONE_OF_EXILES, type CoastWarlordRunId } from '../../shared/coast-warlord-trials.js';

export const WARLORD_LEVEL = 100;
export const WARLORD_INFAMY = COAST_INFAMY_MAX;
const RECENT_RUNS = 40;
export const coastWarlordKey = (slug: string) => `coast:warlord:${slug}`;

type Stamp = { at: number; runId: string };
type Row = { seals: number; stamps: Partial<Record<number, Stamp>>; runs: string[]; trials: Partial<Record<CoastWarlordRunId, Stamp>> };

const cleanStamp = (raw: unknown): Stamp | null => {
    const stamp = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
    return stamp && typeof stamp.runId === 'string' && Number(stamp.at) > 0 ? { at: Number(stamp.at), runId: stamp.runId } : null;
};

function cleanRow(raw: unknown): Row {
    const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const stamps: Row['stamps'] = {};
    const rawStamps = value.stamps && typeof value.stamps === 'object' ? value.stamps as Record<string, unknown> : {};
    for (const region of [1, 2, 3, 4, 5]) {
        const stamp = cleanStamp(rawStamps[region]);
        if (stamp) stamps[region] = stamp;
    }
    const trials: Row['trials'] = {};
    const rawTrials = value.trials && typeof value.trials === 'object' ? value.trials as Record<string, unknown> : {};
    for (const id of Object.keys(COAST_WARLORD_RUNS) as CoastWarlordRunId[]) {
        const stamp = cleanStamp(rawTrials[id]);
        if (stamp) trials[id] = stamp;
    }
    return {
        seals: Math.max(0, Math.floor(Number(value.seals) || 0)),
        stamps,
        runs: Array.isArray(value.runs) ? value.runs.filter((id): id is string => typeof id === 'string').slice(-RECENT_RUNS) : [],
        trials,
    };
}

const allStamped = (row: Row) => [1, 2, 3, 4, 5].every((region) => !!row.stamps[region]);
const allTrials = (row: Row) => COAST_TRIAL_IDS.every((id) => !!row.trials[id]);

/**
 * Why this player may not set out on a trial or the Throne, or null. The
 * Throne's quest gate (The Crossing War V) is the expedition's own `requiresQuest`.
 */
export async function coastWarlordRunRefusal(slug: string, runId: string, level: number): Promise<{ code: string; error: string } | null> {
    const def = COAST_WARLORD_RUNS[runId];
    if (!def) return { code: 'invalid-expedition', error: 'That trial is not known.' };
    if (level < COAST_TRIAL_LEVEL) return { code: 'level-gate', error: `Reach level ${COAST_TRIAL_LEVEL} to enter ${def.name}.` };
    const row = cleanRow(await kv.get(coastWarlordKey(slug)));
    if (!allStamped(row)) return { code: 'trials-shut', error: `${def.name} stays shut until all five territories carry your stamp.` };
    if (def.id === THRONE_OF_EXILES.id && !allTrials(row)) return { code: 'throne-shut', error: 'The Throne of Exiles stays shut until all three trials are cleared.' };
    return null;
}

/** A receipt id is letters, digits, `_` and `-` only (shared/settlement-request-id.ts), so the slug is hashed in. */
const titleReceipt = (slug: string, id: string) => `coast-trial-${createHash('sha256').update(`${id}:${slug}`).digest('hex').slice(0, 40)}`;

/**
 * Record that this player beat a trial's (or the Throne's) boss, and write its
 * title to the title vault. The first clear is kept; a later one changes
 * nothing. Safe to repeat: the row is locked, and the save write carries a receipt.
 */
export async function recordWarlordTrialClear(slug: string, trialId: string, runId: string, now = Date.now()): Promise<{ first: boolean; title: string | null }> {
    const def = COAST_WARLORD_RUNS[trialId];
    if (!def) return { first: false, title: null };
    const first = await withKvLock(coastWarlordKey(slug), async () => {
        const row = cleanRow(await kv.get(coastWarlordKey(slug)));
        if (row.trials[def.id]) return false;
        await kv.set(coastWarlordKey(slug), { ...row, trials: { ...row.trials, [def.id]: { at: now, runId } } });
        return true;
    }, { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });
    // The title is written whether or not this was the first clear, so a write that failed once is mended by the next.
    const requestId = titleReceipt(slug, def.id);
    const saved = await mutatePlayerSave(slug, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, requestId);
        if (seen.status === 'replay') return { ok: true as const, character, value: null };
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The trial title receipt could not be read.' };
        const list = (field: string) => (Array.isArray(character[field]) ? (character[field] as unknown[]).filter((t): t is string => typeof t === 'string') : []);
        const serverTitles = list('serverTitles'), earnedTitles = list('earnedTitles');
        const titled = {
            ...character,
            serverTitles: serverTitles.includes(def.title) ? serverTitles : [...serverTitles, def.title],
            earnedTitles: earnedTitles.includes(def.title) ? earnedTitles : [...earnedTitles, def.title],
        };
        return { ok: true as const, value: null, character: appendSettlementReceipt(titled, seen.receipts, { requestId, fingerprint: requestId, value: { title: def.title }, settledAt: now }) };
    });
    if (!saved.ok && saved.code !== 'save-not-found' && saved.code !== 'character-not-found') throw new Error(`Trial title write failed for ${slug}: ${saved.error}`);
    return { first, title: def.title };
}

export type WarlordClear = { runId: string; expedition: string; infamy: number; runLevel: number; playerLevel: number; championBeaten: boolean };

/** Whether a finished, banked run counts toward the trials for this player. */
export function warlordClearCounts(clear: WarlordClear): boolean {
    return clear.championBeaten && clear.infamy >= WARLORD_INFAMY && clear.runLevel >= WARLORD_LEVEL && clear.playerLevel >= WARLORD_LEVEL
        && Object.hasOwn(COAST_EXPEDITIONS, clear.expedition);
}

/** Record a qualifying clear: one Seal, and the territory's stamp if it is the first. Safe to repeat. */
export async function recordWarlordClear(slug: string, clear: WarlordClear, now = Date.now()): Promise<{ counted: boolean; stamped: boolean }> {
    if (!warlordClearCounts(clear)) return { counted: false, stamped: false };
    const region = COAST_EXPEDITIONS[clear.expedition]!.region;
    return withKvLock(coastWarlordKey(slug), async () => {
        const row = cleanRow(await kv.get(coastWarlordKey(slug)));
        if (row.runs.includes(clear.runId)) return { counted: false, stamped: false };
        const stamped = !row.stamps[region];
        const next: Row = {
            ...row,
            seals: row.seals + 1,
            stamps: stamped ? { ...row.stamps, [region]: { at: now, runId: clear.runId } } : row.stamps,
            runs: [...row.runs, clear.runId].slice(-RECENT_RUNS),
        };
        await kv.set(coastWarlordKey(slug), next);
        return { counted: true, stamped };
    }, { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });
}

export type WarlordView = {
    seals: number;
    territories: Array<{ region: number; expedition: string; name: string; stamped: boolean; at?: number }>;
    trialsOpen: boolean;
    /** The three trials, then the Throne: where each is entered, and whether this player has cleared it. */
    trials: Array<{ id: string; name: string; sector: number; title: string; cleared: boolean; open: boolean; throne: boolean }>;
    /** What a clear must be, in the words the journal shows. */
    rule: { level: number; infamy: number };
};

const byRegion = (): CoastExpeditionDef[] => Object.values(COAST_EXPEDITIONS).sort((a, b) => a.region - b.region);

export async function coastWarlordView(slug: string): Promise<WarlordView> {
    const row = cleanRow(await kv.get(coastWarlordKey(slug)));
    const territories = byRegion().map((def) => ({
        region: def.region, expedition: def.id, name: def.name, stamped: !!row.stamps[def.region],
        ...(row.stamps[def.region] ? { at: row.stamps[def.region]!.at } : {}),
    }));
    const trialsOpen = allStamped(row);
    const trials = Object.values(COAST_WARLORD_RUNS).map((def) => {
        const throne = def.id === THRONE_OF_EXILES.id;
        return { id: def.id, name: def.name, sector: def.sector, title: def.title, cleared: !!row.trials[def.id], open: trialsOpen && (!throne || allTrials(row)), throne };
    });
    return { seals: row.seals, territories, trialsOpen, trials, rule: { level: WARLORD_LEVEL, infamy: WARLORD_INFAMY } };
}
