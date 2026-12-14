/**
 * A coast expedition run (docs/coast-of-exiles-plan.md, section 9).
 *
 *   coast-exp-run:<id>            the run: who is in it, the sealed Infamy and
 *                                 level, where it is, the Spoils, the boons,
 *                                 the fight it holds and, once over, what each
 *                                 member was paid.
 *   coast-exp-active:<slug>       the run a player is in.
 *   coast-exp-days:<slug>:<day>   the runs a player started that UTC day (1 a day,
 *                                 owner ruling 2026-12-06, across every expedition).
 *
 * Everything that decides a payout lives on the run row and is changed only
 * here, under the row's lock. Fights are Tower-engine sessions the server
 * builds and reads (_expedition-fight.ts); the browser reports nothing.
 *
 * The run ends one of four ways: banked at a checkpoint or after the champion
 * (paid), lost in a fight, out of time, or given up (paid nothing). Payment is
 * a save write with a settlement receipt, so a payout tried again pays once.
 */
import { createHash, randomBytes } from 'node:crypto';
import { kv as realKv } from '../_storage.js';
import { withKvLock as realWithKvLock } from '../_lock.js';
import { recordEconomyTxn } from '../_economy.js';
import { safeLogValue } from '../_safe-log.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { recordWarlordClear, recordWarlordTrialClear } from './_warlord.js';
import { COAST_WARLORD_RUNS, isCoastWarlordRun } from '../../shared/coast-warlord-trials.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import type { TowerKv, TowerLock } from '../towers/_tower-store.js';
import { closeCoastExpParty } from './_expedition-party.js';
import { cleanCoastPledge, cleanCoastStanding, type CoastFaction } from '../../shared/coast-factions.js';
import { cleanCoastGoods, type CoastKeptGoodId } from '../../shared/coast-broker-catalog.js';
import {
    COAST_BOONS,
    COAST_CONTINUE_STAGE,
    COAST_EXPEDITION_RUN_ID,
    COAST_EXPEDITION_RUN_MS,
    COAST_EXPEDITION_RUNS_PER_DAY,
    COAST_EXPEDITIONS,
    COAST_FREIGHT_COST,
    COAST_FREIGHT_LOAD_STAGES,
    COAST_FREIGHT_PAYOUT,
    COAST_SECOND_WIND_PCT,
    COAST_SHOP,
    COAST_SHRINE_OFFERS,
    COAST_SHRINE_REVEAL,
    COAST_SHRINE_REVEAL_SPOILS,
    coastRunDurationMs,
    coastBankPayout,
    type CoastBoonId,
    type CoastExpeditionDef,
    type CoastExpeditionRoute,
    type CoastExpeditionStage,
    type CoastFreightResult,
    type CoastFreightWay,
    type CoastInfamyId,
    type CoastShopItemId,
} from '../../shared/coast-expeditions.js';

export const COAST_EXP_ROW_TTL_SEC = 24 * 60 * 60 + COAST_EXPEDITION_RUN_MS / 1_000;
const DAY_ROW_TTL_SEC = 49 * 60 * 60;
const RECENT_REQUESTS = 32;

export type CoastExpeditionMember = { slug: string; displayName: string };

export type CoastExpeditionEnd = 'banked' | 'lost' | 'expired' | 'forfeit';

export type CoastExpeditionRun = {
    id: string;
    expedition: string;
    leader: string;
    members: CoastExpeditionMember[];
    /** The ready room a party run was started from (api/coast/_expedition-party.ts). Absent: a solo run. */
    partyId?: string;
    startedAt: number;
    /** Sealed at entry. Turning Tide makes it sooner. Nothing moves it later. */
    endsAt: number;
    status: 'active' | 'over';
    end?: CoastExpeditionEnd;
    endedAt?: number;
    infamy: number;
    infamyIds: CoastInfamyId[];
    /** The level every enemy of the run fights at, sealed at entry. */
    level: number;
    stage: CoastExpeditionStage;
    route?: CoastExpeditionRoute;
    /** The next fight of the stage, by its place in the stage's list. */
    fightIndex: number;
    /** Unbanked Spoils, shared by the party. */
    spoils: number;
    boons: CoastBoonId[];
    /** The fighter's own school favour, by slug: the offense stat it raises. */
    favours?: Record<string, string>;
    shrine?: { offers: CoastBoonId[]; revealed?: true };
    /** Specialty goods used on this run, by who used them (Cartographer's Seal, Illuminated Page). */
    prep?: Partial<Record<CoastKeptGoodId, string>>;
    shop: Partial<Record<CoastShopItemId, number>>;
    /** Health each member carries, as a percent of their maximum. Absent: full. */
    hpPct: Record<string, number>;
    /** The fight the party is in. Its Tower session has this id. */
    fight?: { id: string; seed: number; startedAt: number; stage: CoastExpeditionStage; foeKey: string };
    /** Foe keys beaten, in order, for the summary. */
    beaten: string[];
    /**
     * Contraband freight (Black Veil, plan 7). `loading` holds the slot while the
     * loader's Tide Coins come off their save; `loaded` once they have. The first
     * checkpoint decides `result`; a delivered load pays its loader once (`paid`).
     */
    freight?: { by: string; cost: number; state: 'loading' | 'loaded'; way?: CoastFreightWay; result?: CoastFreightResult; paid?: { tideCoins: number; at: number } };
    /** What each member was paid, once the run is over and they have been. */
    paid?: Record<string, { tideCoins: number; standing: number; faction: CoastFaction | null; at: number }>;
    /** Only current party advice. No history, free text, or save write. */
    advice?: { decision: string; picks: Array<{ slug: string; option: string }> };
    recentRequests: string[];
};

