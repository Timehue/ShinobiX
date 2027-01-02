/*
 * Anbu Vault Infiltration — KV storage + server-authoritative settlement.
 *
 * The security core of the raid (docs/hush-infiltration-plan.md §9). Every payout
 * is server-authoritative and follows the repo's hardened patterns:
 *   - the settle takes the SERVER run record (infil:<runId>) and re-checks
 *     completion — never a client "I won";
 *   - the reward roll is a server-supplied random, and BOTH skims are recomputed
 *     inside each pool's failClosed lock from the FRESH balance (the client sends
 *     no amounts, ever);
 *   - the whole drain is wrapped in a deterministic economy journal; its sealed
 *     debit phase lets a failed save credit resume without draining twice;
 *   - combat costs, caches, ryo, and an idempotency receipt are committed in one
 *     player-save write through mutatePlayerSave (the fail-closed save lock, an
 *     exact compare-and-set, and the idle recovery settled into the same write);
 *   - its version bump preserves the autosave contract.
 *
 * Daily-loss ledgers live in their OWN keys (infil-loss:*) — deliberately NOT as
 * new fields on world:territory:* / the village-war record, because
 * normalizeVillageWarRecord rebuilds records from a whitelist and would silently
 * drop an unknown field on the next write. Separate keys = no schema change to
 * shared records and no clobber risk.
 *
 * The supply skim materializes the sector's LAZY accrual first (stored warSupply
 * is usually 0 between collects — accrual derives from lastSupplyAt): inside the
 * territory lock it computes the true collectible via collectTerritorySupply,
 * skims 1% of THAT, and writes back the remainder with the advanced lastSupplyAt —
 * so the owner's later collect sees exactly (total − skim) + new accrual.
 *
 * kv / lock / now are INJECTABLE (default to the real ones) for the shared side:
 * the pools, ledgers, journal, roster and run records. Player saves never go
 * through them — they always commit through mutatePlayerSave on the shared KV,
 * so a test drives those on its in-memory backend (SHINOBIX_QA_MEMORY_KV).
 */
import { isDeepStrictEqual } from 'node:util';
import { readVillageHush } from './village/_hush.js';
import { kv as realKv, type KvLike } from './_storage.js';
import { withKvLock as realWithKvLock, type LockOptions } from './_lock.js';
import { safeName, setSafeRecordValue } from './_utils.js';
import { mutatePlayerSave } from './save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from './save/_projected-write.js';
import { collectTerritorySupply } from './_territory-supply.js';
import { normalizeVillageWarRecord, villageWarKey } from './_war-state.js';
import {
    reserveEconomyTx,
    markEconomyTx,
    completeEconomyTx,
    failEconomyTx,
} from './_economy-tx.js';
import { appendSettlementReceipt, inspectSettlementReceipt, type ServerSettlementReceipt } from './_settlement-receipts.js';
import { pveOutcomeReceiptIdentity } from './pve/_fight-outcome-settlement.js';
import { loadAdminCombatContent } from './_admin-content.js';
import { creditItemStack, heldUnits, itemStackRoom, spendStoredItems } from '../shared/stacked-materials.js';
import { awardClanPoints, MAX_CLAN_POINTS_AWARD, CLAN_POINTS_WEEKLY_CAP, clanPointWeekKey } from './_clan-points.js';
import { meritNum } from './village/_village-merit.js';
import {
    rollRewardPools,
    applySkim,
    cachesForSkim,
    cacheItemIdForPool,
    turnInCaches,
    utcDateKey,
    RAID_RYO_FLOOR,
    raidRyoReward,
    CACHE_STACK_CAP,
    CLAN_CACHES_PER_POINT,
    VILLAGE_TURNIN_MAX_POINTS,
    type WarPool,
    type DailyLossLedger,
} from './_hush-infiltration.js';
import { augmentSaveWithForgedDefs } from './_forged-item-registry.js';
import { recordEconomyTxn } from './_economy.js';
import { hydrateCharacterFromSave } from './pvp/session.js';
import { applySoloPveUsageCosts } from './solo-pve/_settlement.js';
import type { SoloPveSession } from './solo-pve/_session.js';
import {
    applyAiFightOutcomeToCharacter,
    resolveAiFightOutcome,
    sessionHpIsDecreaseOnly,
    sessionIsSpar,
    sessionUsesContinuousVitals,
} from './missions/_ai-fight-outcome.js';

