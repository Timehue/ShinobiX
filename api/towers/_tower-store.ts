import { creditElderWins } from '../../shared/elder-elections.js';
/*
 * Battle Towers — KV storage + server-authoritative reward settlement (Phase 1, P1.B).
 *
 * The security core. Hardened after an adversarial security review. Every payout is
 * fully server-authoritative:
 *   - settle takes the SERVER session (the authoritative tower:<runId> record) and
 *     re-checks completion (status 'done' + squad win) — never a client "I cleared it";
 *   - public rewards require the canonical story-tower identity and a direct
 *     public-floor binding (never an embedded, reserved, clan-boss, or client floor);
 *   - the score is computed from the server session;
 *   - the one-time-first-clear gate is a PERMANENT server NX receipt
 *     (tower-firstclear:<slug>:<floor>) — NOT the displayed battleTowerClearedFloors
 *     array; the per-run receipt guards replay;
 *   - each member's credit commits through mutatePlayerSave (the failClosed save lock,
 *     an exact compare-and-set, and the idle recovery settled into the same write);
 *     the external receipts are published under that lock only after the commit, and
 *     server-owned character stamps recover a save that commits before its response
 *     is dropped;
 *   - Progression is credited as stat-pool points (character XP is retired; a raw pool grant
 *     the client clamps away on load).
 *
 * kv / lock / now are INJECTABLE (default to the real ones) for the run-side records:
 * sessions, tokens, receipts, counters and the Spire board. Player saves never go
 * through them — they always commit through mutatePlayerSave on the shared KV.
 */
import { kv as realKv } from '../_storage.js';
import { createHash } from 'node:crypto';
import { withKvLock as realWithKvLock } from '../_lock.js';
import { setSafeRecordValue } from '../_utils.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { applyDerivedLevel, type XpCharacter } from '../_xp-engine.js';
import { deductUsedItems } from '../pvp/claim-rewards.js';
import { computeFloorReward, computeAssistReward, computeFloorClearScore, clearMetrics } from './_tower-rewards.js';
import { towerRouteScoreMultiplier } from './_route-choice.js';
import { getFloor, isPublicFloor } from './_floor-catalog.js';
import { floorForSession, sealedSpireFloorForSession, sealedStoryFloorForSession } from './_session-floor.js';
import { isValidSpireTier } from './_spire-catalog.js';
import { weekKey } from '../missions/_weekly-board.js';
import type { TowerReward } from './_floor-catalog.js';
import type { TowerSession } from './_tower-session.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { GEAR_DROP_CHANCE_BP } from '../_gear-drops.js';
import { settleGearDropForPlayer } from '../_gear-drop-settlement.js';
import { activityPurseMinutes, activityPurseRyo, recordActivityPurse } from '../_activity-purse.js';
import { recordEconomySaveDeltas, recordEconomyTxn } from '../_economy.js';

// ─── minimal injectable interfaces ───────────────────────────────────────────
export type TowerKv = {
    get<T = unknown>(key: string): Promise<T | null>;
    set(key: string, value: unknown, opts?: { ex?: number; nx?: boolean }): Promise<'OK' | null>;
    compareSet?: (key: string, expected: unknown | null, value: unknown, opts?: { ex?: number }) => Promise<boolean>;
    del(...keys: string[]): Promise<number>;
    delIfEqual?: (key: string, expected: string) => Promise<boolean>;
    incr(key: string, opts?: { ex?: number }): Promise<number>;
};
export type TowerLock = <T>(target: string, fn: () => Promise<T>, opts?: { failClosed?: boolean }) => Promise<T>;
export type StoreDeps = { kv?: TowerKv; lock?: TowerLock; now?: () => number };

// ─── key scheme (all server-only; on the base Postgres store, NOT the disk overlay) ─
export const sessionKey = (runId: string) => `tower:${runId}`;
export const runTokenKey = (host: string, tokenId: string) => `tower-token:${host}:${tokenId}`;
export const floorPaidKey = (runId: string, floor: number, slug: string) => `tower-paid:${runId}:${floor}:${slug}`;
export const firstClearKey = (slug: string, floor: number) => `tower-firstclear:${slug}:${floor}`;
export const assistPaidKey = (runId: string, slug: string) => `tower-assist-paid:${runId}:${slug}`;
export const consumedItemsKey = (runId: string, slug: string) => `tower-items-consumed:${runId}:${slug}`;
export const assistCountKey = (slug: string, dateKey: string) => `tower-assist-count:${slug}:${dateKey}`;
export const startCountKey = (host: string, dateKey: string) => `tower-start-count:${host}:${dateKey}`;
// Endless Spire: best-tier-per-week reward receipt (once per tier per reset-week per player).
export const spireRewardKey = (slug: string, wk: string, tier: number) => `tower-spire-reward:${slug}:${wk}:${tier}`;
// Endless Spire: the maintained weekly leaderboard (best tier per player this reset-week).
export const spireLbKey = (wk: string) => `tower-spire-lb:${wk}`;
export const SPIRE_LB_MAX = 1000;
export type SpireBoardEntry = { slug: string; name: string; village?: string; level?: number; tier: number; at: number };