export type CoastExpeditionDeps = { kv?: TowerKv; lock?: TowerLock; now?: () => number };
export function coastExpDepsOf(deps: CoastExpeditionDeps = {}) {
    return { kv: deps.kv ?? (realKv as TowerKv), lock: deps.lock ?? (realWithKvLock as TowerLock), now: deps.now ?? Date.now };
}

export const coastExpRunKey = (runId: string) => `coast-exp-run:${runId}`;
export const coastExpActiveKey = (slug: string) => `coast-exp-active:${slug}`;
export const coastExpDayKey = (slug: string, day: string) => `coast-exp-days:${slug}:${day}`;
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

async function mustSet(kv: TowerKv, key: string, value: unknown, ex: number): Promise<void> {
    if ((await kv.set(key, value, { ex })) === null) throw new Error(`Coast expedition write rejected: ${key}`);
}

export type CoastExpRefusal = { ok: false; status: number; code: string; error: string };
export const refuse = (status: number, code: string, error: string): CoastExpRefusal => ({ ok: false, status, code, error });

/** An expedition, a Warlord trial or the Throne of Exiles: all three run on this engine. */
export function coastExpeditionDef(run: Pick<CoastExpeditionRun, 'expedition'>): CoastExpeditionDef {
    const def = COAST_EXPEDITIONS[run.expedition] ?? COAST_WARLORD_RUNS[run.expedition];
    if (!def) throw new Error(`Unknown coast expedition: ${run.expedition}`);
    return def;
}

// ─── the day limit ─────────────────────────────────────────────────────────

const dayList = (value: unknown): string[] => Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

export async function coastExpRunsToday(slug: string, deps: CoastExpeditionDeps = {}): Promise<number> {
    const { kv, now } = coastExpDepsOf(deps);
    return dayList(await kv.get(coastExpDayKey(slug, utcDay(now())))).length;
}

/** Count a run against a player's day. A retried start counts once. */
export async function reserveCoastExpDay(slug: string, runId: string, deps: CoastExpeditionDeps = {}): Promise<boolean> {
    const { kv, lock, now } = coastExpDepsOf(deps);
    const key = coastExpDayKey(slug, utcDay(now()));
    return lock(key, async () => {
        const runs = dayList(await kv.get(key));
        if (runs.includes(runId)) return true;
        if (runs.length >= COAST_EXPEDITION_RUNS_PER_DAY) return false;
        await mustSet(kv, key, [...runs, runId], DAY_ROW_TTL_SEC);
        return true;
    }, { failClosed: true });
}

/** Give back a run counted by a party start that did not go through (another member was out of runs). */
export async function releaseCoastExpDay(slug: string, runId: string, countedAt: number, deps: CoastExpeditionDeps = {}): Promise<void> {
    const { kv, lock } = coastExpDepsOf(deps);
    const key = coastExpDayKey(slug, utcDay(countedAt));
    await lock(key, async () => {
        const runs = dayList(await kv.get(key));
        if (runs.includes(runId)) await mustSet(kv, key, runs.filter((id) => id !== runId), DAY_ROW_TTL_SEC);
    }, { failClosed: true });
}

// ─── the run row ───────────────────────────────────────────────────────────

export async function loadCoastExpRun(runId: string, deps: CoastExpeditionDeps = {}): Promise<CoastExpeditionRun | null> {
    if (!COAST_EXPEDITION_RUN_ID.test(runId)) return null;
    return coastExpDepsOf(deps).kv.get<CoastExpeditionRun>(coastExpRunKey(runId));
}

export async function activeCoastExpRunId(slug: string, deps: CoastExpeditionDeps = {}): Promise<string | null> {
    const id = await coastExpDepsOf(deps).kv.get<string>(coastExpActiveKey(slug));
    return typeof id === 'string' && COAST_EXPEDITION_RUN_ID.test(id) ? id : null;
}

