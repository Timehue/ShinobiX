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
 *                            trials: { <trial or throne id>: { at, runId } },
 *                            throneRuns, throneWins, regalia }
 *
 * The row is the server's record, and a repeated payout of the same run counts
 * once. What is written to the save is a cleared trial's title, into the
 * server-owned title vault, and a chosen Warlord's Regalia, each under a receipt.
 *
 * Each Throne win (OWNER 2026-12-08) earns one Regalia pick. The player spends
 * it on one of the five they do not own yet (`claimWarlordRegalia`), so all
 * five can be earned and a sixth win earns nothing more.
 */
import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { COAST_EXPEDITIONS, COAST_INFAMY_MAX, type CoastExpeditionDef } from '../../shared/coast-expeditions.js';
import { COAST_TRIAL_IDS, COAST_TRIAL_LEVEL, COAST_WARLORD_RUNS, THRONE_OF_EXILES, type CoastWarlordRunId, COAST_TRIAL_CLEAR_RYO } from '../../shared/coast-warlord-trials.js';
import { RELICS_BY_ID, WARLORDS_REGALIA_IDS, ownsRelic } from '../../shared/relics.js';

export const WARLORD_LEVEL = 100;
export const WARLORD_INFAMY = COAST_INFAMY_MAX;
const RECENT_RUNS = 40;
export const coastWarlordKey = (slug: string) => `coast:warlord:${slug}`;

type Stamp = { at: number; runId: string };
type Row = {
    seals: number; stamps: Partial<Record<number, Stamp>>; runs: string[]; trials: Partial<Record<CoastWarlordRunId, Stamp>>;
    /** Recent Throne win run ids, so one run counts once. */
    throneRuns: string[];
    /** Every Throne win, each worth one Regalia pick. */
    throneWins: number;
    /** The Regalia already chosen, in the order taken. */
    regalia: string[];
};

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
        throneRuns: Array.isArray(value.throneRuns) ? value.throneRuns.filter((id): id is string => typeof id === 'string').slice(-RECENT_RUNS) : [],
        // A Throne clear recorded before wins were counted is still one win.
        throneWins: Math.max(trials['throne-of-exiles'] ? 1 : 0, Math.floor(Number(value.throneWins) || 0)),
        regalia: Array.isArray(value.regalia) ? [...new Set(value.regalia.filter((id): id is string => typeof id === 'string' && WARLORDS_REGALIA_IDS.includes(id)))] : [],
    };
}

/** Regalia picks won and not yet spent: never more than the Regalia still to choose. */
const regaliaPicks = (row: Row) => Math.max(0, Math.min(row.throneWins, WARLORDS_REGALIA_IDS.length) - row.regalia.length);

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
 * The trial's ryo is its badge's achievement payment, so the badge is claimed in
 * the same write. A save with unlocks but no claim list gets the list the first
 * sync would give it, plus the badge. A save with neither is never back-paid.
 */
function claimedWithTrialBadge(character: Record<string, unknown>, badge: string): { claimedAchievementRewards?: unknown[] } {
    const claimed = Array.isArray(character.claimedAchievementRewards) ? character.claimedAchievementRewards : null;
    const unlocked = Array.isArray(character.unlockedAchievements) ? character.unlockedAchievements : [];
    const held = claimed ?? (unlocked.length ? unlocked : null);
    return held ? { claimedAchievementRewards: [...new Set([...held, badge])] } : {};
}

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
        // Every Throne win earns a Regalia pick, the first and each one after it.
        const throneWin = def.id === THRONE_OF_EXILES.id && !row.throneRuns.includes(runId);
        const won = throneWin ? { throneRuns: [...row.throneRuns, runId].slice(-RECENT_RUNS), throneWins: row.throneWins + 1 } : {};
        if (row.trials[def.id]) {
            if (throneWin) await kv.set(coastWarlordKey(slug), { ...row, ...won });
            return false;
        }
        await kv.set(coastWarlordKey(slug), { ...row, ...won, trials: { ...row.trials, [def.id]: { at: now, runId } } });
        return true;
    }, { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });
    // The title is written whether or not this was the first clear, so a write that failed once is mended by the next.
    const requestId = titleReceipt(slug, def.id);
    const saved = await mutatePlayerSave(slug, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, requestId);
        if (seen.status === 'replay') return { ok: true as const, write: false, character, value: null };
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The trial title receipt could not be read.' };
        const list = (field: string) => (Array.isArray(character[field]) ? (character[field] as unknown[]).filter((t): t is string => typeof t === 'string') : []);
        const serverTitles = list('serverTitles'), earnedTitles = list('earnedTitles'), coastBadges = list('coastBadges');
        // A trial's badge pays its ryo once: only the write that first adds the badge.
        const pays = def.id !== THRONE_OF_EXILES.id && !coastBadges.includes(def.badge);
        const titled = {
            ...character,
            ...(pays ? { ryo: Math.max(0, Math.floor(Number(character.ryo) || 0)) + COAST_TRIAL_CLEAR_RYO } : {}),
            // The badge is also an achievement, and the achievement sync pays any it has not claimed.
            ...(pays ? claimedWithTrialBadge(character, def.badge) : {}),
            // The trial's achievement (shared/coast-quest-badges.json) is earned by the same write.
            coastBadges: coastBadges.includes(def.badge) ? coastBadges : [...coastBadges, def.badge],
            serverTitles: serverTitles.includes(def.title) ? serverTitles : [...serverTitles, def.title],
            earnedTitles: earnedTitles.includes(def.title) ? earnedTitles : [...earnedTitles, def.title],
        };
        return { ok: true as const, value: null, character: appendSettlementReceipt(titled, seen.receipts, { requestId, fingerprint: requestId, value: { title: def.title }, settledAt: now }) };
    });
    if (!saved.ok && saved.code !== 'save-not-found' && saved.code !== 'character-not-found') throw new Error(`Trial title write failed for ${slug}: ${saved.error}`);
    return { first, title: def.title };
}

