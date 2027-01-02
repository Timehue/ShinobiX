/*
 * Era engine — contribution counters, milestone evaluation, and the unlock
 * transaction (docs/legacy-system-plan.md §14).
 *
 * State model: definitions are static (api/_era-defs.ts); the KV row
 * `game:era-state` stores only OVERRIDES (admin status/milestone tuning) and
 * unlock records. A metric's contribution total is summed from three kinds of
 * row, fed by the same settle endpoints that feed Legacy tracking: plain
 * `era:contrib:<metric>` counters, the bounded idempotent ledger, and receipt
 * rows with counter shards (see below; the list is in plan §14.3).
 *
 * The credited trigger can land BEFORE the milestones finish: it is recorded
 * once (NX) at `era:trigger:<id>` and honored when the nightly pass finds the
 * milestones complete — the finisher keeps their credit either way.
 * Unlock state preserves first credit; receipt-backed effects retry to completion.
 */
import { kv, type KvCasOp } from './_storage.js';
import { withKvLock } from './_lock.js';
import { announce, addHallEntry, ANNOUNCEMENTS_KEY, type Announcement } from './_announce.js';
import { legacyEnabled } from './_legacy-track.js';
import { mutatePlayerSave } from './save/_mutate-player-save.js';
import {
    ERA_DEFS, ERA_BY_ID, ERA_METRICS,
    type EraDef, type EraMetric, type EraStatus, type EraTriggerKind,
} from './_era-defs.js';

export const ERA_STATE_KEY = 'game:era-state';
const contribKey = (m: EraMetric) => `era:contrib:${m}`;
const idempotentContribKey = (m: EraMetric) => `era:contrib-idempotent:${m}`;
// These sources already have permanent settlement identities and do not own
// a cross-row acknowledgement saga. An unacknowledged bounded pending list
// would otherwise stop discoveries before Era V's 400-encounter requirement.
const RECEIPT_BACKED_METRICS = new Set<EraMetric>(['legaciesAwakened', 'discoveries', 'warBattles']);

/*
 * Receipt-backed contributions (docs/SHARED_HASH_ROW_SPLIT_PLAN.md §5).
 *
 * They used to be one hash row per metric, `era:contrib-receipts:<metric>`,
 * with one field per settlement. That row never shrank, and Postgres rewrites
 * a jsonb row whole on every write, so each new receipt rewrote every earlier
 * one: the WAL grew with the square of the receipt count.
 *
 * Now each settlement is its own small row, `era:receipt:<metric>:<id>`, and
 * the total lives in 16 counter rows, `era:contrib-sum:<metric>:<shard>`. One
 * transaction (kv.compareSetMany) creates the receipt and adds to its shard,
 * so exactly-once holds with no crash window: a receipt row exists exactly
 * when its amount was counted. Each write touches two small rows and the cost
 * no longer grows. The shards make it rare for two concurrent settlements to
 * meet on one counter row; when they do, the refused one retries.
 *
 * Receipt rows expire after 30 days. A retry only has to find its receipt for
 * as long as the settlement can still be retried. Wanderer encounters, war
 * battles and trials settle within minutes to days, and expired rows are
 * purged (kv_delete_expired, pg_cron).
 *
 * The old hash is still read, so any total it holds keeps counting, and an id
 * it already holds is never counted twice. Production held no such rows on
 * 2026-10-13. A store without multi-key transactions (the Supabase REST
 * fallback) keeps writing the old hash.
 */
const legacyReceiptHashKey = (m: EraMetric) => `era:contrib-receipts:${m}`;
const receiptKey = (m: EraMetric, receiptId: string) => `era:receipt:${m}:${receiptId}`;
const receiptSumKey = (m: EraMetric, shard: number) => `era:contrib-sum:${m}:${shard}`;
export const ERA_RECEIPT_SHARDS = 16;
export const ERA_RECEIPT_TTL_SECONDS = 30 * 24 * 60 * 60;
/*
 * On Postgres, a refused write means another settlement committed to the same
 * counter row first: each statement waits for a competing writer to finish,
 * then re-checks. Every settlement commits at most once, so a writer racing
 * N-1 others on one counter row needs at most N attempts. Eight attempts
 * cover eight simultaneous settlements on one row (the pg-integration suite
 * races exactly that), and the 16 rows spread them out.
 */