/** Change the run under its lock. `edit` returns `run: null` to leave it as it is. */
export async function editCoastExpRun<T>(
    runId: string,
    edit: (run: CoastExpeditionRun) => { run: CoastExpeditionRun | null; value: T },
    deps: CoastExpeditionDeps = {},
): Promise<T | null> {
    const { kv, lock } = coastExpDepsOf(deps);
    const key = coastExpRunKey(runId);
    return lock(key, async () => {
        const run = await kv.get<CoastExpeditionRun>(key);
        if (!run) return null;
        const result = edit(run);
        if (result.run) await mustSet(kv, key, result.run, COAST_EXP_ROW_TTL_SEC);
        return result.value;
    }, { failClosed: true });
}

export const newCoastExpRunId = () => `cexp-${randomBytes(16).toString('hex')}`;

export async function createCoastExpRun(input: {
    runId: string;
    def: CoastExpeditionDef;
    leader: string;
    members: CoastExpeditionMember[];
    infamy: number;
    infamyIds: CoastInfamyId[];
    level: number;
    partyId?: string;
}, deps: CoastExpeditionDeps = {}): Promise<CoastExpeditionRun> {
    const { kv, lock, now: clock } = coastExpDepsOf(deps);
    if (!COAST_EXPEDITION_RUN_ID.test(input.runId)) throw new Error('Invalid coast expedition run id.');
    const run = await lock(coastExpRunKey(input.runId), async () => {
        const existing = await kv.get<CoastExpeditionRun>(coastExpRunKey(input.runId));
        if (existing) return existing;
        const now = clock();
        const created: CoastExpeditionRun = {
            id: input.runId,
            expedition: input.def.id,
            leader: input.leader,
            members: input.members.map((member) => ({ slug: member.slug, displayName: member.displayName })),
            ...(input.partyId ? { partyId: input.partyId } : {}),
            startedAt: now,
            endsAt: now + coastRunDurationMs(input.infamyIds),
            status: 'active',
            infamy: input.infamy,
            infamyIds: [...input.infamyIds],
            level: input.level,
            stage: 'route',
            fightIndex: 0,
            spoils: 0,
            boons: [],
            shop: {},
            hpPct: {},
            beaten: [],
            recentRequests: [],
        };
        await mustSet(kv, coastExpRunKey(created.id), created, COAST_EXP_ROW_TTL_SEC);
        return created;
    }, { failClosed: true });
    for (const member of run.members) await mustSet(kv, coastExpActiveKey(member.slug), run.id, COAST_EXP_ROW_TTL_SEC);
    return run;
}

// ─── what a member may do ──────────────────────────────────────────────────

/** Record a request id on the run. True when it is new. */
function freshRequest(run: CoastExpeditionRun, requestId: string): boolean {
    return !run.recentRequests.includes(requestId);
}
const withRequest = (run: CoastExpeditionRun, requestId: string): CoastExpeditionRun =>
    ({ ...run, recentRequests: [...run.recentRequests, requestId].slice(-RECENT_REQUESTS) });

export const coastExpRunLive = (run: CoastExpeditionRun, now: number) => run.status === 'active' && now < run.endsAt;

/** Boons the shrine shows before "reveal more": one more with an Illuminated Page. */
export const coastShrineBase = (run: Pick<CoastExpeditionRun, 'prep'>) => COAST_SHRINE_OFFERS + (run.prep?.['illuminated-page'] ? 1 : 0);

/** The stage a Cartographer's Seal shows from each checkpoint: the next one with fights. */
export const COAST_SEAL_AHEAD: Readonly<Partial<Record<CoastExpeditionStage, CoastExpeditionStage>>> = { check1: 'act2', check2: 'act3', check3: 'champion' };

/** Where on a run each kept good may still be used. */
const GOOD_STAGES: Readonly<Record<CoastKeptGoodId, readonly CoastExpeditionStage[]>> = {
    // Before the party reaches the shrine.
    'illuminated-page': ['route', 'act1', 'check1', 'detour'],
    // Any time a checkpoint is still ahead.
    'cartographers-seal': ['route', 'act1', 'check1', 'detour', 'shrine', 'act2', 'check2', 'act3', 'check3'],
    // Used at the named forge (api/craft/named.ts), at breeding (api/pet/breeding-start.ts)
    // and on the coast hunt (api/coast/_whistle.ts), never on a run.
    'fate-cord': [],
    'trait-cord': [],
    'tracked-whistle': [],
};

export type CoastExpGoodResult = { ok: true; run: CoastExpeditionRun; used: boolean } | { ok: false; status: number; code: string; error: string };

/**
 * A member uses a kept specialty good on the run. The good leaves their save
 * first, with a receipt keyed to the run and the good, so a retry never takes a
 * second one; then the run records it. Using a good the run already has is a no-op.
 */