export const TOWER_SESSION_TTL = 30 * 60;      // 30 min (refreshed on every action)
/**
 * How long an ACTIVE row stays in storage PAST its gameplay expiry (F08). The
 * run lapses at `expiresAt`; the row outlives that so the lapse is recorded
 * as a forfeit from the run's own evidence — leases released, nothing paid,
 * the entry fee spent, each human actor's HP as they left it — instead of
 * vanishing into a "confirmed missing" run that refunds its entry.
 */
export const TOWER_LAPSED_RETENTION_SECONDS = 24 * 60 * 60;
export const RUN_TOKEN_TTL = 60 * 60;          // 1 h
export const PAID_RECEIPT_TTL = 24 * 60 * 60;  // 24 h (per-run replay guard)
export const SPIRE_REWARD_TTL = 8 * 24 * 60 * 60; // 8 days (spans a full reset-week + slack)
export const MAX_TOWER_STARTS_PER_DAY = 60;
export const MAX_ASSISTS_PER_DAY = 20;
// Endless Spire — modest, best-per-week Fate Shard trickle (ceiling 2×20 = 40/week @ tier 20),
// deliberately below a one-time full story clear (~80) to protect the de-inflating economy.
export const SPIRE_SHARDS_PER_TIER = 2;

/** A settled session belongs to the Endless Spire only when all sealed identities agree. */
export function isSpireRun(session: TowerSession): boolean {
    const tier = Math.floor(Number(session.ascensionTier ?? 0));
    if (session.floorProvenance || session.sealedCatalogFloor) {
        const sealed = sealedSpireFloorForSession(session);
        return !!sealed && sealed.id === tier;
    }
    return session.towerId === 'endless-spire'
        && session.encounterFloor === undefined
        && isValidSpireTier(tier)
        && session.floor === tier;
}