// ─── injectable deps ─────────────────────────────────────────────────────────
/** The shared side's store and lock (see the header): never a player save. */
export type InfilKv = Pick<KvLike, 'get' | 'set' | 'del' | 'compareSet'>;
export type InfilLock = <T>(target: string, fn: () => Promise<T>, options?: LockOptions) => Promise<T>;
export type StoreDeps = { kv?: InfilKv; lock?: InfilLock; now?: () => number };
/** For a writer that touches nothing but the player's own save. */
export type InfilSaveDeps = Pick<StoreDeps, 'now'>;
function resolve(deps: StoreDeps) {
    return {
        kv: deps.kv ?? realKv,
        lock: deps.lock ?? realWithKvLock,
        now: deps.now ?? (() => Date.now()),
    };
}

// ─── key scheme ──────────────────────────────────────────────────────────────
export const infilRunKey = (runId: string) => `infil:${runId}`;
export const infilStartCountKey = (slug: string, dateKey: string) => `infil-start-count:${slug}:${dateKey}`;
export const infilActiveRunKey = (slug: string, sector: number) => `infil-active:${slug}:${sector}`;
export const supplyLedgerKey = (sector: number) => `infil-loss:supply:${sector}`;
export const wrLedgerKey = (villageSlug: string) => `infil-loss:wr:${villageSlug}`;
export const hushSealKey = (villageSlug: string, hushSlug: string, dateKey: string) => `infil-hush-seal:${villageSlug}:${hushSlug}:${dateKey}`;
export const hushLastDefKey = (villageSlug: string) => `infil-hush-last:${villageSlug}`;
const TERRITORY_KEY_PREFIX = 'world:territory:';
const AUDIT_LOG_PREFIX = 'audit:hush-infiltration:';

export const INFIL_RUN_TTL = 60 * 60;              // context outlives the 45-minute combat TTL
export const INFIL_TERMINAL_TTL = 7 * 24 * 60 * 60;
export const INFIL_LEDGER_TTL = 3 * 24 * 60 * 60;  // rollover re-anchors anyway
export const HUSH_SEAL_TTL = 25 * 60 * 60;         // "re-sealed daily" (lazy)
export const HUSH_LAST_DEF_TTL = 30 * 24 * 60 * 60;
export const START_COUNT_TTL = 25 * 60 * 60;