export const ERA_RECEIPT_WRITE_ATTEMPTS = 8;
const receiptSumKeys = (m: EraMetric) => Array.from({ length: ERA_RECEIPT_SHARDS }, (_, shard) => receiptSumKey(m, shard));

/** FNV-1a, so the same receipt id always lands on the same counter row. */
export function eraReceiptShard(receiptId: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < receiptId.length; i++) {
        hash ^= receiptId.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0) % ERA_RECEIPT_SHARDS;
}

/** A counter row's total. Absent is 0; anything else must be a non-negative safe integer. */
function parseReceiptSum(value: unknown): number {
    if (value === null || value === undefined) return 0;
    const total = Number(value);
    if (typeof value !== 'number' || !Number.isSafeInteger(total) || total < 0) {
        throw new Error('era-receipt-sum-corrupt');
    }
    return total;
}

/** Sum of the old one-row receipt hash, read the way the old code read it. */
function legacyReceiptTotal(value: unknown): number {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;
    return Object.values(value as Record<string, unknown>).reduce<number>(
        (sum, amount) => sum + Math.max(0, Math.floor(Number(amount) || 0)),
        0,
    );
}

const receiptRetryDelay = (attempt: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, 5 + Math.floor(Math.random() * 20 * (attempt + 1))));

async function receiptOperations(metric: EraMetric, receiptId: string, amount: number): Promise<KvCasOp[]> {
    const receipt = receiptKey(metric, receiptId);
    if (await kv.get(receipt) !== null) return [];
    const sum = receiptSumKey(metric, eraReceiptShard(receiptId));
    const current = await kv.get<unknown>(sum);
    return [
        { op: 'cas', key: receipt, expected: null, value: amount, ex: ERA_RECEIPT_TTL_SECONDS },
        { op: 'cas', key: sum, expected: current ?? null, value: parseReceiptSum(current) + amount },
    ];
}

/** For a fresh discovery settled in the same transaction as its player save. */
export async function eraDiscoveryOperations(playerName: string, receiptId: string): Promise<KvCasOp[]> {
    if (!legacyEnabled()) return [];
    const id = `discovery:${playerName}:${receiptId}`.trim().slice(0, 200);
    const old = await kv.get<unknown>(legacyReceiptHashKey('discoveries'));
    if (old && typeof old === 'object' && !Array.isArray(old) && Object.prototype.hasOwnProperty.call(old, id)) return [];
    return receiptOperations('discoveries', id, 1);
}

/**
 * Count `amount` for `receiptId` exactly once. Returns true once the receipt
 * is counted, whether by this call or an earlier one. Throws if the
 * contribution could not be confirmed, so the caller keeps the settlement
 * retryable.
 */
async function addReceiptContribution(metric: EraMetric, receiptId: string, amount: number): Promise<boolean> {
    const legacy = await kv.get<unknown>(legacyReceiptHashKey(metric));
    if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)
        && Object.prototype.hasOwnProperty.call(legacy, receiptId)) return true;
    if (typeof kv.compareSetMany !== 'function') {
        await kv.hset(legacyReceiptHashKey(metric), { [receiptId]: amount });
        return true;
    }
    const receipt = receiptKey(metric, receiptId);
    for (let attempt = 0; attempt < ERA_RECEIPT_WRITE_ATTEMPTS; attempt++) {
        if (attempt > 0) await receiptRetryDelay(attempt);
        const ops = await receiptOperations(metric, receiptId, amount);
        if (!ops.length || await kv.compareSetMany(ops)) return true;
        // Refused: either this receipt landed meanwhile (the next check
        // returns true) or another settlement moved the counter (try again).
    }
    if (await kv.get(receipt) !== null) return true;
    throw new Error('era-receipt-contended');
}
const triggerKey = (id: string) => `era:trigger:${id}`;