export function utcDateKey(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

// ─── sealed run token (single-use) ───────────────────────────────────────────
export type RunTokenData = {
    host: string;
    members: string[];     // slugs
    seed: number;
    floor: number;
    partySize: number;
    mintedAt: number;
};

/** Atomic daily mint cap (kv.incr). Returns the post-increment count; caller rejects > cap. */
export async function bumpDailyStartCount(host: string, deps: StoreDeps = {}): Promise<number> {
    const kv = deps.kv ?? realKv;
    const now = deps.now ?? Date.now;
    return kv.incr(startCountKey(host, utcDateKey(now())), { ex: 25 * 60 * 60 });
}

export async function storeRunToken(tokenId: string, data: RunTokenData, deps: StoreDeps = {}): Promise<void> {
    const kv = deps.kv ?? realKv;
    await kv.set(runTokenKey(data.host, tokenId), data, { ex: RUN_TOKEN_TTL });
}

/**
 * Atomically consume the run token (single-use). The DELETE is the gate: two concurrent
 * consumers both read the value, but only the one whose del removes the row wins — so a
 * token can never spawn two runs. Mirrors api/_ranked-match-token.ts (tower-token:* is on
 * the base store, so the del rowcount is authoritative).
 */
export async function consumeRunToken(host: string, tokenId: string, deps: StoreDeps = {}): Promise<RunTokenData | null> {
    const kv = deps.kv ?? realKv;
    const key = runTokenKey(host, tokenId);
    const data = await kv.get<RunTokenData>(key);
    if (!data) return null;
    const removed = await kv.del(key);
    if (removed <= 0) return null; // lost the race — another consumer already took it
    return data;
}

// ─── live session ────────────────────────────────────────────────────────────
/** Stamp `terminalAt` on the first write of a done run; later writes keep it. */
export function stampTowerTerminalAt(session: Pick<TowerSession, 'status' | 'terminalAt'>, at: number): void {
    if (session.status !== 'done') return;
    const prior = Number(session.terminalAt);
    if (Number.isFinite(prior) && prior > 0) return;
    session.terminalAt = at;
}

export async function readSession(runId: string, deps: StoreDeps = {}): Promise<TowerSession | null> {
    const kv = deps.kv ?? realKv;
    return kv.get<TowerSession>(sessionKey(runId));
}
export async function writeSession(session: TowerSession, deps: StoreDeps = {}): Promise<void> {
    const kv = deps.kv ?? realKv;
    const now = deps.now ?? Date.now;
    // Terminal evidence must outlive the live-fight window so a client that
    // loses its settlement response can reconnect and retry against the same
    // authoritative session for the full receipt window. An ACTIVE row carries
    // its gameplay expiry and is retained past it (F08): expiry is a terminal
    // event the lapse reconciler records, not a storage disappearance.
    if (session.status === 'active') session.expiresAt = now() + TOWER_SESSION_TTL * 1000;
    // The first terminal write fixes when the run ended (the activity purse's clock).
    stampTowerTerminalAt(session, now());
    const ttl = session.status === 'done' ? PAID_RECEIPT_TTL : TOWER_SESSION_TTL + TOWER_LAPSED_RETENTION_SECONDS;
    const written = await kv.set(sessionKey(session.runId), session, { ex: ttl });
    if (written === null) throw new Error('Tower session publication was not committed.');
}

/** When an active run lapses. Rows sealed before `expiresAt` existed lapse at lastActionAt + TTL. */
export function towerRunExpiresAt(session: Pick<TowerSession, 'expiresAt' | 'lastActionAt'>): number {
    const stamped = Number(session.expiresAt);
    if (Number.isFinite(stamped) && stamped > 0) return stamped;
    return (Number(session.lastActionAt) || 0) + TOWER_SESSION_TTL * 1000;
}

/** An ACTIVE run whose gameplay expiry has passed: lapsed, not finished. */
export function isTowerRunLapsed(session: Pick<TowerSession, 'status' | 'expiresAt' | 'lastActionAt'>, now: number = Date.now()): boolean {
    return session.status === 'active' && towerRunExpiresAt(session) <= now;
}

/** Recorded forfeits also retry receipt-idempotent cleanup after partial failures. */
export function needsTowerLapseReconciliation(
    session: Pick<TowerSession, 'status' | 'expiresAt' | 'lastActionAt' | 'lapsedAt'>,
    now: number = Date.now(),
): boolean {
    return isTowerRunLapsed(session, now)
        || (session.status === 'done' && Number.isFinite(session.lapsedAt) && Number(session.lapsedAt) > 0);
}

// ─── Co-op invites — point an invited ally at the host's runId so they can join ──
export const inviteKey = (slug: string) => `tower-invite:${slug}`;
export async function setTowerInvite(allySlug: string, runId: string, deps: StoreDeps = {}): Promise<void> {
    const kv = deps.kv ?? realKv;
    const now = deps.now ?? Date.now;
    await kv.set(inviteKey(allySlug), { runId, ts: now() }, { ex: TOWER_SESSION_TTL });
}
export async function getTowerInvite(slug: string, deps: StoreDeps = {}): Promise<string | null> {
    const kv = deps.kv ?? realKv;
    const rec = await kv.get<{ runId?: string }>(inviteKey(slug));
    return rec?.runId ?? null;
}
export async function clearTowerInvite(slug: string, deps: StoreDeps = {}): Promise<void> {
    const kv = deps.kv ?? realKv;
    await kv.del(inviteKey(slug));
}

// ─── reward credit (server-authoritative) ────────────────────────────────────
function num(v: unknown): number { const n = Number(v); return Number.isFinite(n) ? n : 0; }

function isClearedSquadWin(session: TowerSession): boolean {
    return session.status === 'done' && session.winner === 'squad';
}
function isSquadMember(session: TowerSession, slug: string): boolean {
    return session.actors.some(a => a.side === 'squad' && a.ownerSlug === slug);
}

/**
 * Is this a canonical public story-Tower run that this reward channel may pay?
 *
 * This restores the direct public-floor identity invariant that
 * `session.encounterFloor` had opened
 * a hole in. Before the Solo-PvE cutover, non-Tower modes embedded synthetic
 * floors in Tower sessions under reserved ids outside the catalog (9_100+).
 * `floorForSession` preferred that embedded floor, so those legacy sessions
 * sailed past the `!floor` check and reached the tower payout path — and each
 * was a real, member-owned, won
 * TowerSession, so nothing else here refused them.
 *
 * They paid no currency (a dynamic floor's `firstClearReward` is `{}`), but
 * `creditFloorClear` still wrote `battleTowerBestFloor = max(current, 9_300)`,
 * added the clear score to `battleTowerRating`, and pushed a phantom floor into
 * `battleTowerClearedFloors` — and the first two are PUBLIC leaderboard fields
 * (api/player/_public-index.ts). Finish any mission, hand its runId to
 * /api/towers/settle, and your public tower standing was whatever you liked,
 * permanently: the first-clear receipt has no TTL.
 *
 * Stated positively so clan bosses, embedded encounters, Spire tiers, and future
 * modes are refused by default even if they reuse a catalog-shaped floor.
 */
export function isPublicTowerRun(session: TowerSession): boolean {
    const floorId = Math.floor(Number(session.floor));
    if (session.floorProvenance || session.sealedCatalogFloor) {
        const sealed = sealedStoryFloorForSession(session);
        return !!sealed && sealed.id === floorId;
    }
    const floor = floorForSession(session);
    return session.towerId === 'celestial'
        && session.encounterFloor === undefined
        && session.ascensionTier === undefined
        && isPublicFloor(floorId)
        && floor?.id === floorId
        && getFloor(floorId)?.id === floorId;
}

// Apply a first-clear reward + score to a character. The caller checks both the
// server-owned character claim and the legacy permanent firstClearKey projection.
// Character XP is retired (leveling-without-xp map): the floor's old XP value converts
// to ONE-TIME stat-pool points (xp ÷ 40, the same fold as story milestones) — outside
// the daily checklist, non-farmable via the permanent receipt — then the rise-only
// derived-level recompute picks the ledger move up.
// battleTowerClaimedRewards is the atomic save-local gate; cleared floors are display state.
function creditFloorClear(
    char: Record<string, unknown>, reward: TowerReward, score: number, floorId: number,
): Record<string, unknown> {
    const poolPoints = Math.max(0, Math.round(num(reward.xp) / 40));
    const leveled = applyDerivedLevel({
        ...char,
        unspentStats: Math.max(0, Math.floor(num(char.unspentStats))) + poolPoints,
    } as XpCharacter) as unknown as Record<string, unknown>;
    const cleared = Array.isArray(char.battleTowerClearedFloors) ? (char.battleTowerClearedFloors as number[]) : [];
    const claimed = Array.isArray(char.battleTowerClaimedRewards) ? (char.battleTowerClaimedRewards as string[]) : [];
    const claimKey = `floor-${floorId}`;
    const milestones = Array.isArray(char.battleTowerMilestones)
        ? (char.battleTowerMilestones as unknown[]).filter((key): key is string => typeof key === 'string')
        : [];
    const milestone = typeof reward.milestone === 'string' ? reward.milestone.trim() : '';
    return {
        ...leveled,
        ryo: num(leveled.ryo) + num(reward.ryo),
        fateShards: num(leveled.fateShards) + num(reward.fateShards),
        boneCharms: num(leveled.boneCharms) + num(reward.boneCharms),
        battleTowerClearedFloors: cleared.includes(floorId) ? cleared : [...cleared, floorId],
        battleTowerClaimedRewards: claimed.includes(claimKey) ? claimed : [...claimed, claimKey],
        battleTowerMilestones: milestone && !milestones.includes(milestone)
            ? [...milestones, milestone]
            : milestones,
        battleTowerBestFloor: Math.max(num(char.battleTowerBestFloor), floorId),
        // all-time rating = sum of first-clear scores. The server-owned character
        // claim plus permanent firstClearKey projection guard every retry path.
        battleTowerRating: num(char.battleTowerRating) + Math.max(0, Math.floor(score)),
    };
}

export type SettleResult = {
    paid: boolean; reason?: string; score?: number;
    relic?: { itemId?: string; fateShards?: number; reason?: string };
    gearDrop?: { itemId?: string; schematics?: string[] };
    /** Endless Spire ryo purse for this clear (owner amendment A7); a replay reports the sealed amount. */
    purse?: { ryo: number; minutes: number };
    /** Endless Spire Fate Shards this clear paid: 0 when the tier was already cleared this week. */
    shards?: number;
};
export type ConsumedItemsResult = { consumed: boolean; reason?: string; used?: Record<string, number> };

function embeddedTowerReceipt(kind: 'items' | 'spire', parts: unknown[]): { requestId: string; fingerprint: string } {
    const digest = createHash('sha256').update(JSON.stringify([kind, ...parts])).digest('hex');
    return {
        requestId: `tower_${kind}_${digest.slice(0, 40)}`,
        fingerprint: `tower:${kind}:${digest}`,
    };
}

function usedItemsForMember(session: TowerSession, slug: string): Record<string, number> {
    const used: Record<string, number> = {};
    for (const a of session.actors) {
        if (a.side !== 'squad' || a.ownerSlug !== slug || !a.itemsUsed) continue;
        for (const [id, rawN] of Object.entries(a.itemsUsed)) {
            const n = Math.max(0, Math.floor(Number(rawN) || 0));
            if (id && n > 0) setSafeRecordValue(used, id, (used[id] ?? 0) + n);
        }
    }
    return used;
}

/**
 * Deduct server-recorded consumables/throwables used in this tower run from one
 * member's save exactly once. Independent from reward settlement: spent items
 * should be consumed even if a reward is already claimed or the run was a wipe.
 */
export async function settleConsumedItemsForMember(
    params: { session: TowerSession; slug: string },
    deps: StoreDeps = {},
): Promise<ConsumedItemsResult> {
    const kv = deps.kv ?? realKv;
    const now = deps.now ?? Date.now;
    const { session, slug } = params;

    if (!isSquadMember(session, slug)) return { consumed: false, reason: 'not-a-member' };
    const used = usedItemsForMember(session, slug);
    if (!Object.keys(used).length) return { consumed: false, reason: 'none', used };
    if (session.status !== 'done') return { consumed: false, reason: 'not-done', used };

    const receipt = consumedItemsKey(session.runId, slug);
    // Projection only. The receipt embedded in the same save write as the
    // deduction is the crash-safe authority.
    const publishReceipt = () => kv.set(receipt, { ts: now(), used }, { ex: PAID_RECEIPT_TTL }).then(() => undefined, () => undefined);
    try {
        // Published only after the deduction committed, so seeing it first is
        // the same answer without the save lock, even for a save since removed.
        if (await kv.get(receipt)) return { consumed: false, reason: 'already-consumed', used };
        // The deduction and its receipt commit in one write, so a lost
        // compare-and-set re-runs once against the fresh save.
        const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<ConsumedItemsResult>(slug, async ({ character: char }) => {
            const unwritten = (reason: string) => ({ ok: true as const, write: false, character: char, value: { consumed: false, reason, used } });
            if (await kv.get(receipt)) return unwritten('already-consumed');
            const sortedUsed = Object.entries(used).sort(([a], [b]) => a.localeCompare(b));
            const identity = embeddedTowerReceipt('items', [session.runId, slug, sortedUsed]);
            const inspection = inspectSettlementReceipt(char, identity.requestId, identity.fingerprint);
            if (inspection.status === 'replay') {
                await publishReceipt();
                return unwritten('already-consumed');
            }
            if (inspection.status !== 'fresh') return unwritten('invalid-receipt');
            return {
                ok: true,
                character: appendSettlementReceipt(deductUsedItems(char, used), inspection.receipts, {
                    ...identity,
                    value: { runId: session.runId, used },
                    settledAt: now(),
                }),
                value: { consumed: true, used },
                afterCommit: publishReceipt,
            };
        }));
        return out.ok ? out.value : { consumed: false, reason: 'no-save', used };
    } catch {
        return { consumed: false, reason: 'contended', used };
    }
}