/** KEEP IN SYNC with api/_war-role.ts villageStateKey (module-local there). */
export function villageStateKey(village: string): string {
    return `game:village-state:${villageSlug(village)}`;
}
export function villageSlug(village: string): string {
    return String(village ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function num(v: unknown, fallback = 0): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

// ─── run record ──────────────────────────────────────────────────────────────
/** The authoritative live run binding plus sealed raid context
 *  (target sector/village, which Anbu defends, who raids). All reward parameters
 *  derive from THIS record at settle — never from the client. */
export interface InfilRun {
    runId: string;
    raiderSlug: string;
    sector: number;
    /** the sector's owning village at start (the WR pool the raid drains) */
    targetVillage: string;
    /** which appointed Anbu is defending this run */
    hushSlug: string;
    hushName: string;
    /** sector terrain at start (biome / home-terrain edge, sealed) */
    terrain: string;
    createdAt: number;
    startState?: 'prepared' | 'ready';
    settlement?: {
        settledAt: number;
        response: Record<string, unknown>;
    };
}

export async function readInfilRun(runId: string, deps: StoreDeps = {}): Promise<InfilRun | null> {
    const { kv } = resolve(deps);
    return await kv.get<InfilRun>(infilRunKey(runId));
}

export async function writeInfilRun(run: InfilRun, deps: StoreDeps = {}): Promise<void> {
    const { kv } = resolve(deps);
    await kv.set(infilRunKey(run.runId), run, { ex: run.settlement ? INFIL_TERMINAL_TTL : INFIL_RUN_TTL });
}

export async function deleteInfilRun(runId: string, deps: StoreDeps = {}): Promise<void> {
    const { kv } = resolve(deps);
    await kv.del(infilRunKey(runId));
}

type InfilStartCounter = { count: number; receipts: Record<string, number> };

/** Reserve one daily attempt for a prepared run. The run receipt and counter are
 * one KV value under one lock, so retrying a lost start response cannot consume
 * another attempt. Legacy numeric counters are upgraded in place. */
export async function reserveInfilStartAttempt(
    slug: string,
    runId: string,
    limit: number,
    deps: StoreDeps = {},
): Promise<{ allowed: boolean; replayed: boolean; count: number }> {
    const { kv, lock, now } = resolve(deps);
    const key = infilStartCountKey(slug, utcDateKey(now()));
    return lock(key, async () => {
        const raw = await kv.get<InfilStartCounter | number>(key);
        const current: InfilStartCounter = typeof raw === 'number'
            ? { count: Math.max(0, Math.floor(raw)), receipts: {} }
            : {
                count: Math.max(0, Math.floor(num(raw?.count))),
                receipts: raw?.receipts && typeof raw.receipts === 'object' ? { ...raw.receipts } : {},
            };
        if (Object.prototype.hasOwnProperty.call(current.receipts, runId)) {
            return { allowed: true, replayed: true, count: current.count };
        }
        if (current.count >= Math.max(0, Math.floor(limit))) {
            return { allowed: false, replayed: false, count: current.count };
        }
        const next = {
            count: current.count + 1,
            receipts: { ...current.receipts, [runId]: now() },
        };
        await kv.set(key, next, { ex: START_COUNT_TTL });
        return { allowed: true, replayed: false, count: next.count };
    }, { failClosed: true });
}

// ─── Anbu roster / defender selection / daily seal ───────────────────────────
/** The verified appointed + monthly earned Anbu roster as safeName slugs. */
export async function loadHushAppointees(village: string, deps: StoreDeps = {}): Promise<string[]> {
    const { kv } = resolve(deps);
    return (await readVillageHush(village, undefined, kv)).members.map(safeName);
}

/** Least recent first. Never fielded comes first and ties break in slug order. */
export function hushDefenderOrder(appointees: readonly string[], history: Record<string, unknown>): string[] {
    const last = (slug: string) => Object.prototype.hasOwnProperty.call(history, slug) ? num(history[slug]) : 0;
    return [...appointees].sort().sort((a, b) => last(a) - last(b));
}

/** All forms of village defense share the same rotation. Hold its lock through
 * selection and sealing so two assaults cannot both take the same turn. */
export async function fieldHushDefender<T>(
    village: string,
    appointees: readonly string[],
    field: (slug: string) => Promise<T | null | undefined>,
    deps: StoreDeps = {},
): Promise<{ slug: string; fielded: T } | null> {
    if (!appointees.length) return null;
    const { kv, lock, now } = resolve(deps);
    const key = hushLastDefKey(villageSlug(village));
    return lock(key, async () => {
        const history = (await kv.get<Record<string, number>>(key)) ?? {};
        for (const slug of hushDefenderOrder(appointees, history)) {
            const fielded = await field(slug);
            if (fielded == null) continue;
            const next = { ...history };
            setSafeRecordValue(next, slug, now());
            await kv.set(key, next, { ex: HUSH_LAST_DEF_TTL });
            return { slug, fielded };
        }
        return null;
    }, { failClosed: true, ttlSec: 15, maxAttempts: 7 });
}

export async function pickHushDefender(village: string, appointees: string[], deps: StoreDeps = {}): Promise<string | null> {
    const picked = await fieldHushDefender(village, appointees, async slug => slug, deps);
    return picked?.slug ?? null;
}

export interface HushSnapshot {
    slug: string;
    name: string;
    /** sealed combat-safe character from the canonical PvP hydrator */
    character: Record<string, unknown>;
    sealedAt: number;
}

/** Get today's sealed snapshot of an Anbu, sealing it from their authoritative
 *  save on first use each UTC day ("frozen at appointment + re-sealed daily",
 *  realized lazily — no cron needed). Null if the Anbu has no save. */
export async function getOrSealHushSnapshot(village: string, hushSlug: string, deps: StoreDeps = {}): Promise<HushSnapshot | null> {
    const { kv, now } = resolve(deps);
    const t = now();
    const key = hushSealKey(villageSlug(village), hushSlug, utcDateKey(t));
    const cached = await kv.get<HushSnapshot>(key);
    if (cached && cached.character) return cached;
    const save = await augmentSaveWithForgedDefs(await kv.get<Record<string, unknown>>(`save:${hushSlug}`));
    const char = save?.character as Record<string, unknown> | undefined;
    if (!char || typeof char !== 'object') return null;
    const snapshot: HushSnapshot = {
        slug: hushSlug,
        name: String(char.name ?? hushSlug),
        character: hydrateCharacterFromSave(char, {}, save ?? null, await loadAdminCombatContent()),
        sealedAt: t,
    };
    await kv.set(key, snapshot, { ex: HUSH_SEAL_TTL });
    return snapshot;
}

// ─── settlement (the currency heart) ─────────────────────────────────────────
/** A settle callback's refusal of a receipt that names a different raid. */
const RECEIPT_CONFLICT = 'receipt-conflict';

export type SettleOutcome =
    | {
        ok: true;
        alreadySettled: boolean;
        rolled: { supply: boolean; wr: boolean };
        supplySkim: number;
        wrSkim: number;
        supplyCaches: number;
        wrCaches: number;
        ryo: number;
        /** caches that could not fit under the 9999 stack cap (enemy still lost them) */
        overflowLost: number;
        saveVersion: number;
        character: Record<string, unknown>;
    }
    | { ok: false; error: 'no-save' | 'credit-failed' };

/**
 * Settle a WON run: roll pools, drain each selected pool under its own failClosed
 * lock (fresh-balance recompute + the 50%/day ledger), then mint caches + ryo into
 * the raider's save. A deterministic economy journal remembers the debit phase,
 * while an in-save receipt makes combat costs + reward credit atomic and
 * replayable. A save-write failure can therefore retry without draining either
 * shared pool twice. `roll` is server randomness and is sealed into the journal.
 */
/**
 * The raid's usage costs and its physical consequence (HP, hospital), with the
 * consequence written AT MOST ONCE across this settlement and
 * /api/pve/fight-outcome, as the Combat garrison does
 * (api/_sector-war-garrison-store.ts settleGarrisonFight). Both write it from
 * the same sealed session under different receipts, so the client's generic
 * call used to write it a second time, later: HP went back UP to the raid's end
 * value after the raider had lost HP elsewhere, and a lost raid re-ran its
 * hospital stay. A body that path already wrote is not written again here, and
 * this path stamps that path's receipt so its later call is a replay. Usage
 * costs belong to this path alone. Pure.
 */
function settleRaidBody(
    character: Record<string, unknown>,
    receipts: readonly ServerSettlementReceipt[],
    session: SoloPveSession,
    raiderSlug: string,
    settledAt: number,
): { character: Record<string, unknown>; receipts: ServerSettlementReceipt[] } {
    const outcome = resolveAiFightOutcome(session);
    const body = pveOutcomeReceiptIdentity(session, raiderSlug, outcome);
    const withUsage = applySoloPveUsageCosts(character, session);
    if (inspectSettlementReceipt(character, body.requestId, body.fingerprint).status !== 'fresh') {
        return { character: withUsage, receipts: [...receipts] };
    }
    return {
        // The generic path's rules for this body (applyPveOutcomeWithReceipt), so
        // it does not matter which of the two writes it. HP is decrease-only: the
        // raid stays open while the raider can lose HP elsewhere
        // (sessionHpIsDecreaseOnly). A raid seals no vitals, so there is no late
        // charge to pass; sealing some would need the shared once-only receipt.
        character: applyAiFightOutcomeToCharacter(
            withUsage, outcome, session.player, settledAt,
            sessionUsesContinuousVitals(session), sessionIsSpar(session), sessionHpIsDecreaseOnly(session),
        ),
        receipts: [
            {
                requestId: body.requestId,
                fingerprint: body.fingerprint,
                value: { kind: 'pve-outcome', runId: session.sessionId, outcome, applied: true, replayed: false },
                settledAt,
            },
            ...receipts.filter((entry) => entry.requestId !== body.requestId),
        ],
    };
}

export async function settleInfiltrationWin(
    run: InfilRun,
    roll: number,
    deps: StoreDeps = {},
    session?: SoloPveSession,
): Promise<SettleOutcome> {
    const { kv, lock, now } = resolve(deps);
    const t = now();

    const requestedRoll = rollRewardPools(roll);
    const vSlug = villageSlug(run.targetVillage);
    const txId = `hush-infiltration:${run.runId}`;
    const reserved = await reserveEconomyTx({
        id: txId,
        kind: 'hush-infiltration-raid',
        debitKey: `${TERRITORY_KEY_PREFIX}${run.sector}|${villageWarKey(run.targetVillage)}`,
        creditKey: `save:${run.raiderSlug}`,
        resource: 'war-caches',
        amount: 0,
        meta: { runId: run.runId, sector: run.sector, targetVillage: run.targetVillage, rolled: requestedRoll },
    }, { kv: kv as never });
    const sealedRolled = reserved.meta?.rolled as { supply?: unknown; wr?: unknown } | undefined;
    const rolled = {
        supply: sealedRolled?.supply === true,
        wr: sealedRolled?.wr === true,
    };
    const fingerprint = `${run.raiderSlug}:${run.sector}:${run.targetVillage}:${run.hushSlug}`;
    const receiptId = `hush-infiltration-${run.runId}`.slice(0, 80);

    const meta = reserved.meta ?? {};
    let supplySkim = Math.max(0, Math.floor(num(meta.supplySkim)));
    let wrSkim = Math.max(0, Math.floor(num(meta.wrSkim)));
    const debitApplied = reserved.state === 'debit-applied'
        || reserved.state === 'credit-applied'
        || reserved.state === 'complete'
        || meta.debitApplied === true;
    if (reserved.state === 'needs-reconcile' && meta.debitApplied !== true) {
        return { ok: false, error: 'credit-failed' };
    }

    try {
        // ── Phase 1a (debit): the sector's warSupply, under the territory lock.
        // Materialize the lazy accrual (collectTerritorySupply mirrors the collect
        // endpoint), skim 1% of the true collectible, write back the remainder.
        if (!debitApplied && rolled.supply) {
            const key = `${TERRITORY_KEY_PREFIX}${run.sector}`;
            supplySkim = await lock(key, async () => {
                const fresh = await kv.get<Record<string, unknown>>(key);
                // Ownership flipped mid-run (sector-war capture) → the pool is no
                // longer the enemy's; nothing to skim.
                if (!fresh || String(fresh.ownerVillage ?? '') !== run.targetVillage) return 0;
                const { collected, nextLastSupplyAt } = collectTerritorySupply(fresh, t);
                const ledger = await kv.get<DailyLossLedger>(supplyLedgerKey(run.sector));
                const { skim, ledger: nextLedger } = applySkim(ledger, collected, t);
                if (skim <= 0) return 0;
                const candidate = { ...fresh, warSupply: collected - skim, lastSupplyAt: nextLastSupplyAt, updatedAt: t };
                try {
                    if (!(await kv.compareSet(key, fresh, candidate))) {
                        throw new Error('hush-territory-publication-conflict');
                    }
                } catch (error) {
                    const recovered = await kv.get<unknown>(key).catch(() => null);
                    if (!isDeepStrictEqual(recovered, candidate)) throw error;
                }
                await kv.set(supplyLedgerKey(run.sector), nextLedger, { ex: INFIL_LEDGER_TTL });
                return skim;
            }, { failClosed: true });
        }

        // ── Phase 1b (debit): the village's WR pool, under the village-war lock.
        if (!debitApplied && rolled.wr) {
            const warKey = villageWarKey(run.targetVillage);
            wrSkim = await lock(warKey, async () => {
                const rec = normalizeVillageWarRecord(run.targetVillage, (await kv.get<Record<string, unknown>>(warKey)) ?? undefined);
                const ledger = await kv.get<DailyLossLedger>(wrLedgerKey(vSlug));
                const { skim, ledger: nextLedger } = applySkim(ledger, rec.warResources, t);
                if (skim <= 0) return 0;
                await kv.set(warKey, { ...rec, warResources: rec.warResources - skim });
                await kv.set(wrLedgerKey(vSlug), nextLedger, { ex: INFIL_LEDGER_TTL });
                return skim;
            }, { failClosed: true });
        }

        if (!debitApplied) {
            await markEconomyTx(txId, 'debit-applied', {
                amount: supplySkim + wrSkim,
                meta: { runId: run.runId, sector: run.sector, targetVillage: run.targetVillage, rolled, supplySkim, wrSkim, debitApplied: true },
            }, { kv: kv as never });
        }

        const supplyCaches = cachesForSkim(supplySkim);
        const wrCaches = cachesForSkim(wrSkim);

        // ── Phase 2 (credit): mint caches + ryo together with usage/outcome and
        // the replay receipt in one save write. Keyed by that receipt, and
        // nothing outside the save happens inside it, so a lost compare-and-set
        // re-runs once against the fresh save.
        let overflowLost = 0;
        let saveVersion = 0;
        let character: Record<string, unknown> = {};
        let alreadySettled = false;
        let raidRyo = 0;
        // The sealed Anbu defender's level, from the fight's own session (the
        // raid pays at the lower of the two levels, raidRyoReward).
        const defenderLevel = Number(session?.enemy?.character?.level);
        try {
            const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<{ replayed: boolean; lost: number; ryo: number }>(run.raiderSlug, ({ character: char }) => {
                const inspected = inspectSettlementReceipt(char, receiptId, fingerprint);
                if (inspected.status === 'conflict' || inspected.status === 'invalid') {
                    return { ok: false, status: 409, error: RECEIPT_CONFLICT };
                }
                if (inspected.status === 'replay') {
                    const value = inspected.receipt.value;
                    return {
                        ok: true,
                        write: false,
                        character: char,
                        // A replay answers with the ryo the first settlement paid.
                        value: { replayed: true, lost: Math.max(0, Math.floor(num(value.overflowLost))), ryo: Math.max(0, Math.floor(num(value.ryo, RAID_RYO_FLOOR))) },
                    };
                }
                const ryoGain = raidRyoReward(char.level, defenderLevel);
                const raidBody = session
                    ? settleRaidBody(char, inspected.receipts, session, run.raiderSlug, t)
                    : { character: char, receipts: [...inspected.receipts] };
                const settled = raidBody.character;
                let stacks = settled.itemStacks ?? [];
                let lost = 0;
                const mint = (pool: WarPool, add: number) => {
                    if (add <= 0) return;
                    const itemId = cacheItemIdForPool(pool);
                    const room = Math.max(0, CACHE_STACK_CAP - heldUnits({ itemStacks: stacks }, itemId));
                    const fit = Math.min(add, room, itemStackRoom(stacks, itemId));
                    lost += add - fit;
                    if (fit > 0) stacks = creditItemStack(stacks, itemId, fit);
                };
                mint('warSupply', supplyCaches);
                mint('warResources', wrCaches);
                const credited = {
                    ...settled,
                    itemStacks: stacks,
                    ryo: num(settled.ryo) + ryoGain,
                };
                const nextChar = appendSettlementReceipt(credited, raidBody.receipts, {
                    requestId: receiptId,
                    fingerprint,
                    value: {
                        kind: 'hush-infiltration-win',
                        supplySkim,
                        wrSkim,
                        supplyCaches,
                        wrCaches,
                        ryo: ryoGain,
                        overflowLost: lost,
                    },
                    settledAt: t,
                });
                return { ok: true, character: nextChar, value: { replayed: false, lost, ryo: ryoGain } };
            }));
            if (!out.ok) {
                // Anything but the receipt refusal is a missing save (or a raider
                // name that could never key one).
                const error = out.error === RECEIPT_CONFLICT ? 'receipt-conflict' : 'no-save';
                await markEconomyTx(txId, 'debit-applied', {
                    amount: supplySkim + wrSkim,
                    error,
                    meta: { runId: run.runId, sector: run.sector, targetVillage: run.targetVillage, rolled, supplySkim, wrSkim, debitApplied: true },
                }, { kv: kv as never });
                return { ok: false, error: error === 'no-save' ? 'no-save' : 'credit-failed' };
            }
            alreadySettled = out.value.replayed;
            overflowLost = out.value.lost;
            raidRyo = out.value.ryo;
            saveVersion = num(out._saveVersion);
            character = out.character;
        } catch (creditErr) {
            console.error(`[hush-infiltration] credit interrupted after debit; retry remains safe for ${run.raiderSlug}:`, creditErr);
            await kv.set(`${AUDIT_LOG_PREFIX}LOSS:${run.raiderSlug}:${t}`, {
                ts: t, runId: run.runId, raider: run.raiderSlug, sector: run.sector,
                targetVillage: run.targetVillage, supplySkim, wrSkim,
                error: creditErr instanceof Error ? creditErr.message : String(creditErr),
            }, { ex: 90 * 24 * 60 * 60 }).catch(() => undefined);
            await markEconomyTx(txId, 'debit-applied', {
                amount: supplySkim + wrSkim,
                error: creditErr instanceof Error ? creditErr.message : String(creditErr),
                meta: { runId: run.runId, sector: run.sector, targetVillage: run.targetVillage, rolled, supplySkim, wrSkim, debitApplied: true },
            }, { kv: kv as never }).catch(() => undefined);
            return { ok: false, error: 'credit-failed' };
        }

        await completeEconomyTx(txId, {
            amount: supplySkim + wrSkim,
            meta: { runId: run.runId, sector: run.sector, targetVillage: run.targetVillage, rolled, supplySkim, wrSkim, supplyCaches, wrCaches, overflowLost },
        }, { kv: kv as never });
        await kv.set(`${AUDIT_LOG_PREFIX}${run.raiderSlug}:${t}`, {
            ts: t, runId: run.runId, raider: run.raiderSlug, sector: run.sector,
            targetVillage: run.targetVillage, rolled, supplySkim, wrSkim, ryo: raidRyo,
        }, { ex: 30 * 24 * 60 * 60 }).catch(() => undefined);
        // Economy telemetry (framework I-19): the raid's ryo is a war faucet.
        if (!alreadySettled && raidRyo > 0) {
            void recordEconomyTxn({ txnId: `hush-raid:${run.runId}`, player: run.raiderSlug, currency: 'ryo', delta: raidRyo, source: 'war.hush.raid' });
        }

        return {
            ok: true, alreadySettled, rolled,
            supplySkim, wrSkim, supplyCaches, wrCaches,
            ryo: raidRyo, overflowLost, saveVersion, character,
        };
    } catch (err) {
        // A process that observes a debit-phase failure promotes the durable
        // journal for operator reconciliation. It never guesses whether a failed
        // shared-record write landed.
        await failEconomyTx(txId, err, {}, { kv: kv as never }).catch(() => undefined);
        throw err;
    }
}

export type SettleLossOutcome =
    | { ok: true; alreadySettled: boolean; saveVersion: number; character: Record<string, unknown> }
    | { ok: false; error: 'no-save' | 'receipt-conflict' };

/**
 * Persist terminal HP/hospital state and proven item usage for a failed raid.
 * The receipt rides in the same write, so a lost compare-and-set re-runs once
 * and still applies the cost exactly once.
 */
export async function settleInfiltrationLoss(
    run: InfilRun,
    session: SoloPveSession,
    deps: InfilSaveDeps = {},
): Promise<SettleLossOutcome> {
    const { now } = resolve(deps);
    const receiptId = `hush-infiltration-${run.runId}`.slice(0, 80);
    const fingerprint = `${run.raiderSlug}:${run.sector}:${run.targetVillage}:${run.hushSlug}`;
    const result = await retryOnSaveVersionConflict(() => mutatePlayerSave<{ alreadySettled: boolean }>(run.raiderSlug, ({ character }) => {
        const inspected = inspectSettlementReceipt(character, receiptId, fingerprint);
        if (inspected.status === 'conflict' || inspected.status === 'invalid') {
            return { ok: false, status: 409, error: RECEIPT_CONFLICT };
        }
        if (inspected.status === 'replay') {
            return { ok: true, write: false, character, value: { alreadySettled: true } };
        }
        const settledAt = now();
        const raidBody = settleRaidBody(character, inspected.receipts, session, run.raiderSlug, settledAt);
        return {
            ok: true,
            character: appendSettlementReceipt(raidBody.character, raidBody.receipts, {
                requestId: receiptId,
                fingerprint,
                value: { kind: 'hush-infiltration-loss', outcome: session.outcome ?? 'loss' },
                settledAt,
            }),
            value: { alreadySettled: false },
        };
    }));
    if (!result.ok) {
        return { ok: false, error: result.error === RECEIPT_CONFLICT ? 'receipt-conflict' : 'no-save' };
    }
    return {
        ok: true,
        alreadySettled: result.value.alreadySettled,
        saveVersion: num(result._saveVersion),
        character: result.character,
    };
}

// ─── turn-in (caches → standing points, type-locked) ─────────────────────────
const TURN_IN_REFUSALS = ['not-in-clan', 'nothing-to-turn-in', 'cap-reached', 'balance-changed'] as const;
type TurnInRefusal = typeof TURN_IN_REFUSALS[number];
type TurnInCredit = { dest: 'clan' | 'village'; points: number; consumed: number; remaining: number };

export type TurnInOutcome =
    | { ok: false; error: 'no-save' | TurnInRefusal }
    | ({ ok: true; saveVersion: number; character: Record<string, unknown> } & TurnInCredit);

/**
 * Convert held caches into standing points at the type-locked ratio (docs §8,
 * decision B): War Supply cache → clan points ('clanRaid' source, 2:1), War
 * Resource cache → personal villageMerit (1:1). Points are clamped to the
 * destination's caps FIRST and only that many caches are consumed — a dump can
 * never burn caches for zero credit. All under the save lock, failClosed.
 * Omit count to turn in everything held. An optional displayed balance binds a
 * click to the caches the player saw, including after a compare-and-set retry.
 *
 * A turn-in consumes exactly what it credits from the save it read, and does
 * nothing outside that save before the write, so a lost compare-and-set re-runs
 * once against the fresh save rather than failing the player's click.
 */
export async function turnInCachesForSave(
    params: { playerName: string; cache: WarPool; count?: number; expectedHeld?: number },
    deps: StoreDeps = {},
): Promise<TurnInOutcome> {
    const { kv, now } = resolve(deps);
    const t = now();
    const playerName = safeName(params.playerName);
    const itemId = cacheItemIdForPool(params.cache);
    const refuse = (error: TurnInRefusal) => ({ ok: false as const, status: 409, error });

    const result = await retryOnSaveVersionConflict(() => mutatePlayerSave<TurnInCredit>(playerName, ({ character: char }) => {
        const held = heldUnits(char, itemId);
        if (params.expectedHeld !== undefined && params.expectedHeld !== held) return refuse('balance-changed');
        const want = params.count === undefined ? held : Math.min(params.count, held);
        if (!Number.isSafeInteger(want) || want <= 0) return refuse('nothing-to-turn-in');

        const raw = turnInCaches(params.cache, want);
        if (raw.points <= 0) return refuse('nothing-to-turn-in');

        let nextChar: Record<string, unknown>;
        let points: number;
        let consumed: number;

        if (raw.dest === 'clan') {
            if (!char.clan) return refuse('not-in-clan');
            // Clamp to the award pipe's caps BEFORE consuming caches: per-award 250
            // + the weekly 1000 headroom — never consume more than what credits.
            const weekKey = clanPointWeekKey(new Date(t));
            const currentWeekly = String(char.weeklyClanPointsWeek ?? '') === weekKey
                ? Math.max(0, Math.floor(num(char.weeklyClanPoints))) : 0;
            const headroom = Math.max(0, CLAN_POINTS_WEEKLY_CAP - currentWeekly);
            points = Math.min(raw.points, MAX_CLAN_POINTS_AWARD, headroom);
            if (points <= 0) return refuse('cap-reached');
            consumed = points * CLAN_CACHES_PER_POINT;
            const award = awardClanPoints(char, 'clanRaid', points, { eventId: `infil-turnin:${playerName}:${t}` }, new Date(t));
            if (award.awarded !== points) return refuse('cap-reached');
            nextChar = award.character;
        } else {
            points = Math.min(raw.points, VILLAGE_TURNIN_MAX_POINTS);
            consumed = points; // 1:1
            nextChar = { ...char, villageMerit: meritNum(char.villageMerit) + points };
        }

        const spent = spendStoredItems(char, itemId, consumed);
        if (!spent) return refuse('nothing-to-turn-in');
        return {
            ok: true,
            character: { ...nextChar, ...spent },
            value: { dest: raw.dest, points, consumed, remaining: held - consumed },
            afterCommit: () => kv.set(`${AUDIT_LOG_PREFIX}turnin:${playerName}:${t}`, {
                ts: t, playerName, cache: params.cache, dest: raw.dest, points, consumed,
            }, { ex: 30 * 24 * 60 * 60 }).then(() => undefined, () => undefined),
        };
    }));
    if (!result.ok) {
        // Anything but a turn-in refusal is a missing save (or a name that could
        // never key one).
        const refusal = TURN_IN_REFUSALS.find((error) => error === result.error);
        return { ok: false, error: refusal ?? 'no-save' };
    }
    return { ok: true, ...result.value, saveVersion: num(result._saveVersion), character: result.character };
}