export async function useCoastExpGood(runId: string, slug: string, good: CoastKeptGoodId, deps: CoastExpeditionDeps = {}): Promise<CoastExpGoodResult> {
    const { now } = coastExpDepsOf(deps);
    const run = await loadCoastExpRun(runId, deps);
    if (!run || !coastExpRunLive(run, now())) return { ok: false, status: 409, code: 'run-over', error: 'That expedition is over.' };
    if (!run.members.some((member) => member.slug === slug)) return { ok: false, status: 403, code: 'not-member', error: 'You are not in that party.' };
    if (run.prep?.[good]) return { ok: true, run, used: false };
    if (!GOOD_STAGES[good].includes(run.stage)) {
        return { ok: false, status: 409, code: 'wrong-stage', error: good === 'illuminated-page' ? 'The page has to be read before the shrine.'
            : good === 'fate-cord' ? 'The Fate Cord is used at the named forge, not on an expedition.'
                : good === 'trait-cord' ? 'The Trait Cord is used when you start breeding, not on an expedition.' : 'There is no checkpoint left to see past.' };
    }
    const requestId = `coast-good-${createHash('sha256').update(`${run.id}:${good}`).digest('hex').slice(0, 40)}`;
    const fingerprint = `coast-good:${run.id}:${good}`;
    const spent = await mutatePlayerSave(slug, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, fingerprint);
        if (seen.status === 'replay') return { ok: true as const, character, write: false, value: null };
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The goods receipt could not be read.' };
        const kept = cleanCoastGoods(character.coastGoods);
        if (!kept[good]) return { ok: false as const, status: 409, error: 'You do not have one.' };
        // Written as 0, never deleted: the save writer merges object keys, so a dropped key would keep its old count.
        const left = { ...kept, [good]: kept[good]! - 1 };
        return { ok: true as const, value: null, character: appendSettlementReceipt({ ...character, coastGoods: left }, seen.receipts,
            { requestId, fingerprint, value: { runId: run.id, good }, settledAt: now() }) };
    });
    if (!spent.ok) return { ok: false, status: spent.status, code: spent.status === 409 ? 'none-kept' : 'save-failed', error: spent.error };
    const after = await editCoastExpRun(run.id, (current) => current.prep?.[good]
        ? { run: null, value: current }
        : (() => { const next = { ...current, prep: { ...current.prep, [good]: slug } }; return { run: next, value: next }; })(), deps);
    return after ? { ok: true, run: after, used: true } : { ok: false, status: 409, code: 'run-over', error: 'That expedition is over.' };
}

// ─── Contraband freight ────────────────────────────────────────────────────

const freightReceipt = (runId: string, kind: 'load' | 'pay') => `coast-freight-${createHash('sha256').update(`${runId}:${kind}`).digest('hex').slice(0, 40)}`;

export type CoastFreightLoadResult = { ok: true; run: CoastExpeditionRun; loaded: boolean; tideCoins: number | null } | CoastExpRefusal;

/**
 * A member loads the run's one freight slot. The caller has already checked the
 * faction action (pledge, banner, Dojo). The slot is held on the run first, so
 * two members can never both pay; then the Tide Coins come off the loader's
 * save with a receipt, so a retry never charges twice; then the slot is loaded.
 * A failed charge frees the slot again.
 */