/**
 * Settle a floor clear for ONE squad member, exactly once + one-time-forever. The handler
 * passes the SERVER session (read from tower:<runId>) and the member slug; everything else
 * is recomputed here. Pays nothing for an un-cleared session, a non-member, an unknown
 * floor, an already-paid run, or an already-first-cleared floor.
 */
export async function settleFloorForMember(
    params: { session: TowerSession; slug: string },
    deps: StoreDeps = {},
): Promise<SettleResult> {
    const kv = deps.kv ?? realKv;
    const now = deps.now ?? Date.now;
    const { session, slug } = params;

    if (!isClearedSquadWin(session)) return { paid: false, reason: 'not-cleared' };
    if (!isSquadMember(session, slug)) return { paid: false, reason: 'not-a-member' };
    const floor = floorForSession(session);
    if (!floor) return { paid: false, reason: 'no-floor' };
    // A mission/story/AI-fight/spar run is a won TowerSession the caller really is
    // a member of — only this refuses it. See isCatalogFloorRun.
    if (!isPublicTowerRun(session)) return { paid: false, reason: 'not-a-catalog-floor' };

    const reward = { ...computeFloorReward(floor) };
    if (session.routeChoice?.id === 'elite-shortcut' && reward.ryo) reward.ryo = Math.floor(reward.ryo * 1.25);                            // sealed catalog reward
    const score = Math.round(
        computeFloorClearScore(clearMetrics(session), floor) * towerRouteScoreMultiplier(session),
    ); // server-computed, including the sealed elite-route risk bonus

    const paidReceipt = floorPaidKey(session.runId, floor.id, slug);
    const firstReceipt = firstClearKey(slug, floor.id);
    const publishReceipts = async () => {
        await kv.set(firstReceipt, { ts: now() }, { nx: true }).catch(() => null);
        await kv.set(paidReceipt, { ts: now() }, { nx: true, ex: PAID_RECEIPT_TTL }).catch(() => null);
    };
    try {
        // Published only after the claim committed, so seeing it first is the
        // same answer without the save lock, even for a save since removed.
        if (await kv.get(paidReceipt)) return { paid: false, reason: 'already-paid' };
        // The reward and its character claim commit in one write, so a lost
        // compare-and-set re-runs once against the fresh save.
        const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<SettleResult>(slug, async ({ character: char }) => {
            const unwritten = (value: SettleResult) => ({ ok: true as const, write: false, character: char, value });
            if (await kv.get(paidReceipt)) return unwritten({ paid: false, reason: 'already-paid' });

            // battleTowerClaimedRewards is server-owned and is written atomically
            // with the reward. It recovers a forwarded save write whose adapter
            // threw before the external receipts could be observed on retry.
            const claimKey = `floor-${floor.id}`;
            const claimed = Array.isArray(char.battleTowerClaimedRewards)
                ? char.battleTowerClaimedRewards as unknown[]
                : [];
            if (claimed.includes(claimKey)) {
                await publishReceipts();
                return unwritten({ paid: false, reason: 'already-first-cleared', score });
            }
            // Honor legacy/permanent receipts before paying, but make the
            // server-owned character claim the atomic authority for new writes.
            if (await kv.get(firstReceipt)) return unwritten({ paid: false, reason: 'already-first-cleared', score });
            const cleared = creditFloorClear(char, reward, score, floor.id);
            const updated = session.actors.some(actor => actor.ownerSlug === slug && !actor.ai)
                ? creditElderWins(cleared, 0, 1, now()) : cleared;
            // No external receipt is published until the claim has committed, so
            // a write that did not land leaves a clean retry.
            return {
                ok: true, character: updated, value: { paid: true, score },
                afterCommit: async (committed) => {
                    // First-clear ryo / Fate Shards / Bone Charms, logged from the committed save.
                    void recordEconomySaveDeltas({ txnBase: `tower.first-clear:${slug}:v${committed._saveVersion}`, player: slug, source: 'tower.first-clear', before: char, after: committed.character });
                    await publishReceipts();
                },
            };
        }));
        return out.ok ? out.value : { paid: false, reason: 'no-save' };
    } catch {
        return { paid: false, reason: 'contended' };
    }
}