type IdempotentEraContributionState = {
    version: 1;
    compactedTotal: number;
    pending: Array<{ version: 1; receiptId: string; amount: number; appliedAt: number }>;
    settled: Array<{
        version: 1;
        receiptId: string;
        amount: number;
        appliedAt: number;
        acknowledgedAt: number;
    }>;
};

const MAX_PENDING_IDEMPOTENT_CONTRIBUTIONS = 256;
const MAX_SETTLED_IDEMPOTENT_CONTRIBUTIONS = 256;

function parseIdempotentContributions(value: unknown): IdempotentEraContributionState {
    if (value === null || value === undefined) {
        return { version: 1, compactedTotal: 0, pending: [], settled: [] };
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('era-idempotent-contribution-corrupt');
    }
    const raw = value as Record<string, unknown>;
    const compactedTotal = Number(raw.compactedTotal);
    const pending = Array.isArray(raw.pending) ? raw.pending : [];
    const settled = Array.isArray(raw.settled) ? raw.settled : [];
    const validPending = pending.every((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
        && (entry as Record<string, unknown>).version === 1
        && typeof (entry as Record<string, unknown>).receiptId === 'string'
        && Boolean((entry as Record<string, unknown>).receiptId)
        && Number.isSafeInteger(Number((entry as Record<string, unknown>).amount))
        && Number((entry as Record<string, unknown>).amount) > 0
        && Number((entry as Record<string, unknown>).appliedAt) > 0);
    const validSettled = settled.every((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
        && (entry as Record<string, unknown>).version === 1
        && typeof (entry as Record<string, unknown>).receiptId === 'string'
        && Boolean((entry as Record<string, unknown>).receiptId)
        && Number.isSafeInteger(Number((entry as Record<string, unknown>).amount))
        && Number((entry as Record<string, unknown>).amount) > 0
        && Number((entry as Record<string, unknown>).appliedAt) > 0
        && Number((entry as Record<string, unknown>).acknowledgedAt) > 0);
    if (raw.version !== 1 || !Number.isSafeInteger(compactedTotal) || compactedTotal < 0
        || pending.length > MAX_PENDING_IDEMPOTENT_CONTRIBUTIONS
        || settled.length > MAX_SETTLED_IDEMPOTENT_CONTRIBUTIONS
        || !validPending || !validSettled) {
        throw new Error('era-idempotent-contribution-corrupt');
    }
    const parsed: IdempotentEraContributionState = {
        version: 1,
        compactedTotal,
        pending: pending.map((entry) => ({
            version: 1,
            receiptId: String((entry as Record<string, unknown>).receiptId),
            amount: Number((entry as Record<string, unknown>).amount),
            appliedAt: Number((entry as Record<string, unknown>).appliedAt),
        })),
        settled: settled.map((entry) => ({
            version: 1,
            receiptId: String((entry as Record<string, unknown>).receiptId),
            amount: Number((entry as Record<string, unknown>).amount),
            appliedAt: Number((entry as Record<string, unknown>).appliedAt),
            acknowledgedAt: Number((entry as Record<string, unknown>).acknowledgedAt),
        })),
    };
    const ids = [...parsed.pending, ...parsed.settled].map((entry) => entry.receiptId);
    if (new Set(ids).size !== ids.length) throw new Error('era-idempotent-contribution-corrupt');
    return parsed;
}

export type EraOverride = {
    status?: EraStatus;
    /** Admin-tuned milestone requirements: metric -> new required value. */
    milestoneOverrides?: Partial<Record<EraMetric, number>>;
    unlockedBy?: string | null;
    unlockedVillage?: string | null;
    unlockedAt?: number;
};

export type EraState = { overrides: Record<string, EraOverride> };

export type EraTriggerRecord = { player: string; village?: string; ts: number };

export async function getEraState(): Promise<EraState> {
    const raw = await kv.get<EraState>(ERA_STATE_KEY);
    if (raw === null || raw === undefined) return { overrides: {} };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.overrides
        || typeof raw.overrides !== 'object' || Array.isArray(raw.overrides)) throw new Error('Invalid era state.');
    for (const override of Object.values(raw.overrides)) {
        if (!override || typeof override !== 'object' || Array.isArray(override)
            || (override.status !== undefined && !['locked', 'admin_available', 'milestone_active', 'unlocked'].includes(override.status))
            || (override.milestoneOverrides !== undefined && (!override.milestoneOverrides || typeof override.milestoneOverrides !== 'object'
                || Array.isArray(override.milestoneOverrides) || Object.values(override.milestoneOverrides).some(value => !Number.isFinite(value) || value < 0)))) {
            throw new Error('Invalid era override.');
        }
    }
    return raw;
}

export async function readEraContributions(): Promise<Record<EraMetric, number>> {
    const keys = ERA_METRICS.flatMap(metric => [
        contribKey(metric), idempotentContribKey(metric),
        ...(RECEIPT_BACKED_METRICS.has(metric) ? [legacyReceiptHashKey(metric), ...receiptSumKeys(metric)] : []),
    ]);
    // All counters/receipts are uncached authority keys. Read the independent
    // rows together instead of serializing independent database round trips.
    const values = await kv.mget<unknown[]>(...keys);
    const rows = new Map(keys.map((key, index) => [key, values[index]]));
    const out = {} as Record<EraMetric, number>;
    for (const m of ERA_METRICS) {
        const raw = Math.max(0, Math.floor(Number(rows.get(contribKey(m))) || 0));
        // Receipt-backed contributions: the counter shards that each receipt
        // row was added to in the same transaction, plus whatever the retired
        // one-row receipt hash still holds.
        const receipted = RECEIPT_BACKED_METRICS.has(m)
            ? legacyReceiptTotal(rows.get(legacyReceiptHashKey(m)))
                + receiptSumKeys(m).reduce((sum, key) => sum + parseReceiptSum(rows.get(key)), 0)
            : 0;
        const exact = parseIdempotentContributions(rows.get(idempotentContribKey(m)));
        out[m] = raw + receipted + exact.compactedTotal
            + exact.pending.reduce((sum, entry) => sum + entry.amount, 0);
    }
    return out;
}

/** The highest-numbered era currently unlocked — the world's active chapter.
 *  Used to stamp `eraBorn` on a legacy at accept, pinning the accomplishment to
 *  the timeline. Reads the same state + overrides the roster/cron use, so it
 *  can't drift. Failed authority reads remain retryable instead of permanently
 *  stamping a Legacy with a guessed historical era. */
export async function currentEraNumber(): Promise<number> {
    const state = await getEraState();
    let highest = 1;
    for (const def of ERA_DEFS) {
        if (effectiveStatus(def, state.overrides[def.id]) === 'unlocked' && def.number > highest) {
            highest = def.number;
        }
    }
    return highest;
}

/** Fire-and-forget global contribution bump from settle endpoints. */
export async function bumpEraContribution(metric: EraMetric, n = 1): Promise<void> {
    if (!legacyEnabled() || n <= 0) return;
    try {
        for (let i = 0; i < n; i++) await kv.incr(contribKey(metric));
    } catch (err) {
        console.error(`[era] contribution bump failed (${metric}):`, err instanceof Error ? err.message : err);
    }
}

/** Exact-once contribution for a durable server settlement. For the
 * receipt-backed metrics, the receipt row and its counter are one transaction
 * (see addReceiptContribution); unlike NX-then-INCR there is no crash window
 * that can either lose or double-count the contribution. */
export async function bumpEraContributionOnce(
    metric: EraMetric,
    receiptId: string,
    n = 1,
): Promise<boolean> {
    if (!legacyEnabled() || n <= 0) return true;
    const id = receiptId.trim().slice(0, 200);
    if (!id) return false;
    if (!RECEIPT_BACKED_METRICS.has(metric)) {
        const key = idempotentContribKey(metric);
        return withKvLock(key, async () => {
            const expected = await kv.get<unknown>(key);
            const state = parseIdempotentContributions(expected);
            if ([...state.pending, ...state.settled].some((entry) => entry.receiptId === id)) return false;
            if (state.pending.length >= MAX_PENDING_IDEMPOTENT_CONTRIBUTIONS) {
                throw new Error('era-idempotent-contribution-pending-overflow');
            }
            const next: IdempotentEraContributionState = {
                ...state,
                pending: [...state.pending, { version: 1, receiptId: id, amount: n, appliedAt: Date.now() }],
            };
            let writeError: unknown;
            let swapped = false;
            try {
                swapped = await kv.compareSet(key, expected ?? null, next);
            } catch (error) {
                writeError = error;
            }
            const readback = parseIdempotentContributions(await kv.get(key));
            if (swapped || [...readback.pending, ...readback.settled].some((entry) => entry.receiptId === id)) return true;
            if (writeError) throw writeError;
            throw new Error('era-idempotent-contribution-write-conflict');
        }, { failClosed: true });
    }
    try {
        return await addReceiptContribution(metric, id, Math.max(1, Math.floor(n)));
    } catch (err) {
        console.error(`[era] receipt contribution failed (${metric}):`, err instanceof Error ? err.message : err);
        return false;
    }
}

/** The same road wanderer can be resolved independently by several players. */
export async function bumpEraDiscoveryContribution(playerName: string, receiptId: string): Promise<boolean> {
    return bumpEraContributionOnce('discoveries', `discovery:${playerName}:${receiptId}`);
}

/** Compact a cross-row contribution only after its owning save receipt lands. */
export async function acknowledgeEraContribution(metric: EraMetric, receiptId: string): Promise<void> {
    if (!legacyEnabled() || RECEIPT_BACKED_METRICS.has(metric)) return;
    const key = idempotentContribKey(metric);
    await withKvLock(key, async () => {
        const expected = await kv.get<unknown>(key);
        const state = parseIdempotentContributions(expected);
        const receipt = state.pending.find((entry) => entry.receiptId === receiptId);
        if (!receipt) return;
        const next: IdempotentEraContributionState = {
            version: 1,
            compactedTotal: state.compactedTotal + receipt.amount,
            pending: state.pending.filter((entry) => entry.receiptId !== receiptId),
            settled: [{ ...receipt, acknowledgedAt: Date.now() }, ...state.settled]
                .slice(0, MAX_SETTLED_IDEMPOTENT_CONTRIBUTIONS),
        };
        const swapped = await kv.compareSet(key, expected ?? null, next);
        if (swapped) return;
        const readback = parseIdempotentContributions(await kv.get(key));
        if (readback.settled.some((entry) => entry.receiptId === receiptId)) return;
        throw new Error('era-idempotent-contribution-ack-conflict');
    }, { failClosed: true });
}

// ─── Pure helpers (unit-tested in _era.test.ts) ─────────────────────────────

export function effectiveStatus(def: EraDef, override?: EraOverride): EraStatus {
    return override?.status ?? def.initialStatus;
}

export function effectiveRequired(def: EraDef, metric: EraMetric, override?: EraOverride): number {
    const o = Number(override?.milestoneOverrides?.[metric]);
    const base = def.milestones.find((m) => m.metric === metric)?.required ?? 0;
    return Number.isFinite(o) && o >= 0 ? o : base;
}

export function eraMilestonesMet(
    def: EraDef,
    counters: Partial<Record<EraMetric, number>>,
    override?: EraOverride,
): boolean {
    return def.milestones.every((m) => (counters[m.metric] ?? 0) >= effectiveRequired(def, m.metric, override));
}

export type EraView = {
    id: string; number: number; name: string; description: string; lore: string; banner: string;
    chronicle: string[];
    status: EraStatus;
    milestones: Array<{ metric: EraMetric; label: string; required: number; current: number; done: boolean }>;
    trigger: { label: string; fired: boolean; firedBy?: string; firedByVillage?: string } | null;
    unlockedBy: string | null;
    unlockedVillage: string | null;
    unlockedAt: number | null;
};

export function buildEraViews(
    state: EraState,
    counters: Partial<Record<EraMetric, number>>,
    triggers: Record<string, EraTriggerRecord | null>,
): EraView[] {
    return ERA_DEFS.map((def) => {
        const override = state.overrides[def.id];
        const status = effectiveStatus(def, override);
        const trigRec = triggers[def.id] ?? null;
        return {
            id: def.id, number: def.number, name: def.name,
            description: def.description, lore: def.lore, banner: def.banner,
            chronicle: def.chronicle,
            status,
            milestones: def.milestones.map((m) => {
                const required = effectiveRequired(def, m.metric, override);
                const current = Math.min(counters[m.metric] ?? 0, required);
                return { metric: m.metric, label: m.label, required, current, done: current >= required };
            }),
            trigger: def.trigger
                ? { label: def.trigger.label, fired: !!trigRec, ...(trigRec ? { firedBy: trigRec.player, ...(trigRec.village ? { firedByVillage: trigRec.village } : {}) } : {}) }
                : null,
            unlockedBy: override?.unlockedBy ?? null,
            unlockedVillage: override?.unlockedVillage ?? null,
            // Launch eras (I–IV) carry no runtime unlock record; fall back to
            // their authored historical timestamp so each has a distinct
            // "Legends of this Age" window (a live override still wins).
            unlockedAt: override?.unlockedAt ?? def.unlockedAt ?? null,
        };
    });
}

export async function getEraViews(): Promise<EraView[]> {
    const triggeredDefs = ERA_DEFS.filter(def => def.trigger);
    const [state, counters, triggerRows] = await Promise.all([
        getEraState(), readEraContributions(),
        triggeredDefs.length ? kv.mget<EraTriggerRecord[]>(...triggeredDefs.map(def => triggerKey(def.id))) : [],
    ]);
    const triggers: Record<string, EraTriggerRecord | null> = {};
    triggeredDefs.forEach((def, index) => { triggers[def.id] = triggerRows[index] ?? null; });
    return buildEraViews(state, counters, triggers);
}

// ─── Trigger + unlock transaction ───────────────────────────────────────────

/**
 * Record a credited final trigger (first caller wins, NX). Then attempt the
 * unlock immediately — if milestones are already met the finisher sees their
 * era open in real time; otherwise the record waits for the nightly pass.
 */
export async function recordEraTrigger(
    kind: EraTriggerKind,
    credited: { player: string; village?: string },
): Promise<boolean> {
    if (!legacyEnabled()) return true;
    try {
        const state = await getEraState();
        for (const def of ERA_DEFS) {
            if (def.trigger?.kind !== kind) continue;
            // Only bank a trigger while the era is actually running its
            // milestone phase — a locked / admin_available / already-unlocked
            // era must not claim its once-ever finisher (verification finding).
            if (effectiveStatus(def, state.overrides[def.id]) !== 'milestone_active') continue;
            const claimed = await kv.set(triggerKey(def.id), { player: credited.player, village: credited.village, ts: Date.now() } satisfies EraTriggerRecord, { nx: true });
            if (claimed !== 'OK' && !(await kv.get<EraTriggerRecord>(triggerKey(def.id)))) throw new Error('Era trigger was not committed.');
            await checkEraUnlocks();
        }
        return true;
    } catch (err) {
        console.error('[era] trigger record failed:', err instanceof Error ? err.message : err);
        return false;
    }
}

/**
 * Evaluate every milestone_active era and unlock the ones that are complete
 * (milestones met + trigger fired when required). Exactly-once per era via
 * the NX marker; safe to call from the cron pass, trigger hooks, and admin.
 */
export async function checkEraUnlocks(): Promise<string[]> {
    return (await evaluateEraUnlocks(false)).unlocked;
}

/** Daily completion requires durable effects receipts as well as a finished
 * scan. Trigger/admin callers retain their existing best-effort array result
 * and read path; an unlock transition alone never proves its effects landed. */
async function evaluateEraUnlocks(verifyEffects: boolean): Promise<{ unlocked: string[]; complete: boolean }> {
    if (!legacyEnabled()) return { unlocked: [], complete: true };
    const unlocked: string[] = [];
    let complete = true;
    try {
        const [state, counters] = await Promise.all([getEraState(), readEraContributions()]);
        for (const def of ERA_DEFS) {
            const override = state.overrides[def.id];
            if (effectiveStatus(def, override) !== 'milestone_active') continue;
            if (!eraMilestonesMet(def, counters, override)) continue;
            let credited: EraTriggerRecord | null = null;
            if (def.trigger) {
                credited = await kv.get<EraTriggerRecord>(triggerKey(def.id));
                if (!credited) continue; // waiting on the finisher
            }
            const did = await unlockEra(def, credited, 'milestone');
            if (did) unlocked.push(def.id);
            if (verifyEffects && isGatedEra(def) && !(await kv.get(effectsDoneKey(def.id)))) complete = false;
        }
        // Recovery sweep: finish side effects for any gated era that is
        // unlocked but whose effects didn't complete (e.g. a crash between the
        // state flip and the announcement). Idempotent — no-op once done.
        for (const def of ERA_DEFS) {
            if (!isGatedEra(def)) continue;
            if (effectiveStatus(def, state.overrides[def.id]) !== 'unlocked') continue;
            if (await kv.get(effectsDoneKey(def.id))) continue;
            await completeEraEffects(def);
            // false can mean a concurrent caller already finished, or an
            // unconfirmed effect/title write. The receipt distinguishes them.
            if (verifyEffects && !(await kv.get(effectsDoneKey(def.id)))) complete = false;
        }
    } catch (err) {
        complete = false;
        console.error('[era] unlock check failed:', err instanceof Error ? err.message : err);
    }
    return { unlocked, complete };
}

const effectsDoneKey = (id: string) => `era:effects-done:${id}`;
const announcedNxKey = (id: string) => `era:announced:${id}`;

/** Only eras with milestones or a credited trigger emit world-history side
 *  effects. Launch eras (I–IV: no milestones, no trigger, initialStatus
 *  'unlocked') are history that already happened — force-unlocking them must
 *  never broadcast breaking mythic news (verification finding). */
function isGatedEra(def: EraDef): boolean {
    return def.milestones.length > 0 || !!def.trigger;
}

export class EraStatusChanged extends Error {
    constructor() { super('The Era status changed. Refresh and review it again.'); }
}

/**
 * Flip an era to unlocked and drive its once-ever side effects to completion.
 * The STATE flip is idempotent and PRESERVES existing credit (an admin cycling
 * the status can't overwrite unlockedBy/At). The side effects
 * (announce/hall/title) are each individually idempotent and driven by a
 * separate `era:effects-done:<id>` marker — so a crash after the flip is fully
 * recovered by ANY later call (the nightly pass sweeps unlocked-but-incomplete
 * eras), closing the "stranded announcement" window. Returns true when this
 * call performed the state transition.
 */
export async function unlockEra(
    def: EraDef,
    credited: EraTriggerRecord | null,
    _source: 'milestone' | 'admin',
    expectedStatus?: unknown,
): Promise<boolean> {
    const now = Date.now();
    let transitioned = false;
    await withKvLock(ERA_STATE_KEY, async () => {
        const state = await getEraState();
        const override = state.overrides[def.id];
        if (expectedStatus !== undefined && expectedStatus !== effectiveStatus(def, override)) throw new EraStatusChanged();
        // Guard on EFFECTIVE status: a launch-unlocked era (I–IV) has no
        // override but is already 'unlocked', so force-unlocking it is a no-op.
        if (effectiveStatus(def, override) === 'unlocked') return;
        state.overrides[def.id] = {
            ...override,
            status: 'unlocked',
            // Preserve any credit already recorded; only fill it in on the
            // genuine first unlock.
            unlockedBy: override?.unlockedBy ?? credited?.player ?? null,
            unlockedVillage: override?.unlockedVillage ?? credited?.village ?? null,
            unlockedAt: override?.unlockedAt ?? now,
        };
        if (await kv.set(ERA_STATE_KEY, state) !== 'OK') throw new Error('Era unlock was not committed.');
        transitioned = true;
    }, { failClosed: true });

    if (!isGatedEra(def)) return transitioned; // launch era: no side effects, ever
    await completeEraEffects(def);
    return transitioned;
}

/** Idempotently finish an unlocked era's side effects. Safe to call repeatedly
 *  (each effect self-guards); the daily pass calls it for any unlocked-but-
 *  incomplete gated era, so nothing stays half-unlocked. */
export async function completeEraEffects(def: EraDef): Promise<boolean> {
    if (await kv.get(effectsDoneKey(def.id))) return false;
    const state = await getEraState();
    const override = state.overrides[def.id];
    if (effectiveStatus(def, override) !== 'unlocked') return false;

    const player = override?.unlockedBy ?? undefined;
    const village = override?.unlockedVillage ?? undefined;
    const message = def.unlockMessage
        .replace('{player}', player ?? 'the shinobi of the world')
        .replace('{village}', village ?? 'every village');

    // A receipt binds the feed and village-chat writes. The old NX marker
    // could be stranded BEFORE delivery. Adopt a surviving legacy feed row
    // before retrying, rather than posting the same historic unlock twice.
    const receiptId = `era:${def.id}:unlock`;
    await withKvLock(ANNOUNCEMENTS_KEY, async () => {
        const list = await kv.get<Announcement[]>(ANNOUNCEMENTS_KEY);
        const existing = list?.find(item => item.type === 'era_unlock' && item.meta?.eraId === def.id);
        if (existing && !existing.receiptId) {
            await kv.set(ANNOUNCEMENTS_KEY, list!.map(item => item.id === existing.id ? { ...item, receiptId } : item));
        }
    }, { failClosed: true });
    const announcement = await announce({
        type: 'era_unlock', importance: 'mythic',
        title: def.unlockTitle, message,
        player, village, meta: { eraId: def.id },
    }, { receiptId });
    if (!announcement) return false;
    await kv.set(announcedNxKey(def.id), '1');
    // Permanent Hall entry (own NX via nxKey).
    await addHallEntry({
        entryType: 'era_unlock', title: def.name, description: message,
        player, village, meta: { eraId: def.id },
    }, { nxKey: `era:${def.id}` });
    const hallMarker = await kv.get<'1' | { status?: string }>(`hall:nx:era:${def.id}`);
    if (hallMarker !== '1' && hallMarker?.status !== 'done') return false;

    // Grant the credited finisher their era title (serverTitles = the
    // server-owned ownership source; idempotent includes-check). Any failure,
    // including a lost compare-and-set, leaves the effects undone for the
    // next pass, which finds the title already held or grants it then.
    if (player && def.trigger?.title) {
        const title = def.trigger.title;
        try {
            const granted = await mutatePlayerSave<null>(player, ({ character: char }) => {
                const earned = Array.isArray(char.earnedTitles) ? (char.earnedTitles as string[]) : [];
                const server = Array.isArray(char.serverTitles) ? (char.serverTitles as string[]) : [];
                if (server.includes(title) && earned.includes(title)) return { ok: true, write: false, character: char, value: null };
                const updated = {
                    ...char,
                    serverTitles: server.includes(title) ? server : [...server, title],
                    earnedTitles: earned.includes(title) ? earned : [...earned, title],
                };
                return { ok: true, character: updated, value: null };
            });
            if (!granted.ok) return false;
        } catch (err) {
            console.error('[era] title grant failed:', err instanceof Error ? err.message : err);
            return false;
        }
    }
    if (await kv.set(effectsDoneKey(def.id), true) !== 'OK') return false;
    console.log(`[era] side effects complete for ${def.id}${player ? ` (credited ${player})` : ''}`);
    return true;
}

/** Nightly cron pass: evaluate unlocks. No-op unless ENABLE_LEGACY=1. */
export async function runEraDailyPass(): Promise<{ enabled: boolean; unlocked: string[]; complete: boolean }> {
    if (!legacyEnabled()) return { enabled: false, unlocked: [], complete: true };
    return { enabled: true, ...await evaluateEraUnlocks(true) };
}

export { ERA_DEFS, ERA_BY_ID };