export async function loadCoastExpFreight(runId: string, slug: string, deps: CoastExpeditionDeps = {}): Promise<CoastFreightLoadResult> {
    const { now } = coastExpDepsOf(deps);
    const held = await editCoastExpRun<CoastFreightLoadResult | { ok: true; hold: true }>(runId, (run) => {
        if (!coastExpRunLive(run, now())) return { run: null, value: refuse(409, 'run-over', 'That expedition is over.') };
        if (!run.members.some((member) => member.slug === slug)) return { run: null, value: refuse(403, 'not-member', 'You are not in that party.') };
        if (isCoastWarlordRun(run.expedition)) return { run: null, value: refuse(409, 'trial-no-freight', 'No freight is carried on a trial.') };
        if (run.freight && run.freight.by !== slug) return { run: null, value: refuse(409, 'freight-taken', 'The freight slot is already loaded.') };
        if (run.freight?.state === 'loaded') return { run: null, value: { ok: true, run, loaded: false, tideCoins: null } };
        if (!COAST_FREIGHT_LOAD_STAGES.includes(run.stage)) return { run: null, value: refuse(409, 'wrong-stage', 'Freight is loaded before the first checkpoint.') };
        if (run.freight) return { run: null, value: { ok: true, hold: true } };
        return { run: { ...run, freight: { by: slug, cost: COAST_FREIGHT_COST, state: 'loading' } }, value: { ok: true, hold: true } };
    }, deps);
    if (!held) return refuse(409, 'run-over', 'That expedition is over.');
    if (!held.ok || !('hold' in held)) return held;

    const requestId = freightReceipt(runId, 'load');
    const fingerprint = `coast-freight-load:${runId}:${slug}:${COAST_FREIGHT_COST}`;
    const paid = await mutatePlayerSave(slug, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, fingerprint);
        if (seen.status === 'replay') return { ok: true as const, character, write: false, value: null as number | null };
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The freight receipt could not be read.' };
        const coins = Math.max(0, Math.floor(Number(character.tideCoins) || 0));
        if (coins < COAST_FREIGHT_COST) return { ok: false as const, status: 409, error: `Freight costs ${COAST_FREIGHT_COST} Tide Coins.` };
        const balance = coins - COAST_FREIGHT_COST;
        return { ok: true as const, value: balance as number | null, character: appendSettlementReceipt({ ...character, tideCoins: balance }, seen.receipts,
            { requestId, fingerprint, value: { runId, cost: COAST_FREIGHT_COST }, settledAt: now() }) };
    });
    if (!paid.ok) {
        await editCoastExpRun(runId, (run) => run.freight?.by === slug && run.freight.state === 'loading'
            ? { run: (({ freight: _freight, ...rest }) => rest as CoastExpeditionRun)(run), value: null } : { run: null, value: null }, deps);
        return refuse(paid.status === 409 ? 409 : 500, paid.status === 409 ? 'tide-coins' : 'save-failed', paid.error);
    }
    if (paid.value !== null) {
        void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'tideCoins', delta: -COAST_FREIGHT_COST, source: 'coast.freight.stake', balanceAfter: paid.value }, { list: false });
    }
    // Paid for: the slot is loaded even if the run's clock ran out meanwhile, so the charge is never orphaned.
    const after = await editCoastExpRun(runId, (run) => run.freight?.by === slug && run.freight.state === 'loading'
        ? (() => { const next = { ...run, freight: { ...run.freight!, state: 'loaded' as const } }; return { run: next, value: next }; })()
        : { run: null, value: run }, deps);
    return after ? { ok: true, run: after, loaded: true, tideCoins: paid.value } : refuse(409, 'run-over', 'That expedition is over.');
}

/** Pay the loader for delivered freight. Safe to repeat: a receipt on the save and `paid` on the run. */
export async function payCoastExpFreight(run: CoastExpeditionRun, deps: CoastExpeditionDeps = {}): Promise<CoastExpeditionRun> {
    const { now } = coastExpDepsOf(deps);
    const freight = run.freight;
    if (!freight || freight.result !== 'delivered' || freight.paid) return run;
    const requestId = freightReceipt(run.id, 'pay');
    const fingerprint = `coast-freight-pay:${run.id}:${freight.by}:${COAST_FREIGHT_PAYOUT}`;
    const saved = await mutatePlayerSave(freight.by, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, fingerprint);
        if (seen.status === 'replay') return { ok: true as const, character, write: false, value: null as number | null };
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The freight payout receipt could not be read.' };
        const balance = Math.max(0, Math.floor(Number(character.tideCoins) || 0)) + COAST_FREIGHT_PAYOUT;
        return { ok: true as const, value: balance as number | null, character: appendSettlementReceipt({ ...character, tideCoins: balance }, seen.receipts,
            { requestId, fingerprint, value: { runId: run.id, tideCoins: COAST_FREIGHT_PAYOUT }, settledAt: now() }) };
    });
    if (!saved.ok && saved.code !== 'save-not-found' && saved.code !== 'character-not-found') throw new Error(`Coast freight payout failed for ${freight.by}: ${saved.error}`);
    if (saved.ok && saved.value !== null) {
        void recordEconomyTxn({ txnId: requestId, player: freight.by, currency: 'tideCoins', delta: COAST_FREIGHT_PAYOUT, source: 'coast.freight', balanceAfter: saved.value }, { list: false });
    }
    const record = { tideCoins: saved.ok ? COAST_FREIGHT_PAYOUT : 0, at: now() };
    return (await editCoastExpRun(run.id, (current) => !current.freight || current.freight.paid
        ? { run: null, value: current }
        : (() => { const next = { ...current, freight: { ...current.freight!, paid: record } }; return { run: next, value: next }; })(), deps)) ?? run;
}

/** Draw the shrine's offers from the run id, so they are the same every time they are read. */
export function coastShrineOffers(runId: string, count: number): CoastBoonId[] {
    const hash = createHash('sha256').update(`coast-shrine:${runId}`).digest();
    const pool = [...COAST_BOONS.map((boon) => boon.id)];
    const picked: CoastBoonId[] = [];
    for (let index = 0; picked.length < Math.min(count, COAST_BOONS.length); index += 1) {
        const at = hash[index % hash.length]! % pool.length;
        picked.push(pool.splice(at, 1)[0]!);
    }
    return picked;
}

export const coastPartyHurt = (run: Pick<CoastExpeditionRun, 'members' | 'hpPct'>) =>
    run.members.some(member => (run.hpPct[member.slug] ?? 100) < 100);

/** Leave immediate healing out of a healthy party's draw. Append to the
 * original offers when revealing, including runs begun before this rule. */