/**
 * Gear step drop (api/_gear-drops.ts) for beating a tower boss floor. It rolls on
 * every squad win, not only the first clear, and the hit comes from the run id so
 * a retried settle answers the same. A busy save is retried a few times; if it is
 * still busy this throws, the settle replies with an error, and the fight screen's
 * "Retry settlement" runs it again. That is safe: the floor reward is receipt gated
 * and the drop's receipt commits with the item, so nothing is paid twice.
 */
export async function settleTowerBossGearDrop(session: TowerSession, slug: string): Promise<{ itemId?: string; schematics?: string[] }> {
    if (!isClearedSquadWin(session) || !isSquadMember(session, slug) || !isPublicTowerRun(session)) return {};
    if (!floorForSession(session)?.boss) return {};
    return settleGearDropForPlayer({
        playerName: slug,
        eventId: `tower:${session.runId}:${slug}`,
        chanceBp: GEAR_DROP_CHANCE_BP.boss,
        notBefore: session.createdAt,
    });
}

/**
 * Settle a CAPPED assist reward for a borrowed/offline ally, once per run AND bounded by a
 * daily cap. Server-authoritative (session-verified, floor-by-id). The per-run receipt +
 * cap live inside the save lock and roll back on any non-pay so a slot isn't burned.
 */