const regaliaReceipt = (slug: string, id: string) => `coast-regalia-${createHash('sha256').update(`${id}:${slug}`).digest('hex').slice(0, 40)}`;

export type RegaliaClaim =
    | { ok: true; regalia: string; picks: number; character: Record<string, unknown>; _saveVersion: number }
    | { ok: false; status: number; code: string; error: string };

/**
 * Spend one Throne win on one Warlord's Regalia the player does not own yet.
 * Safe to repeat: the row is locked, the save write carries a receipt, and a
 * Regalia already in the save is recorded on the row and never given twice.
 */
export async function claimWarlordRegalia(slug: string, regaliaId: string, now = Date.now()): Promise<RegaliaClaim> {
    if (!WARLORDS_REGALIA_IDS.includes(regaliaId)) return { ok: false, status: 400, code: 'invalid-regalia', error: 'That Regalia is not known.' };
    return withKvLock(coastWarlordKey(slug), async (): Promise<RegaliaClaim> => {
        const key = coastWarlordKey(slug);
        const expected = await kv.get(key);
        const row = cleanRow(expected);
        if (row.regalia.includes(regaliaId)) return { ok: false, status: 409, code: 'regalia-owned', error: 'You already chose that Regalia.' };
        if (regaliaPicks(row) < 1) return { ok: false, status: 409, code: 'no-regalia-pick', error: 'Win the Throne of Exiles to choose a Regalia.' };
        // Spend the pick in the same transaction as the item. A failed
        // record write must never leave a different choice available.
        const next: Row = { ...row, regalia: [...row.regalia, regaliaId] };
        const atomicProof = { key, expected, value: next };
        const requestId = regaliaReceipt(slug, regaliaId);
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, requestId);
            if (seen.status === 'replay') return { ok: true as const, atomicProof, character, value: null };
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The Regalia receipt could not be read.' };
            // A Regalia the save already holds was given by an earlier attempt: record it, give nothing.
            if (ownsRelic(character, regaliaId)) return { ok: true as const, atomicProof, character, value: null };
            const inventory = Array.isArray(character.inventory) ? character.inventory : [];
            const given = { ...character, inventory: [...inventory, regaliaId] };
            return { ok: true as const, atomicProof, value: null, character: appendSettlementReceipt(given, seen.receipts, { requestId, fingerprint: requestId, value: { regalia: regaliaId }, settledAt: now }) };
        });
        if (!saved.ok) return { ok: false, status: saved.code === 'save-not-found' || saved.code === 'character-not-found' ? 404 : 409, code: 'regalia-not-saved', error: 'The Regalia could not be given. Try again.' };
        return { ok: true, regalia: regaliaId, picks: regaliaPicks(next), character: saved.character, _saveVersion: saved._saveVersion };
    }, { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });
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
    /** Throne wins not yet spent, and each Regalia with whether it is chosen. */
    regalia: { picks: number; choices: Array<{ id: string; name: string; image: string; description: string; taken: boolean }> };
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
    const regalia = {
        picks: regaliaPicks(row),
        choices: WARLORDS_REGALIA_IDS.map((id) => {
            const relic = RELICS_BY_ID.get(id)!;
            return { id, name: relic.name, image: relic.image, description: relic.description, taken: row.regalia.includes(id) };
        }),
    };
    return { seals: row.seals, territories, trialsOpen, trials, rule: { level: WARLORD_LEVEL, infamy: WARLORD_INFAMY }, regalia };
}