export function coastNewBlessings(run: CoastExpeditionRun) {
    if (run.shrine?.revealed) return [];
    const hurt = coastPartyHurt(run);
    return coastShrineOffers(run.id, COAST_BOONS.length)
        .filter(id => (hurt || id !== 'second-wind') && !run.shrine?.offers.includes(id))
        .slice(0, run.shrine ? COAST_SHRINE_REVEAL : coastShrineBase(run));
}

export type CoastExpChoice =
    | { kind: 'route'; route: CoastExpeditionRoute; pledge: CoastFaction | null }
    | { kind: 'continue' }
    | { kind: 'reveal' }
    | { kind: 'boon'; boon: CoastBoonId }
    | { kind: 'favour'; slug: string; offense: string }
    | { kind: 'shop'; item: CoastShopItemId }
    | { kind: 'bank' }
    | { kind: 'forfeit' }
    /** `seized` is the server's 1-in-3 roll, made by the caller so this stays pure. Read only for `direct`. */
    | { kind: 'freight'; way: CoastFreightWay; seized: boolean };

/** Freight that is loaded and has not yet passed the first checkpoint. */
export const coastFreightWaiting = (run: Pick<CoastExpeditionRun, 'freight'>) => run.freight?.state === 'loaded' && !run.freight.result;

/**
 * Apply one decision the leader made. Pure: the caller holds the run's lock.
 * Returns the next run, or a refusal. A request id already seen is answered
 * with the run as it is.
 */
export function applyCoastExpChoice(run: CoastExpeditionRun, choice: CoastExpChoice, requestId: string, now: number): { ok: true; run: CoastExpeditionRun; changed: boolean } | CoastExpRefusal {
    if (!freshRequest(run, requestId)) return { ok: true, run, changed: false };
    if (!coastExpRunLive(run, now)) return refuse(409, 'run-over', 'That expedition is over.');
    if (run.fight) return refuse(409, 'in-fight', 'Finish the fight first.');
    const def = coastExpeditionDef(run);
    const next = withRequest(run, requestId);
    const atCheckpoint = run.stage === 'check1' || run.stage === 'check2' || run.stage === 'check3';
    switch (choice.kind) {
        case 'route': {
            if (run.stage !== 'route') return refuse(409, 'wrong-stage', 'The route is already chosen.');
            const route = def.routes[choice.route];
            if (!route) return refuse(400, 'invalid-route', 'That route is not known.');
            if (route.pledge && choice.pledge !== route.pledge) return refuse(403, 'pledge-required', 'Only the pledged know that way.');
            return { ok: true, changed: true, run: { ...next, route: choice.route, stage: 'act1', fightIndex: 0 } };
        }
        case 'freight': {
            if (run.stage !== 'check1') return refuse(409, 'wrong-stage', 'The freight is inspected at the first checkpoint.');
            if (!coastFreightWaiting(run)) return refuse(409, 'no-freight', 'There is no freight waiting at the checkpoint.');
            if (choice.way === 'direct') {
                const result: CoastFreightResult = choice.seized ? 'seized' : 'delivered';
                return { ok: true, changed: true, run: { ...next, freight: { ...run.freight!, way: 'direct', result } } };
            }
            if (choice.way !== 'detour') return refuse(400, 'invalid-way', 'Take the freight through the checkpoint or round it.');
            return { ok: true, changed: true, run: { ...next, freight: { ...run.freight!, way: 'detour' }, stage: 'detour', fightIndex: 0 } };
        }
        case 'continue': {
            if (run.stage === 'check1' && coastFreightWaiting(run)) return refuse(409, 'freight-waiting', 'The freight has to pass the checkpoint first.');
            const to = COAST_CONTINUE_STAGE[run.stage];
            if (!to) return refuse(409, 'wrong-stage', 'There is nowhere to go on to from here.');
            const shrine = to === 'shrine' ? { offers: coastNewBlessings(run) } : run.shrine;
            return { ok: true, changed: true, run: { ...next, stage: to, fightIndex: 0, ...(shrine ? { shrine } : {}) } };
        }
        case 'reveal': {
            if (run.stage !== 'shrine' || !run.shrine) return refuse(409, 'wrong-stage', 'There is no shrine here.');
            if (run.shrine.revealed) return refuse(409, 'revealed', 'The shrine has shown all it will.');
            if (run.spoils < COAST_SHRINE_REVEAL_SPOILS) return refuse(409, 'spoils', `Revealing more costs ${COAST_SHRINE_REVEAL_SPOILS} Spoils.`);
            const extra = coastNewBlessings(run);
            if (!extra.length) return refuse(409, 'revealed', 'The shrine has shown all it will.');
            const offers = [...run.shrine.offers, ...extra];
            return { ok: true, changed: true, run: { ...next, spoils: run.spoils - COAST_SHRINE_REVEAL_SPOILS, shrine: { offers, revealed: true } } };
        }
        case 'boon':
        case 'favour': {
            if (run.stage !== 'shrine' || !run.shrine) return refuse(409, 'wrong-stage', 'There is no shrine here.');
            if (choice.kind === 'boon') {
                if (!run.shrine.offers.includes(choice.boon)) return refuse(400, 'invalid-boon', 'The shrine does not offer that.');
                if (choice.boon === 'second-wind' && !coastPartyHurt(run)) {
                    return refuse(409, 'full-health', 'Everyone is at full health. Choose another blessing.');
                }
                const hpPct = choice.boon === 'second-wind'
                    ? Object.fromEntries(run.members.map((member) => [member.slug, Math.min(100, (run.hpPct[member.slug] ?? 100) + COAST_SECOND_WIND_PCT)]))
                    : run.hpPct;
                return { ok: true, changed: true, run: { ...next, boons: [...run.boons, choice.boon], hpPct, stage: 'act2', fightIndex: 0 } };
            }
            return { ok: true, changed: true, run: { ...next, favours: { ...run.favours, [choice.slug]: choice.offense }, stage: 'act2', fightIndex: 0 } };
        }
        case 'shop': {
            if (!atCheckpoint) return refuse(409, 'wrong-stage', `${def.keeper}'s shop is open at checkpoints.`);
            const item = COAST_SHOP.find((entry) => entry.id === choice.item);
            if (!item) return refuse(400, 'invalid-item', 'That is not for sale.');
            const bought = run.shop[item.id] ?? 0;
            if (bought >= item.perRun) return refuse(409, 'sold-out', `${item.name} is sold out for this run.`);
            if (item.healPct > 0 && !coastPartyHurt(run)) {
                return refuse(409, 'full-health', 'Everyone is at full health. Keep your Spoils.');
            }
            if (run.spoils < item.spoils) return refuse(409, 'spoils', `${item.name} costs ${item.spoils} Spoils.`);
            const hpPct = Object.fromEntries(run.members.map((member) => [member.slug, Math.min(100, (run.hpPct[member.slug] ?? 100) + item.healPct)]));
            return { ok: true, changed: true, run: { ...next, spoils: run.spoils - item.spoils, shop: { ...run.shop, [item.id]: bought + 1 }, hpPct } };
        }
        case 'bank': {
            // A trial's Spoils are for its shop and shrine only: it ends at its boss, or not at all.
            if (isCoastWarlordRun(run.expedition)) return refuse(409, 'trial-no-bank', 'A trial cannot be banked. Beat its boss, or give it up.');
            if (!atCheckpoint) return refuse(409, 'wrong-stage', 'Spoils can be banked only at a checkpoint.');
            if (run.stage === 'check1' && coastFreightWaiting(run)) return refuse(409, 'freight-waiting', 'The freight has to pass the checkpoint first.');
            return { ok: true, changed: true, run: endCoastExpRun(next, 'banked', now) };
        }
        case 'forfeit':
            return { ok: true, changed: true, run: endCoastExpRun(next, 'forfeit', now) };
    }
}