export async function settleAssistForAlly(
    params: { session: TowerSession; slug: string },
    deps: StoreDeps = {},
): Promise<SettleResult> {
    const kv = deps.kv ?? realKv;
    const now = deps.now ?? Date.now;
    const { session, slug } = params;

    if (!isClearedSquadWin(session)) return { paid: false, reason: 'not-cleared' };
    if (!isSquadMember(session, slug)) return { paid: false, reason: 'not-a-member' };
    const floor = floorForSession(session);
    if (!floor) return { paid: false, reason: 'no-floor' };
    // Same rule as the first-clear channel. A dynamic floor pays no assist ryo
    // either, but reaching here still burns one of the day's assist slots and
    // writes a ledger row for a run that was never a tower assist.
    if (!isPublicTowerRun(session)) return { paid: false, reason: 'not-a-catalog-floor' };
    const reward = computeAssistReward(floor);

    const receipt = assistPaidKey(session.runId, slug);
    const publishReceipt = () => kv.set(receipt, { ts: now() }, { nx: true, ex: PAID_RECEIPT_TTL }).then(() => undefined, () => undefined);
    try {
        // The day's slot is reserved before the save write and handed back
        // whenever that write is known not to have landed, so a lost
        // compare-and-set can re-run once against the fresh save.
        const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<SettleResult>(slug, async ({ saveKey, character: char }) => {
            const unwritten = (value: SettleResult) => ({ ok: true as const, write: false, character: char, value });
            const claimed = Array.isArray(char.battleTowerAssistRewardsClaimed)
                ? char.battleTowerAssistRewardsClaimed as string[]
                : [];
            if (claimed.includes(session.runId)) {
                await publishReceipt();
                return unwritten({ paid: false, reason: 'assist-already-paid' });
            }
            if (await kv.get(receipt)) return unwritten({ paid: false, reason: 'assist-already-paid' });
            const countKey = assistCountKey(slug, utcDateKey(now()));
            const count = await kv.incr(countKey, { ex: 25 * 60 * 60 });
            if (count > MAX_ASSISTS_PER_DAY) return unwritten({ paid: false, reason: 'assist-daily-cap' });
            const releaseSlot = () => kv.set(countKey, Math.max(0, count - 1), { ex: 25 * 60 * 60 }).then(() => undefined);
            // Assists are the repeatable channel → ryo only (the old assist XP
            // folds into ryo at ~0.75:1); the derived-level recompute replaces
            // the retired gainXp level-up side effect.
            const leveled = applyDerivedLevel(char as XpCharacter) as unknown as Record<string, unknown>;
            return {
                ok: true,
                character: {
                    ...leveled,
                    ryo: num(leveled.ryo) + num(reward.ryo) + Math.floor(num(reward.xp) * 0.75),
                    battleTowerAssistRewardsClaimed: [...claimed, session.runId].slice(-500),
                },
                value: { paid: true },
                // A lost compare-and-set committed nothing.
                onConflict: releaseSlot,
                // Any other failure may have landed. A forwarded write is detected
                // through the atomic character receipt and keeps its reservation.
                onUnconfirmedWrite: async () => {
                    let observedClaims: unknown[];
                    try {
                        const observed = await realKv.get<Record<string, unknown>>(saveKey);
                        const observedChar = observed?.character as Record<string, unknown> | undefined;
                        observedClaims = Array.isArray(observedChar?.battleTowerAssistRewardsClaimed)
                            ? observedChar.battleTowerAssistRewardsClaimed as unknown[]
                            : [];
                    } catch {
                        return; // inconclusive read: fail closed and keep the slot
                    }
                    if (!observedClaims.includes(session.runId)) await releaseSlot();
                },
                afterCommit: async (committed) => {
                    void recordEconomySaveDeltas({ txnBase: `tower.assist:${slug}:v${committed._saveVersion}`, player: slug, source: 'tower.assist', before: char, after: committed.character });
                    await publishReceipt();
                },
            };
        }));
        return out.ok ? out.value : { paid: false, reason: 'no-save' };
    } catch {
        return { paid: false, reason: 'contended' };
    }
}

// ─── Endless Spire settlement (best-tier-per-week; separate from the story channel) ──
// Apply a spire clear to a character: unlock the next tier (permanent battleTowerAscension),
// bump the weekly-best (reset by week), credit the flat Fate Shard reward (caller decides
// whether it's the first clear of this tier this week) and the ryo purse. NO xp.
// The purse (owner amendment A7) pays every clear, 1.5 x A(L) per active minute of the
// tier (api/_activity-purse.ts); the weekly-first rule still governs the Fate Shards only.
function creditSpireClear(
    char: Record<string, unknown>, tier: number, wk: string, shards: number, purseRyo = 0,
): Record<string, unknown> {
    const sameWeek = String(char.battleTowerSpireWeekKey ?? '') === wk;
    const weeklyBest = Math.max(sameWeek ? num(char.battleTowerSpireWeeklyBest) : 0, tier);
    return {
        ...char,
        ...(purseRyo > 0 ? { ryo: Math.max(0, num(char.ryo)) + Math.floor(purseRyo) } : {}),
        fateShards: num(char.fateShards) + Math.max(0, Math.floor(shards)),
        // Permanent unlock: highest spire tier cleared (drives the entry gate + milestone titles).
        battleTowerAscension: Math.max(num(char.battleTowerAscension), tier),
        // Weekly leaderboard bucket (auto-resets when the week rolls over).
        battleTowerSpireWeeklyBest: weeklyBest,
        battleTowerSpireWeekKey: wk,
    };
}

/** Upsert one player's best-tier-this-week into the maintained leaderboard (best-per-player,
 *  ranked tier desc, earliest-reach tiebreak). BEST-EFFORT: a settle NEVER fails because the
 *  board write did — the board is a display projection, not an authority. Own lock (not nested
 *  in the save lock) to avoid lock-order coupling. */
export async function upsertSpireBoard(entry: SpireBoardEntry, wk: string, deps: StoreDeps = {}): Promise<void> {
    const kv = deps.kv ?? realKv;
    const lock = deps.lock ?? realWithKvLock;
    try {
        await lock(spireLbKey(wk), async () => {
            const list = (await kv.get<SpireBoardEntry[]>(spireLbKey(wk))) ?? [];
            const arr = (Array.isArray(list) ? list : []).filter(e => e && typeof e.slug === 'string');
            const i = arr.findIndex(e => e.slug === entry.slug);
            if (i >= 0) { if (entry.tier > arr[i]!.tier) arr[i] = entry; }   // best-per-week, never a downgrade
            else arr.push(entry);
            arr.sort((a, b) => b.tier - a.tier || a.at - b.at);
            await kv.set(spireLbKey(wk), arr.slice(0, SPIRE_LB_MAX), { ex: SPIRE_REWARD_TTL });
        });
    } catch { /* board is best-effort; swallow */ }
}

/**
 * Settle an Endless Spire clear for ONE live squad member. Server-authoritative + idempotent:
 * re-verifies the session (done + squad win), reads the SEALED session.ascensionTier (never a
 * client tier), and — inside the member's failClosed save lock — unlocks the next tier and pays
 * the best-tier-per-week Fate Shard reward exactly once per (tier, reset-week). Distinct from the
 * story firstClearKey path: spire floors are re-farmable weekly, so the reward gate is weekly.
 */