export function endCoastExpRun(run: CoastExpeditionRun, end: CoastExpeditionEnd, now: number): CoastExpeditionRun {
    if (run.status === 'over') return run;
    // Anything not banked is lost: only a banked run keeps its Spoils.
    return { ...run, status: 'over', end, endedAt: now, stage: 'over', ...(end === 'banked' ? {} : { spoils: 0 }) };
}

/** Clear the members' active pointers once a run is over. Safe to repeat. */
export async function releaseCoastExpRun(run: CoastExpeditionRun, deps: CoastExpeditionDeps = {}): Promise<void> {
    const { kv } = coastExpDepsOf(deps);
    for (const member of run.members) {
        const active = await kv.get<string>(coastExpActiveKey(member.slug));
        if (active === run.id) await kv.del(coastExpActiveKey(member.slug));
    }
}

// ─── payment ───────────────────────────────────────────────────────────────

const receiptId = (runId: string, slug: string) => `coast-exp-${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 40)}`;

/**
 * Pay one member of a banked run: Tide Coins, and standing with the faction
 * they are pledged to (none when they have not pledged). Safe to repeat: the
 * save write carries a receipt, and the run records the payment.
 */
export type CoastExpPaid = NonNullable<CoastExpeditionRun['paid']>[string];

export async function payCoastExpMember(run: CoastExpeditionRun, slug: string, deps: CoastExpeditionDeps = {}): Promise<CoastExpPaid | null> {
    const { now } = coastExpDepsOf(deps);
    if (run.status !== 'over' || run.end !== 'banked') return null;
    const already = run.paid?.[slug];
    if (already) return already;
    if (isCoastWarlordRun(run.expedition)) {
        // A trial pays nothing and fills no clan bar. A won one (the only way it ends banked) records the clear and its title.
        // A failed record throws before `paid` is written, so the member stays owed and the next read retries it
        // (finishCoastExpRun keeps the active pointer until every member is paid). The record is repeat-safe.
        if (run.beaten.includes(coastExpeditionDef(run).champion.key)) await recordWarlordTrialClear(slug, run.expedition, run.id, now());
        const none: CoastExpPaid = { tideCoins: 0, standing: 0, faction: null, at: now() };
        await editCoastExpRun(run.id, (current) => current.paid?.[slug] ? { run: null, value: null } : { run: { ...current, paid: { ...current.paid, [slug]: none } }, value: null }, deps);
        return none;
    }
    const { tideCoins, standing } = coastBankPayout(run.spoils);
    const requestId = receiptId(run.id, slug);
    const fingerprint = `coast-exp:${run.id}:${tideCoins}:${standing}`;
    const saved = await mutatePlayerSave(slug, ({ character }) => {
        const seen = inspectSettlementReceipt(character, requestId, fingerprint);
        if (seen.status === 'replay') {
            const value = seen.receipt.value as { faction?: CoastFaction | null };
            return { ok: true as const, character, value: { balance: null as number | null, faction: value?.faction ?? null, level: Number(character.level) || 0 } };
        }
        if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The expedition payout receipt could not be read.' };
        const faction = cleanCoastPledge(character.coastPledge)?.faction ?? null;
        const balance = Math.max(0, Math.floor(Number(character.tideCoins) || 0)) + tideCoins;
        const credited: Record<string, unknown> = { ...character, tideCoins: balance };
        if (faction && standing > 0) {
            const earned = cleanCoastStanding(character.coastStanding);
            credited.coastStanding = { ...earned, [faction]: (earned[faction] ?? 0) + standing };
        }
        return { ok: true as const, value: { balance: balance as number | null, faction, level: Number(character.level) || 0 }, character: appendSettlementReceipt(credited, seen.receipts,
            { requestId, fingerprint, value: { tideCoins, standing, faction }, settledAt: now() }) };
    });
    if (!saved.ok && saved.code !== 'save-not-found' && saved.code !== 'character-not-found') throw new Error(`Coast expedition payout failed for ${slug}: ${saved.error}`);
    const faction = saved.ok ? saved.value.faction : null;
    if (saved.ok && saved.value.balance !== null && tideCoins > 0) {
        void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'tideCoins', delta: tideCoins, source: 'coast.expedition', balanceAfter: saved.value.balance }, { list: false });
    }
    const record: CoastExpPaid = { tideCoins: saved.ok ? tideCoins : 0, standing: saved.ok && faction ? standing : 0, faction, at: now() };
    const championBeaten = saved.ok && run.beaten.includes(coastExpeditionDef(run).champion.key);
    // The Warlord trials' record: a level 100 clear at Infamy 8 earns a Seal and the territory's stamp.
    // It is written before `paid`, and a failure throws, so the member stays owed and the next read
    // retries it; the stamp gates all three trials and must not be lost. It counts a run once (row.runs).
    if (championBeaten) {
        await recordWarlordClear(slug, { runId: run.id, expedition: run.expedition, infamy: run.infamy, runLevel: run.level, playerLevel: saved.value.level, championBeaten: true }, now());
    }
    await editCoastExpRun(run.id, (current) => current.paid?.[slug] ? { run: null, value: null } : { run: { ...current, paid: { ...current.paid, [slug]: record } }, value: null }, deps);
    // A clear that reached the champion and won fills the clan's bars. Never throws; counted once per event id.
    if (championBeaten) await creditClanObjective({ player: slug, activity: 'dungeonClear', eventId: `coast-exp:${run.id}` });
    return record;
}

/** Pay every member a banked run still owes, and free their pointers. Safe to repeat. */
export async function finishCoastExpRun(run: CoastExpeditionRun, deps: CoastExpeditionDeps = {}): Promise<CoastExpeditionRun> {
    if (run.status !== 'over') return run;
    // Delivered freight is paid whatever became of the run after the checkpoint.
    run = await payCoastExpFreight(run, deps);
    // One member's payment failing must not hold the others: each is paid on its own, the paid ones are
    // freed, and a member still owed keeps their pointer so their next read pays them.
    const owed = new Set<string>();
    if (run.end === 'banked') for (const member of run.members) {
        try { await payCoastExpMember(run, member.slug, deps); } catch (error) {
            owed.add(member.slug);
            console.error('[coast/expedition] member not paid yet', safeLogValue(run.id), safeLogValue(member.slug), error instanceof Error ? error.message : String(error));
        }
    }
    await releaseCoastExpRun({ ...run, members: run.members.filter((member) => !owed.has(member.slug)) }, deps);
    // A party run closes its ready room, so every member can form the next one.
    if (run.partyId) await closeCoastExpParty(run.partyId, run.id, deps);
    return (await loadCoastExpRun(run.id, deps)) ?? run;
}