export async function settleSpireForMember(
    params: { session: TowerSession; slug: string },
    deps: StoreDeps = {},
): Promise<SettleResult> {
    const kv = deps.kv ?? realKv;
    const now = deps.now ?? Date.now;
    const { session, slug } = params;

    if (!isClearedSquadWin(session)) return { paid: false, reason: 'not-cleared' };
    if (!isSquadMember(session, slug)) return { paid: false, reason: 'not-a-member' };
    const tier = Math.floor(Number(session.ascensionTier ?? 0));
    if (!isSpireRun(session)) return { paid: false, reason: 'not-spire' };

    let result: SettleResult;
    let boardEntry: SpireBoardEntry | null = null;
    let boardWeek = '';
    const captureBoardEntry = (char: Record<string, unknown>, wk: string) => {
        boardWeek = wk;
        boardEntry = {
            slug,
            name: String(char.name ?? slug).slice(0, 40),
            ...(typeof char.village === 'string' ? { village: char.village } : {}),
            ...(typeof char.level === 'number' ? { level: char.level } : {}),
            // Only the sealed session tier is authoritative. The character's
            // weekly-best field can contain legacy data from before ownership.
            tier,
            at: now(),
        };
    };
    try {
        // The clear, its weekly shards and its receipt commit in one write, so a
        // lost compare-and-set re-runs once against the fresh save.
        const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<SettleResult>(slug, async ({ character: char }) => {
            const unwritten = (value: SettleResult) => ({ ok: true as const, write: false, character: char, value });
            const identity = embeddedTowerReceipt('spire', [session.runId, slug, tier]);
            const inspection = inspectSettlementReceipt(char, identity.requestId, identity.fingerprint);
            if (inspection.status === 'replay') {
                const receiptWeek = String(inspection.receipt.value.weekKey ?? '');
                if (receiptWeek) {
                    captureBoardEntry(char, receiptWeek);
                    if (num(inspection.receipt.value.shards) > 0) {
                        await kv.set(spireRewardKey(slug, receiptWeek, tier), { ts: now() }, {
                            nx: true,
                            ex: SPIRE_REWARD_TTL,
                        }).catch(() => null);
                    }
                }
                const sealedPurse = Math.max(0, Math.floor(num(inspection.receipt.value.purse)));
                return unwritten({
                    paid: false, reason: 'already-paid', score: tier,
                    ...(sealedPurse > 0 ? { purse: { ryo: sealedPurse, minutes: num(inspection.receipt.value.purseMinutes) } } : {}),
                });
            }
            if (inspection.status !== 'fresh') return unwritten({ paid: false, reason: 'invalid-receipt', score: tier });
            // Per-run replay guard (24h): a given run settles this member at most once.
            const runReceipt = floorPaidKey(session.runId, tier, slug);
            if (await kv.get(runReceipt)) return unwritten({ paid: false, reason: 'already-paid', score: tier });
            // Best-tier-per-week reward: the flat Fate Shard trickle is paid the FIRST time this
            // tier is cleared this reset-week (so a full 1→20 climb pays 2×20 = 40, no farming).
            const wk = weekKey(now());
            const rewardReceipt = spireRewardKey(slug, wk, tier);
            const embeddedWeeklyPaid = inspection.receipts.some(receipt =>
                receipt.fingerprint.startsWith('tower:spire:')
                && num(receipt.value.tier) === tier
                && String(receipt.value.weekKey ?? '') === wk
                && num(receipt.value.shards) > 0);
            const externalWeeklyPaid = !!(await kv.get(rewardReceipt));
            const weeklyPaid = embeddedWeeklyPaid || externalWeeklyPaid;
            const shards = weeklyPaid ? 0 : SPIRE_SHARDS_PER_TIER;
            // The tier's own server clock: run start to the write that saw it cleared.
            const purseMinutes = activityPurseMinutes(session.createdAt, session.terminalAt);
            const purse = activityPurseRyo('spire', char.level, purseMinutes);

            const cleared = creditSpireClear(char, tier, wk, shards, purse);
            const credited = session.actors.some(actor => actor.ownerSlug === slug && !actor.ai)
                ? creditElderWins(cleared, 0, 1, now()) : cleared;
            return {
                ok: true,
                character: appendSettlementReceipt(credited, inspection.receipts, {
                    ...identity,
                    value: { runId: session.runId, tier, weekKey: wk, shards, purse, purseMinutes },
                    settledAt: now(),
                }),
                value: { paid: true, score: tier, shards, ...(purse > 0 ? { purse: { ryo: purse, minutes: purseMinutes } } : {}) },
                afterCommit: async () => {
                    await kv.set(runReceipt, { ts: now() }, { nx: true, ex: PAID_RECEIPT_TTL }).catch(() => null);
                    await kv.set(rewardReceipt, { ts: now() }, { nx: true, ex: SPIRE_REWARD_TTL }).catch(() => null);
                    recordActivityPurse('spire', slug, session.runId, purse);
                    // Only the weekly shards: the purse ryo above is already logged as 'spire.purse'.
                    if (shards > 0) void recordEconomyTxn({ txnId: `tower.spire-shards:${session.runId}:${slug}:${tier}`, player: slug, currency: 'fateShards', delta: shards, source: 'tower.spire-shards' });
                    // Capture the maintained-leaderboard entry (best tier this week) — written AFTER the
                    // save lock releases so the board lock never nests inside the save lock.
                    captureBoardEntry(char, wk);
                },
            };
        }));
        result = out.ok ? out.value : { paid: false, reason: 'no-save' };
    } catch {
        result = { paid: false, reason: 'contended' };
    }
    // Best-effort board upsert (outside the save lock; never affects `result`).
    if (boardEntry) await upsertSpireBoard(boardEntry, boardWeek, deps);
    return result;
}
