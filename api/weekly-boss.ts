import { ownsRelic, RELICS_BY_ID, DUPLICATE_RELIC_SHARDS } from '../shared/relics.js';
import { grantItemIds } from '../shared/stacked-materials.js';
import { dungeonElementForRoll, elementalDungeonKeyId } from '../shared/elemental-dungeons.js';
import type { VercelRequest, VercelResponse } from './_vercel.js';
import { kv } from './_storage.js';
import { GEAR_DROP_CHANCE_BP, gearRoll, pickGearDrop } from './_gear-drops.js';
import { medallionDrop } from './_model-medallions.js';
import type { ModelMedallionId } from '../shared/model-medallions.js';
import { keyedSchematicRoll, rollSchematicDrops } from './_schematic-drops.js';
import { cors, isSafeRecordKey } from './_utils.js';
import { authedPlayerOrAdmin, isFullAdmin } from './_auth.js';
import { LockContendedError, withKvLock } from './_lock.js';
import { battleLockedFor, isIncapacitated, settleVitalsRegen } from './_elapsed-state.js';
import { applyDerivedLevel, type XpCharacter } from './_xp-engine.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict, SAVE_VERSION_CONFLICT_REPLY } from './save/_projected-write.js';
import { bumpLegacyStats } from './_legacy-track.js';
import { bumpEraContribution } from './_era.js';
import { announce } from './_announce.js';
import { createHash, randomUUID } from 'node:crypto';
import { weeklyBossGuardEnabled } from './_release-flags.js';
import { weeklyBossChallengeProfile } from './_weekly-boss-profile.js';
import { weeklyBossRoamState } from '../shared/weekly-boss-roam.js';
import { loadAdminCombatContent } from './_admin-content.js';
import { loadAdminAiObjects } from './_admin-ai-catalog.js';
import { buildSoloPveAiEncounter } from './solo-pve/_ai-encounter.js';
import { WEEKLY_BOSS_AI_POLICY } from './solo-pve/_ai-turn-policy.js';
import type { SoloPveSession } from './solo-pve/_session.js';
import { readSoloPveSession, writeSoloPveSession } from './solo-pve/_store.js';
import { discardFailedStart } from './solo-pve/_discard-start.js';
import { applySoloPveUsageCosts, withSoloPveSettlementReceipt } from './solo-pve/_settlement.js';
import { mutatePlayerSave } from './save/_mutate-player-save.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from './_settlement-receipts.js';
import { applyPveOutcomeBodyOnce, markPveOutcomeSettled, readPveOutcomeMarker } from './pve/_fight-outcome-settlement.js';
import { settleHeldFights } from './pve/_held-fights.js';
import { augmentSaveWithForgedDefs } from './_forged-item-registry.js';
import { findTowerBattleStartConflict, towerBattleActiveErrorBody } from './_tower-battle-guard.js';
import {
    validateAuthoritativeWeeklyBossRun,
    weeklyBossRunKey,
    type WeeklyBossAuthoritativeRun,
} from './_weekly-boss-authoritative-run.js';
import {
    WEEKLY_BOSS_MVP_RYO_CAP,
    WEEKLY_BOSS_PLAYER_RYO_CAP,
    WEEKLY_BOSS_REWARD_REF_HP,
    weeklyBossRyoRewardDetail,
    type WeeklyBossRewardParams,
} from '../shared/weekly-boss-rewards.js';
import { economyDial } from './_economy-dials.js';
import { recordEconomyTxn } from './_economy.js';

// Weekly Boss is an unlimited-health score attack. Damage only grows the
// leaderboard; availability is governed by the 72h event and player attempts.
// hpMax is combat metadata only (the fight's enemy HP baseline), never a damage
// ceiling and no longer the reward budget: rewards read the fixed reference in
// shared/weekly-boss-rewards.ts.
// At despawn rewards are auto-distributed:
//   • Top 25 contributors    → 1 Dungeon Key each
//   • Top 10 contributors    → 1 Weekly Boss Core each (stacks with key)
//   • All contributors       → a ryo share proportional to damage
//                              (×2 for the MVP — top damage dealer), capped
//                              per contributor (see weeklyBossRewardParams)
// New ISO week → boss is auto-reset (picks a random non-boss AI, or uses
// the admin-set weeklyBossOverride if present).

export const WEEKLY_BOSS_STATE_KEY = 'game:weekly-boss-state';
const WEEKLY_BOSS_OVERRIDE_KEY = 'game:weekly-boss-override';
const WEEKLY_BOSS_RUN_TTL_SECONDS = 2 * 60 * 60;
// Fight window after an admin spawns the boss. Widened 24h → 72h (gameplay-loop
// audit M-3): the boss is spawned manually (the owner controls cadence — see
// loadOrInitBoss), so a single 24h window was easy for most of the roster to
// miss entirely. 72h spans a weekend so far more players get a turn before
// rewards auto-distribute. This does NOT auto-spawn — manual cadence is
// preserved. TUNABLE. (Mirrored in WeeklyBossArena.tsx copy + fallback.)
const WEEKLY_BOSS_LIFETIME_MS = 72 * 60 * 60 * 1000;
// Maximum arena attempts a player can make per boss spawn. After this
// they're locked out until the boss despawns and a new one spawns.
const WEEKLY_BOSS_MAX_ATTEMPTS = 3;
// Reward tier cutoffs by damage rank (1-indexed in the natural reading).
// Once-per-week stat-pool grant for every contributor (leveling-without-xp
// map §4: weekly cadence, outside the daily checklist, exactly-once via the
// per-(week,player) credit receipt).
const WEEKLY_BOSS_STAT_POINTS = 10;
const TOP_CORE_COUNT = 10;  // ranks 1..10 each receive 1 Weekly Boss Core
const TOP_KEY_COUNT = 25;   // ranks 1..25 each receive 1 Dungeon Key
const WEEKLY_BOSS_CORE_ID = 'weekly-boss-core';
/**
 * The elemental Relic Dungeon key a top-25 contributor gets (owner ruling
 * 2026-12-03: a random element). A stable hash of (week, player), like the
 * relic roll below, so a retried settlement pays the same key. Exported for
 * the arena's reward list and the tests.
 */
export function weeklyBossDungeonKeyId(weekKey: string, name: string): string {
    return elementalDungeonKeyId(dungeonElementForRoll(gearRoll(`weekly-dungeon-key:${weekKey}:${name}`)));
}
/*
 * The Hollow-Gate Cinder is the one relic the world does NOT give up from the
 * ground — it fell out of a rift, so it comes off the Weekly Boss instead of an
 * Ancient Chest (every other relic is biome-locked to chests, see
 * api/world/_chest.ts RELICS_BY_BIOME). Restricted to the same top-10 cohort as
 * the Core and rolled at WEEKLY_BOSS_RELIC_CHANCE, i.e. under one a week across
 * the whole server.
 *
 * The roll is a stable HASH of (week, boss, player), never live RNG: this
 * settlement is receipt-guarded and may be recomputed on a retry, and a fresh
 * random each time would let a player re-roll a loss. Same input, same answer,
 * forever.
 */
const WEEKLY_BOSS_RELIC_ID = 'relic-hollow-gate-cinder';
const cinderSource = RELICS_BY_ID.get(WEEKLY_BOSS_RELIC_ID)!.source;
const WEEKLY_BOSS_RELIC_CHANCE = cinderSource.kind === 'weekly-boss' ? cinderSource.chance : 0;
/** Matches DUPLICATE_RELIC_FATE_SHARDS in api/world/_chest.ts. */
const DUPLICATE_RELIC_FATE_SHARDS = DUPLICATE_RELIC_SHARDS;

function weeklyBossRelicRoll(weekKey: string, aiId: string, name: string): boolean {
    const digest = createHash('sha256').update(`relic:${weekKey}:${aiId}:${name}`).digest();
    // First 4 bytes → a uniform [0,1). Deterministic across processes and retries.
    return digest.readUInt32BE(0) / 0x1_0000_0000 < WEEKLY_BOSS_RELIC_CHANCE;
}

function weeklyBossGearRoll(weekKey: string, aiId: string, name: string): boolean {
    return gearRoll(`weekly:${weekKey}:${aiId}:${name}`) < GEAR_DROP_CHANCE_BP.boss / 10_000;
}

type WeeklyBossRewardEntry = {
    name: string;
    damage: number;
    rank: number;
    ryo: number;
    xp: number;
    gotCore: boolean;
    gotKey: boolean;
    gotRelic: boolean;
    /** Sealed with the summary so the arena can list it. Older summaries omit it; the same roll is recomputed. */
    gotGear?: boolean;
    medallionId?: ModelMedallionId;
    /** The per-contributor cap that clipped `ryo`, sealed so the arena can say so. Absent when uncapped. */
    ryoCappedAt?: number;
    isMvp: boolean;
};

/**
 * The staff actor's ledger name. Admin test fights bank damage under it, and
 * it is a reserved staff name (api/_text-moderation.ts), so no player owns it.
 */
export const WEEKLY_BOSS_ADMIN_ACTOR = 'admin';

/**
 * Weekly Boss reward dials (framework 8.3, owner amendment A5), read when a
 * spawn's payout summary is frozen. A frozen summary keeps the values it was
 * computed with.
 *   WB_REWARD_REF_HP  reward reference HP, default 100,000 (10,000-1,000,000)
 *   WB_PLAYER_CAP     per-contributor ryo cap, default 60,000 (1,000-1,000,000)
 *   WB_MVP_CAP        the MVP's ryo cap, default 90,000 (1,000-1,000,000)
 */
export function weeklyBossRewardParams(): WeeklyBossRewardParams {
    return {
        refHp: economyDial('WB_REWARD_REF_HP', WEEKLY_BOSS_REWARD_REF_HP, { min: 10_000, max: 1_000_000 }),
        playerCap: economyDial('WB_PLAYER_CAP', WEEKLY_BOSS_PLAYER_RYO_CAP, { min: 1_000, max: 1_000_000 }),
        mvpCap: economyDial('WB_MVP_CAP', WEEKLY_BOSS_MVP_RYO_CAP, { min: 1_000, max: 1_000_000 }),
    };
}

/**
 * Freeze one spawn's payout: rank the contributors by damage and size each
 * share. Pure; distributeRewardsIfExpired persists the result once.
 *
 * Only players who dealt damage are contributors (owner ruling 2026-10-15;
 * older spawns can still hold 0-damage entries from before that rule). The
 * staff actor is left out of the ranking and the share total, so an admin
 * test fight can never take the MVP slot, a Core, Key or Cinder roll, or
 * shrink a real contributor's share. The leaderboard still shows its damage.
 */
export function computeWeeklyBossRewardEntries(
    boss: Pick<WeeklyBossState, 'damageByPlayer' | 'weekKey' | 'aiId'> & Partial<Pick<WeeklyBossState, 'hpMax'>>,
    params: WeeklyBossRewardParams = weeklyBossRewardParams(),
): WeeklyBossRewardEntry[] {
    const entries = Object.entries(boss.damageByPlayer ?? {})
        .filter(([name, dmg]) => Number(dmg) > 0 && name !== WEEKLY_BOSS_ADMIN_ACTOR)
        .sort(([, a], [, b]) => (b as number) - (a as number));
    const totalDmg = entries.reduce((sum, [, dmg]) => sum + (dmg as number), 0) || 1;
    return entries.map(([name, dmg], i) => {
        const share = (dmg as number) / totalDmg;
        const isMvp = i === 0;
        // Character XP is retired (leveling-without-xp map): the old XP share
        // folds into ryo inside weeklyBossRyoRewardDetail, and every
        // contributor gets a flat once-per-week stat-pool grant (receipt-gated).
        const pay = weeklyBossRyoRewardDetail(share, isMvp, params);
        const medallionId = medallionDrop('weekly', boss.weekKey + ':' + name);
        return {
            name,
            damage: dmg as number,
            rank: i + 1,
            ryo: pay.ryo,
            xp: 0,
            gotCore: i < TOP_CORE_COUNT,
            gotKey: i < TOP_KEY_COUNT,
            gotRelic: i < TOP_CORE_COUNT && weeklyBossRelicRoll(boss.weekKey, boss.aiId, name),
            // Every contributor rolls. Sealed here so the arena can list it, and so the
            // credit later pays exactly what the summary promised.
            gotGear: weeklyBossGearRoll(boss.weekKey, boss.aiId, name),
            ...(medallionId ? { medallionId } : {}),
            ...(pay.cappedAt !== undefined ? { ryoCappedAt: pay.cappedAt } : {}),
            isMvp,
        };
    });
}

/**
 * Economy telemetry for one committed weekly payout (I-19). Called from the
 * credit's afterCommit only, so a replay or a lost compare-and-set logs
 * nothing, and never awaited, so telemetry never holds the save lock. The
 * txnIds are stable per (week, contributor), the same key the payout receipt
 * uses, so a duplicate shows up in duplicateTxnIds.
 */
function recordWeeklyBossPayout(weekKey: string, name: string, ryo: number, fateShards: number): void {
    if (ryo > 0) {
        void recordEconomyTxn({ txnId: `weekly-boss:${weekKey}:${name}:ryo`, player: name, currency: 'ryo', delta: ryo, source: 'weeklyboss.payout' });
    }
    if (fateShards > 0) {
        void recordEconomyTxn({ txnId: `weekly-boss:${weekKey}:${name}:fateShards`, player: name, currency: 'fateShards', delta: fateShards, source: 'weeklyboss.payout' });
    }
}

export function applyWeeklyBossReward(
    character: Record<string, unknown>,
    weekKey: string,
    aiId: string,
    entry: Pick<WeeklyBossRewardEntry, 'name' | 'ryo' | 'gotCore' | 'gotKey' | 'gotRelic' | 'gotGear' | 'medallionId'>,
    now = Date.now(),
): { character: Record<string, unknown>; alreadyApplied: boolean } {
    // The event can be administratively respawned, but its economy authority
    // remains weekly: a replacement generation must never mint a second pool
    // grant, Core, or Dungeon Key for the same contributor in the ISO week.
    const receiptId = `weeklyboss_${createHash('sha256').update(`${weekKey}:${entry.name}`).digest('hex').slice(0, 32)}`;
    const priorKills = character.weeklyBossKills && typeof character.weeklyBossKills === 'object'
        ? character.weeklyBossKills as Record<string, unknown>
        : {};
    if (Object.prototype.hasOwnProperty.call(priorKills, weekKey)) {
        return { character, alreadyApplied: true };
    }
    const fingerprint = `weekly-boss:${weekKey}`;
    const inspected = inspectSettlementReceipt(character, receiptId, fingerprint);
    if (inspected.status === 'replay') return { character, alreadyApplied: true };
    if (inspected.status !== 'fresh') throw new Error(`weekly-boss-receipt-${inspected.status}`);

    const inventory = Array.isArray(character.inventory) ? [...(character.inventory as string[])] : [];
    if (entry.gotKey) inventory.push(weeklyBossDungeonKeyId(weekKey, entry.name));
    const { medallionId } = entry;
    if (medallionId) inventory.push(medallionId);
    // A relic is unique gear: a second copy is worthless, so a duplicate pays
    // Fate Shards instead of vanishing (same rule as the chest faucet).
    const duplicateRelic = entry.gotRelic && ownsRelic(character, WEEKLY_BOSS_RELIC_ID);
    if (entry.gotRelic && !duplicateRelic) inventory.push(WEEKLY_BOSS_RELIC_ID);
    // Gear step drop (api/_gear-drops.ts). The hit is decided from the same inputs
    // as the relic, so it is the same on every retry; once per week like the rest.
    if (entry.gotGear ?? weeklyBossGearRoll(weekKey, aiId, entry.name)) {
        const gearDrop = pickGearDrop(character);
        if (gearDrop) inventory.push(gearDrop);
    }
    // The Core is a counted stack (owner ruling A12), so it never takes a slot.
    // The schematic roll is fixed by the same inputs, so every retry agrees.
    const schematics = rollSchematicDrops(character.level, 'weeklyBoss', keyedSchematicRoll(`weekly:${weekKey}:${aiId}:${entry.name}`));
    const stores = grantItemIds({ inventory, itemStacks: character.itemStacks }, [...(entry.gotCore ? [WEEKLY_BOSS_CORE_ID] : []), ...schematics]);
    const leveled = applyDerivedLevel({
        ...character,
        unspentStats: Math.max(0, Math.floor(Number(character.unspentStats) || 0)) + WEEKLY_BOSS_STAT_POINTS,
    } as unknown as XpCharacter) as unknown as Record<string, unknown>;
    const credited = {
        ...character,
        unspentStats: leveled.unspentStats,
        level: leveled.level,
        maxHp: leveled.maxHp,
        maxChakra: leveled.maxChakra,
        maxStamina: leveled.maxStamina,
        hp: leveled.hp,
        chakra: leveled.chakra,
        stamina: leveled.stamina,
        rankTitle: leveled.rankTitle,
        ryo: Math.max(0, Number(character.ryo ?? 0)) + entry.ryo,
        ...(duplicateRelic
            ? { fateShards: Math.max(0, Number(character.fateShards) || 0) + DUPLICATE_RELIC_FATE_SHARDS }
            : {}),
        inventory: stores.inventory,
        ...(stores.itemStacks !== undefined ? { itemStacks: stores.itemStacks } : {}),
        weeklyBossKills: {
            ...priorKills,
            [weekKey]: aiId,
        },
    };
    return {
        character: appendSettlementReceipt(credited, inspected.receipts, {
            requestId: receiptId,
            fingerprint,
            value: { weekKey, ryo: entry.ryo, gotCore: entry.gotCore, gotKey: entry.gotKey, gotRelic: entry.gotRelic,
                ...(medallionId ? { medallionId } : {}) },
            settledAt: now,
        }),
        alreadyApplied: false,
    };
}

export type WeeklyBossState = {
    /** Immutable identity for this exact admin spawn. Legacy states without the
     * field receive a deterministic read-only identity via
     * weeklyBossSpawnIdentity so reset/distribution CAS remains compatible. */
    readonly spawnId?: string;
    weekKey: string;
    aiId: string;
    bossName?: string;
    /** The fight's enemy HP baseline: combat metadata only. Not a health cap,
     *  and not the reward budget (shared/weekly-boss-rewards.ts). */
    hpMax: number;
    /** Legacy persisted field, ignored for gameplay and hidden by the public view. */
    hpRemaining: number;
    scaleFactor: number;
    damageByPlayer: Record<string, number>;
    // How many arena attempts each player has used against this spawn.
    // Capped at WEEKLY_BOSS_MAX_ATTEMPTS. Resets every new boss spawn.
    attemptsByPlayer?: Record<string, number>;
    startedAt: number;
    expiresAt: number;
    rewardsDistributed?: boolean;
    distributedAt?: number;
    distributionSummary?: WeeklyBossRewardEntry[];
    // Per-player credit receipts (audit #25). Names whose save credit has
    // durably succeeded. `rewardsDistributed` is only flipped true once every
    // entry in distributionSummary appears here, so a crash mid-credit leaves
    // the boss in a "summary computed, some credited" state that the next
    // GET/POST resumes — instead of marking distributed up-front and silently
    // skipping survivors forever.
    creditedPlayers?: string[];
    /** Per-spawn authoritative contribution receipts. Kept with the aggregate
     * so banking damage and its idempotency marker are one atomic KV write. */
    bankedRunDamage?: Record<string, number>;
    /** Run IDs whose attempt debit is already reflected in attemptsByPlayer.
     * This makes a prepared start resumable without spending a second attempt. */
    attemptRunReceipts?: Record<string, string>;
};

type WeeklyBossIdentityFields = Pick<WeeklyBossState, 'spawnId' | 'weekKey' | 'aiId' | 'startedAt'>;

export function weeklyBossSpawnIdentity(boss: WeeklyBossIdentityFields): string {
    const explicit = typeof boss.spawnId === 'string' ? boss.spawnId.trim() : '';
    if (explicit) return explicit;
    const legacyIdentity = `${boss.weekKey}\u0000${boss.aiId}\u0000${boss.startedAt}`;
    return `legacy-${createHash('sha256').update(legacyIdentity).digest('hex').slice(0, 32)}`;
}

export function reserveWeeklyBossAttemptReceipt(
    boss: WeeklyBossState,
    runId: string,
    playerName: string,
    enforceLimit = true,
): { boss: WeeklyBossState; replayed: boolean } | null {
    // Both become property names on the shared boss row: refuse any key that
    // would reach Object.prototype instead of an own entry.
    if (runId === '__proto__' || runId === 'constructor' || runId === 'prototype') return null;
    if (playerName === '__proto__' || playerName === 'constructor' || playerName === 'prototype') return null;
    if (!isSafeRecordKey(runId) || !isSafeRecordKey(playerName)) return null;
    const prior = boss.attemptRunReceipts?.[runId];
    if (prior === playerName) return { boss, replayed: true };
    if (prior) return null;
    const used = boss.attemptsByPlayer?.[playerName] ?? 0;
    if (enforceLimit && used >= WEEKLY_BOSS_MAX_ATTEMPTS) return null;
    return {
        boss: {
            ...boss,
            attemptsByPlayer: withRecordEntry(boss.attemptsByPlayer, playerName, used + 1),
            attemptRunReceipts: withRecordEntry(boss.attemptRunReceipts, runId, playerName),
        },
        replayed: false,
    };
}

/** A copy of a stored map with one entry set, in place or appended. Built from
 *  entries rather than a computed property write, so a player-supplied key
 *  only ever becomes an own data property. */
function withRecordEntry<T>(record: Record<string, T> | undefined, key: string, value: T): Record<string, T> {
    const entries = Object.entries(record ?? {});
    const index = entries.findIndex(([existing]) => existing === key);
    if (index >= 0) entries[index] = [key, value];
    else entries.push([key, value]);
    return Object.fromEntries(entries);
}

export function rollbackWeeklyBossAttemptReceipt(
    boss: WeeklyBossState,
    runId: string,
    playerName: string,
): WeeklyBossState {
    if (boss.attemptRunReceipts?.[runId] !== playerName) return boss;
    const attemptRunReceipts = { ...(boss.attemptRunReceipts ?? {}) };
    delete attemptRunReceipts[runId];
    const used = boss.attemptsByPlayer?.[playerName] ?? 0;
    return {
        ...boss,
        attemptsByPlayer: { ...(boss.attemptsByPlayer ?? {}), [playerName]: Math.max(0, used - 1) },
        attemptRunReceipts,
    };
}

type WeeklyBossPoolFields = Pick<WeeklyBossState, 'damageByPlayer'>;

/** Total banked damage across every contributor this spawn. */
export function weeklyBossTotalDamage(boss: WeeklyBossPoolFields): number {
    return Object.values(boss.damageByPlayer ?? {})
        .reduce((sum, dmg) => sum + Math.max(0, Math.floor(Number(dmg) || 0)), 0);
}

export function applyWeeklyBossRunDamageReceipt(
    boss: WeeklyBossState,
    runId: string,
    playerName: string,
    damage: number,
): { boss: WeeklyBossState; damage: number; replayed: boolean } {
    const prior = boss.bankedRunDamage?.[runId];
    if (Number.isFinite(prior)) {
        return { boss, damage: Math.max(0, Math.floor(Number(prior))), replayed: true };
    }
    const logged = Math.max(0, Math.floor(Number(damage) || 0));
    // A run that dealt no damage is banked (its receipt below makes it
    // final) but does not make the player a contributor: contributor entries
    // are what the weekly payout pays, so a 0-damage run used to earn the
    // participation share (owner ruling 2026-10-15).
    const damageByPlayer = logged > 0 || boss.damageByPlayer[playerName] !== undefined
        ? { ...boss.damageByPlayer, [playerName]: (boss.damageByPlayer[playerName] ?? 0) + logged }
        : boss.damageByPlayer;
    return {
        boss: {
            ...boss,
            damageByPlayer,
            // Retained storage fields are reward metadata, not a depleting pool.
            bankedRunDamage: { ...(boss.bankedRunDamage ?? {}), [runId]: logged },
        },
        damage: logged,
        replayed: false,
    };
}

/** Never publish finite health for the weekly score attack, including legacy spawns.
 *  `rewardCaps` carries the live ryo caps so the arena quotes what the server pays
 *  (owner amendment A9: every limit is visible where the activity is). */
export function publicWeeklyBossState(boss: WeeklyBossState | null) {
    if (!boss) return null;
    const { bankedRunDamage: _privateSettlementReceipts, attemptRunReceipts: _privateStartReceipts,
        hpMax: _combatHp, hpRemaining: _legacyRemaining, ...publicState } = boss;
    const params = weeklyBossRewardParams();
    return { ...publicState, healthMode: 'unlimited' as const, hpMax: null, hpRemaining: null,
        broken: false, totalDamage: weeklyBossTotalDamage(boss), spawnId: weeklyBossSpawnIdentity(boss),
        rewardCaps: { playerRyo: params.playerCap, mvpRyo: params.mvpCap } };
}

const weeklyBossActiveRunKey = (playerName: string, bossStartedAt: number) =>
    `weekly-boss-active:${bossStartedAt}:${encodeURIComponent(playerName)}`;

type WeeklyBossRecoveryProbe =
    | { state: 'ready'; runId: string; session: SoloPveSession; character: Record<string, unknown>; saveVersion: number }
    | { state: 'prepared'; runId: string };

function isCurrentWeeklyBossRun(params: {
    activeRunId: string;
    run: WeeklyBossAuthoritativeRun | null;
    session: SoloPveSession | null;
    playerName: string;
    boss: WeeklyBossState;
}): params is typeof params & { run: WeeklyBossAuthoritativeRun; session: SoloPveSession } {
    const { activeRunId, run, session, playerName, boss } = params;
    return Boolean(run && session
        && run.runId === activeRunId
        && run.playerName === playerName
        && run.weekKey === boss.weekKey
        && run.aiId === boss.aiId
        && run.bossStartedAt === boss.startedAt
        && !run.settledAt
        && session.runtime === 'solo-pve'
        && session.sessionId === activeRunId
        && session.ownerSlug === playerName
        && session.encounter.kind === 'weekly-boss'
        && session.encounter.bindingId === run.runId
        && session.encounter.sourceId === run.aiId
        && session.encounter.metadata?.weekKey === run.weekKey
        && Number(session.encounter.metadata?.bossStartedAt) === run.bossStartedAt);
}

/** Read-only discovery for a lost Weekly Boss start response. It deliberately
 * receives no writer and never repairs stale pointers: a probe may reveal an
 * accepted run, but it cannot mint a run, reserve an attempt, or debit stamina. */
async function probeWeeklyBossRecovery(playerName: string, boss: WeeklyBossState): Promise<WeeklyBossRecoveryProbe | null> {
    const activeRunId = await kv.get<string>(weeklyBossActiveRunKey(playerName, boss.startedAt));
    if (!activeRunId) return null;
    const [run, session] = await Promise.all([
        kv.get<WeeklyBossAuthoritativeRun>(weeklyBossRunKey(activeRunId)),
        readSoloPveSession(activeRunId),
    ]);
    const candidate = { activeRunId, run, session, playerName, boss };
    if (!isCurrentWeeklyBossRun(candidate)) return null;
    if (candidate.run.startState === 'prepared') return { state: 'prepared', runId: activeRunId };

    // The raw save: this character goes back to the client as theirs, so it
    // must not carry fight-only projections such as the clan blade.
    const actorSave = await kv.get<Record<string, unknown>>(`save:${playerName}`);
    const character = actorSave?.character as Record<string, unknown> | undefined;
    if (!actorSave || !character) return null;
    return {
        state: 'ready',
        runId: activeRunId,
        session: candidate.session,
        character,
        saveVersion: Number(actorSave._saveVersion ?? 0),
    };
}


// ISO week key, e.g. "2026-W21"
function isoWeekKey(d: Date = new Date()): string {
    const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

// The fight's enemy HP baseline: combat metadata only (the companion damage cap
// and the enemy AI heal thresholds read it). Single value per ISO week, never
// per-player. Range: 50k → 150k. Rewards no longer scale off it; they read the
// fixed reference in shared/weekly-boss-rewards.ts.
function defaultBossHp(weekKey: string): number {
    const wk = parseInt(weekKey.split('-W')[1] ?? '1', 10);
    return 50000 + Math.min(53, wk) * 1900;
}

// Builtin weekly-boss roster — mirrors the client's builtin AIs
// (shinobij.client/src/lib/combat-ai.ts weeklyBossAis) and the schedule pool
// (lib/weekly-boss.ts weeklyBossPool). The server only needs each boss's id +
// name to seal into state; the client resolves the full profile + portrait by
// id (playableAis includes builtinAis). Kept in sync by hand — a small, rarely
// changing list. This is what makes "Spawn Now" work with no admin AI setup.
const BUILTIN_WEEKLY_BOSSES: Array<{ id: string; name: string }> = [
    { id: 'ashen-dragon', name: 'Ashen Dragon' },
    { id: 'moonshadow-oni', name: 'Moonshadow Oni' },
    { id: 'frostfang-warlord', name: 'Frostfang Warlord' },
    { id: 'stormveil-beast', name: 'Stormveil Beast' },
    { id: 'deathsgate-revenant', name: 'Deathsgate Revenant' },
];

// FNV-1a over the ISO week key — the SAME hash the client schedule uses
// (lib/weekly-boss.ts seededHash) so the boss the schedule teases for a given
// week is the one that actually spawns when there's no admin override.
function seededWeeklyBossIndex(weekKey: string, len: number): number {
    let hash = 2166136261;
    for (let i = 0; i < weekKey.length; i += 1) {
        hash ^= weekKey.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) % Math.max(1, len);
}

async function pickDefaultBossAi(weekKey: string): Promise<{ aiId: string; bossName?: string } | null> {
    // Prefer admin-authored boss AIs from the canonical dual-read catalog.
    try {
        const list = [...(await loadAdminAiObjects()).values()];
        if (list.length > 0) {
            // Prefer boss AIs; otherwise any AI.
            const bosses = list.filter((profile) => profile.isBossAi === true);
            const pool = bosses.length > 0 ? bosses : list;
            // Keep admin-authored bosses on the same stable weekly rotation as
            // the builtin roster. A process restart must not silently change
            // the boss players were shown for this week.
            const pick = pool[seededWeeklyBossIndex(weekKey, pool.length)];
            return { aiId: pick.id, ...(typeof pick.name === 'string' ? { bossName: pick.name } : {}) };
        }
    } catch {
        // ignore
    }
    // Fall back to the builtin roster, seeded by ISO week so the pick is stable
    // within a week and matches the client's advertised schedule.
    const pick = BUILTIN_WEEKLY_BOSSES[seededWeeklyBossIndex(weekKey, BUILTIN_WEEKLY_BOSSES.length)];
    return { aiId: pick.id, bossName: pick.name };
}

async function buildFreshBossState(weekKey: string, spawnId: string): Promise<WeeklyBossState | null> {
    // Honor admin override first.
    const overrideId = await kv.get<string>(WEEKLY_BOSS_OVERRIDE_KEY);
    let aiId = overrideId ?? '';
    let bossName: string | undefined;
    if (!aiId) {
        const pick = await pickDefaultBossAi(weekKey);
        if (!pick) return null;
        aiId = pick.aiId;
        bossName = pick.bossName;
    }
    const hpMax = defaultBossHp(weekKey);
    const startedAt = Date.now();
    return {
        spawnId,
        weekKey,
        aiId,
        bossName,
        hpMax,
        hpRemaining: hpMax,
        scaleFactor: 1 + Math.min(53, parseInt(weekKey.split('-W')[1] ?? '1', 10)) * 0.04,
        damageByPlayer: {},
        attemptsByPlayer: {},
        startedAt,
        expiresAt: startedAt + WEEKLY_BOSS_LIFETIME_MS,
    };
}

async function loadOrInitBoss(): Promise<WeeklyBossState | null> {
    // ⚠ Admin-only spawn model: the boss is NEVER auto-created here.
    // Previously this function would auto-build a fresh boss whenever
    // no state existed for the current ISO week, but the project owner
    // wants full control over cadence — they decide "what's been a week"
    // and trigger spawns via POST { kind: "reset" } from the admin panel.
    // GET requests therefore return whatever state is in KV (or null if
    // no boss has ever been spawned).
    const existing = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
    if (!existing) return null;
    // Old saves predate expiresAt — backfill so the despawn logic has
    // something to compare against. Treats any pre-expiresAt boss as if
    // it started at its recorded startedAt.
    if (!existing.expiresAt) {
        existing.expiresAt = (existing.startedAt ?? Date.now()) + WEEKLY_BOSS_LIFETIME_MS;
    }
    return existing;
}

// Distribute rewards once the 72-hour boss window has elapsed. Idempotent + crash-resumable
// (audit #25):
//   1. Under the boss-lock, COMPUTE the distributionSummary (once) and persist
//      it WITHOUT setting rewardsDistributed. The reward amounts are frozen at
//      this point so a re-run never recomputes a different payout.
//   2. Outside the boss-lock, credit each contributor's save. Each successful
//      credit appends the player's name to creditedPlayers and persists it,
//      so a credit is recorded the moment it lands. Already-credited players
//      are skipped on re-entry — re-runs only retry the ones that didn't land.
//   3. Once every summary entry is credited, flip rewardsDistributed = true.
// If the process dies mid-credit, the next GET/POST re-enters and finishes the
// remaining credits instead of marking distributed up-front and stranding them.
async function distributeRewardsIfExpired(boss: WeeklyBossState): Promise<WeeklyBossState> {
    if (boss.rewardsDistributed) return boss;
    if (Date.now() < boss.expiresAt) return boss;

    const distributionSpawnId = weeklyBossSpawnIdentity(boss);
    let summary: WeeklyBossRewardEntry[] | null = null;
    let finalBoss: WeeklyBossState = boss;

    // Phase 1 — compute + freeze the summary under the boss-lock (idempotent).
    await withKvLock(WEEKLY_BOSS_STATE_KEY, async () => {
        const fresh = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
        if (!fresh) return;
        if (weeklyBossSpawnIdentity(fresh) !== distributionSpawnId) {
            finalBoss = fresh;
            return;
        }
        if (fresh.rewardsDistributed) {
            finalBoss = fresh;
            return;
        }
        if (Date.now() < fresh.expiresAt) {
            // Lost the expiry race — someone else extended somehow. Bail.
            finalBoss = fresh;
            return;
        }

        // Already computed on a prior (crashed) run — resume with the FROZEN
        // summary so payouts don't change between attempts.
        if (Array.isArray(fresh.distributionSummary) && fresh.distributionSummary.length >= 0 && fresh.distributedAt) {
            summary = fresh.distributionSummary;
            finalBoss = fresh;
            return;
        }

        const computed = computeWeeklyBossRewardEntries(fresh);

        const updated: WeeklyBossState = {
            ...fresh,
            // NOT distributed yet — only after all credits succeed (phase 3).
            distributedAt: Date.now(),
            distributionSummary: computed,
            creditedPlayers: Array.isArray(fresh.creditedPlayers) ? fresh.creditedPlayers : [],
        };
        await kv.set(WEEKLY_BOSS_STATE_KEY, updated);
        summary = computed;
        finalBoss = updated;
    }, { failClosed: true });

    if (!summary) return finalBoss;

    // Phase 2 — credit each contributor outside the boss-lock. Per-save locks
    // are independent of the boss-lock and only serialize that player's own
    // concurrent saves. Bots / dead players (no save row) are marked credited
    // (nothing to pay) so they don't block phase-3 completion forever.
    const alreadyCredited = new Set<string>(finalBoss.creditedPlayers ?? []);
    const newlyCredited: string[] = [];
    const weekKey = finalBoss.weekKey;
    // Era contribution is weekly even if staff replace the active generation.
    try {
        const counted = await kv.set(`era:boss-counted:${weekKey}`, true, { nx: true, ex: 35 * 24 * 60 * 60 });
        if (counted) await bumpEraContribution('bossKills');
    } catch { /* best-effort */ }
    for (const entry of summary as WeeklyBossRewardEntry[]) {
        if (alreadyCredited.has(entry.name)) continue;
        try {
            // Exactly-once is proven by a receipt committed in the same save
            // write as the payout. A separate NX reservation is not sufficient:
            // a process stop between that reservation and this write
            // permanently burns the reward. The same receipt makes re-running
            // the credit after a lost compare-and-set pay it once.
            const did = await retryOnSaveVersionConflict(async () => {
                const credited = await mutatePlayerSave<{ newlyApplied: boolean }>(entry.name, ({ character: freshChar }) => {
                    // Character XP is retired: contributors receive a flat weekly
                    // stat-pool grant. The helper commits that grant, items, ryo,
                    // and its idempotency receipt in this one player-save write.
                    const applied = applyWeeklyBossReward(
                        freshChar,
                        weekKey,
                        finalBoss.aiId,
                        entry,
                        Date.now(),
                    );
                    if (applied.alreadyApplied) return { ok: true, write: false, character: freshChar, value: { newlyApplied: false } };
                    // A duplicate Cinder pays Fate Shards instead of the relic.
                    const shardsPaid = Math.max(0, (Number(applied.character.fateShards) || 0) - (Number(freshChar.fateShards) || 0));
                    return {
                        ok: true,
                        character: applied.character,
                        value: { newlyApplied: true },
                        afterCommit: () => recordWeeklyBossPayout(weekKey, entry.name, entry.ryo, shardsPaid),
                    };
                });
                // No save → nothing to credit; count as done.
                return credited.ok
                    ? { complete: true, newlyApplied: credited.value.newlyApplied, character: credited.character as Record<string, unknown> | null }
                    : { complete: true, newlyApplied: false, character: null };
            });
            if (did.complete) {
                // Legacy tracking (ENABLE_LEGACY): the weekly boss is the live
                // source for boss/event legacy proof — contribution damage,
                // top-10 placements, event participation, and (for the MVP) a
                // server-history first-clear. The stable receipt is retried
                // even when the save payout was already applied. We do not mark
                // the contributor credited until both writes are durable.
                if (did.character) {
                    const legacyDelivered = await bumpLegacyStats(entry.name, {
                        bossContribution: Math.max(0, Math.floor(entry.damage ?? 0)),
                        eventCompletions: 1,
                        ...(entry.rank <= 10 ? { weeklyBossTop10: 1, eliteKills: 5 } : {}),
                        ...(entry.isMvp ? { firstClears: 1 } : {}),
                    }, {
                        characterForBootstrap: did.character,
                        receiptId: `weekly-boss:${weekKey}:${entry.name}`,
                    });
                    if (!legacyDelivered) throw new Error('weekly-boss-legacy-delivery-pending');
                }
                newlyCredited.push(entry.name);
            }
        } catch (err) {
            // Leave this player OUT of creditedPlayers so a later run retries.
            console.warn(`[weekly-boss] credit ${entry.name} failed (will retry):`, err);
        }
    }

    // Phase 3 — persist receipts and, if everyone is now credited, flip the
    // distributed flag. Done under the boss-lock to avoid clobbering a
    // concurrent crediting pass.
    if (newlyCredited.length > 0 || !finalBoss.rewardsDistributed) {
        await withKvLock(WEEKLY_BOSS_STATE_KEY, async () => {
            const fresh = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
            if (!fresh) return;
            if (weeklyBossSpawnIdentity(fresh) !== distributionSpawnId) {
                finalBoss = fresh;
                return;
            }
            const credited = new Set<string>([...(fresh.creditedPlayers ?? []), ...newlyCredited]);
            const summaryNames = (fresh.distributionSummary ?? summary ?? []).map(e => e.name);
            const allDone = summaryNames.every(n => credited.has(n));
            const updated: WeeklyBossState = {
                ...fresh,
                creditedPlayers: [...credited],
                rewardsDistributed: allDone ? true : fresh.rewardsDistributed,
            };
            await kv.set(WEEKLY_BOSS_STATE_KEY, updated);
            finalBoss = updated;
        }, { failClosed: true });
    }

    return finalBoss;
}


type WeeklyBossResetOutcome =
    | { kind: 'spawned'; boss: WeeklyBossState }
    | { kind: 'stale'; boss: WeeklyBossState | null }
    | { kind: 'distribution-pending'; boss: WeeklyBossState }
    | { kind: 'unavailable' };

const WEEKLY_BOSS_RESET_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function announceWeeklyBossSpawn(boss: WeeklyBossState): Promise<void> {
    const spawnId = weeklyBossSpawnIdentity(boss);
    const delivered = await announce({
        type: 'weekly_boss',
        importance: 'high',
        title: `⚔️ Weekly Boss: ${boss.bossName ?? 'A great enemy'} has appeared!`,
        message: `${boss.bossName ?? 'A fearsome boss'} is available until ${new Date(boss.expiresAt).toISOString()}. Compete by dealing damage. When the event ends, rewards are delivered automatically: ryo and stat points for ranked participants, Weekly Boss Cores for the top 10, and Dungeon Keys for the top 25. Open Central Hub → World Bosses → Weekly. Weekly reward limits apply.`,
        meta: { spawnId, aiId: boss.aiId, weekKey: boss.weekKey, expiresAt: boss.expiresAt },
    }, { receiptId: `weekly-boss-spawn:${spawnId}` });
    if (!delivered) throw new Error(`Weekly Boss ${spawnId} was committed but its herald is still pending.`);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    if (req.method === 'GET') {
        // Recovery discovery is intentionally a safe-method, authenticated,
        // no-store read. Keep it ahead of loadOrInitBoss()/expiry distribution:
        // even those otherwise-helpful writes would violate probe semantics.
        if (req.query.recoverFight === '1') {
            const identity = await authedPlayerOrAdmin(req, undefined, { allowContentAdmin: true });
            if (!identity) return res.status(401).json({ error: 'Authentication required.' });
            const boss = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
            res.setHeader('Cache-Control', 'private, no-store');
            if (!boss) {
                return res.status(404).json({
                    error: 'No interrupted Weekly Boss fight is available.',
                    code: 'weekly-boss-recovery-not-found',
                });
            }
            const requestedWeekKey = typeof req.query.weekKey === 'string' ? req.query.weekKey : '';
            const actorName = identity.admin ? WEEKLY_BOSS_ADMIN_ACTOR : identity.name;
            const recovery = await probeWeeklyBossRecovery(actorName, boss);
            // A reload can lose the run id between recording the score and
            // saving the player. Only that finished run survives the deadline.
            const closed = boss.rewardsDistributed || Date.now() >= (boss.expiresAt ?? boss.startedAt + WEEKLY_BOSS_LIFETIME_MS);
            if ((requestedWeekKey && requestedWeekKey !== boss.weekKey)
                || (closed && (recovery?.state !== 'ready' || recovery.session.status !== 'done'
                    || !recovery.session.terminalEvidence || !Number.isFinite(boss.bankedRunDamage?.[recovery.runId])))) {
                return res.status(409).json({
                    error: closed ? 'No interrupted Weekly Boss result is available.' : 'That Weekly Boss fight is no longer recoverable.',
                    code: 'weekly-boss-recovery-stale',
                });
            }
            if (!recovery) {
                return res.status(404).json({
                    error: 'No interrupted Weekly Boss fight is available.',
                    code: 'weekly-boss-recovery-not-found',
                });
            }
            if (recovery.state === 'prepared') {
                return res.status(409).json({
                    error: 'Your accepted Weekly Boss fight still needs finalization.',
                    code: 'weekly-boss-recovery-needs-finalization',
                    runId: recovery.runId,
                });
            }
            return res.status(200).json({
                ok: true,
                replayed: true,
                runId: recovery.runId,
                session: recovery.session,
                character: recovery.character,
                _saveVersion: recovery.saveVersion,
                expiresInSeconds: WEEKLY_BOSS_RUN_TTL_SECONDS,
            });
        }

        let boss = await loadOrInitBoss();
        // Run the expiry check on read so the leaderboard reflects the
        // post-distribution state even if no one has attacked since the
        // 72-hour mark passed. Distribution is a no-op if already done.
        if (boss) boss = await distributeRewardsIfExpired(boss);
        res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=5');
        return res.status(200).json({
            boss: publicWeeklyBossState(boss),
            fightEnabled: true,
            fightDisabledReason: null,
        });
    }

    if (req.method === 'POST') {
        const identity = await authedPlayerOrAdmin(req);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        try {
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
            const { kind, weekKey } = body as { kind?: string; weekKey?: string };

            // reset CREATES or replaces the boss, so it must run BEFORE the
            // "no boss spawned" guard below — otherwise the very first spawn on a
            // fresh server (no state in KV yet) can never bootstrap: loadOrInitBoss
            // returns null → the guard 409s → the reset branch is never reached.
            if (kind === 'reset') {
                if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin only.' });
                const hasExpectedSpawnId = Object.prototype.hasOwnProperty.call(body, 'expectedSpawnId');
                const expectedRaw = (body as { expectedSpawnId?: unknown }).expectedSpawnId;
                const requestedRaw = (body as { requestedSpawnId?: unknown }).requestedSpawnId;
                if (!hasExpectedSpawnId) {
                    return res.status(400).json({
                        error: 'Expected Weekly Boss spawn identity is required.',
                        code: 'weekly-boss-reset-expected-required',
                    });
                }
                const expectedSpawnId = expectedRaw === null
                    ? null
                    : (typeof expectedRaw === 'string' && expectedRaw.trim() && expectedRaw.trim().length <= 128
                        ? expectedRaw.trim()
                        : undefined);
                if (expectedSpawnId === undefined) {
                    return res.status(400).json({
                        error: 'Invalid expected Weekly Boss spawn identity.',
                        code: 'weekly-boss-reset-expected-invalid',
                    });
                }
                const requestedSpawnId = typeof requestedRaw === 'string' && WEEKLY_BOSS_RESET_ID_PATTERN.test(requestedRaw.trim())
                    ? requestedRaw.trim().toLowerCase()
                    : null;
                if (!requestedSpawnId) {
                    return res.status(400).json({
                        error: 'A valid Weekly Boss reset request identity is required.',
                        code: 'weekly-boss-reset-request-invalid',
                    });
                }

                // Settle an expired generation before attempting replacement.
                // A stale request never gets to settle or mutate the generation
                // that replaced the one it observed.
                const observed = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
                const observedSpawnId = observed ? weeklyBossSpawnIdentity(observed) : null;
                if (observedSpawnId !== expectedSpawnId && observedSpawnId !== requestedSpawnId) {
                    return res.status(409).json({
                        error: 'Weekly Boss changed before reset. Refresh and try again.',
                        code: 'weekly-boss-reset-stale-generation',
                        boss: publicWeeklyBossState(observed),
                    });
                }
                if (observed && Date.now() >= observed.expiresAt && !observed.rewardsDistributed) {
                    try {
                        await distributeRewardsIfExpired(observed);
                    } catch (error) {
                        if (error instanceof LockContendedError) {
                            return res.status(409).json({
                                error: 'Weekly Boss distribution is already in progress. Retry shortly.',
                                code: 'weekly-boss-reset-distribution-in-progress',
                            });
                        }
                        throw error;
                    }
                }

                let outcome: WeeklyBossResetOutcome;
                try {
                    outcome = await withKvLock<WeeklyBossResetOutcome>(WEEKLY_BOSS_STATE_KEY, async () => {
                        const current = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
                        const currentSpawnId = current ? weeklyBossSpawnIdentity(current) : null;
                        // The requested spawn identity is the durable reset
                        // receipt. A committed response-loss retry replays the
                        // exact boss and repairs its idempotent herald before
                        // considering the now-stale predecessor expectation.
                        if (current && currentSpawnId === requestedSpawnId) {
                            await announceWeeklyBossSpawn(current);
                            return { kind: 'spawned', boss: current };
                        }
                        if (currentSpawnId !== expectedSpawnId) return { kind: 'stale', boss: current };
                        if (current && Date.now() >= current.expiresAt && !current.rewardsDistributed) {
                            return { kind: 'distribution-pending', boss: current };
                        }
                        const next = await buildFreshBossState(isoWeekKey(), requestedSpawnId);
                        if (!next) return { kind: 'unavailable' };
                        await kv.set(WEEKLY_BOSS_STATE_KEY, next);

                        // Keep herald ordering inside the same generation lock. A
                        // competing reset cannot replace this spawn and then let an
                        // older continuation announce it afterward. The spawn ID is
                        // also the announcement receipt, making retries idempotent.
                        await announceWeeklyBossSpawn(next);
                        return { kind: 'spawned', boss: next };
                    }, { failClosed: true, ttlSec: 30, maxAttempts: 8 });
                } catch (error) {
                    if (error instanceof LockContendedError) {
                        return res.status(409).json({
                            error: 'Another Weekly Boss reset is already in progress. Refresh and try again.',
                            code: 'weekly-boss-reset-in-progress',
                        });
                    }
                    throw error;
                }
                if (outcome.kind === 'stale') {
                    return res.status(409).json({
                        error: 'Weekly Boss changed before reset. Refresh and try again.',
                        code: 'weekly-boss-reset-stale-generation',
                        boss: publicWeeklyBossState(outcome.boss),
                    });
                }
                if (outcome.kind === 'distribution-pending') {
                    return res.status(409).json({
                        error: 'Expired Weekly Boss rewards are still pending. Retry after distribution completes.',
                        code: 'weekly-boss-reset-distribution-pending',
                        boss: publicWeeklyBossState(outcome.boss),
                    });
                }
                if (outcome.kind === 'unavailable') return res.status(409).json({ error: 'No AI available for reset.' });
                return res.status(200).json({ boss: publicWeeklyBossState(outcome.boss) });
            }

            let boss = await loadOrInitBoss();
            if (!boss) return res.status(409).json({ error: 'No boss is currently spawned. An admin needs to hit "Spawn Now" in the admin panel.' });
            if (weekKey && weekKey !== boss.weekKey) return res.status(409).json({ error: 'Stale week: the boss has reset.' });

            // Closing freezes new contributions. The player may still read a paid
            // summary or finish a save for damage already banked under the boss lock.
            if (Date.now() >= boss.expiresAt || boss.rewardsDistributed) {
                const spawn = weeklyBossSpawnIdentity(boss);
                boss = await distributeRewardsIfExpired(boss);
                if (weeklyBossSpawnIdentity(boss) !== spawn) {
                    return res.status(409).json({ error: 'The Weekly Boss has changed.', boss: publicWeeklyBossState(boss) });
                }
                if (kind !== 'logFight' && !(kind === 'claim' && boss.rewardsDistributed)) {
                    return res.status(409).json({
                        error: boss.rewardsDistributed ? 'Boss despawned. Rewards have been distributed.' : 'Boss despawned. Rewards are still being delivered.',
                        boss: publicWeeklyBossState(boss),
                    });
                }
            }

            const actorName = identity.admin ? WEEKLY_BOSS_ADMIN_ACTOR : identity.name;
            if (kind === 'damage' || kind === 'logFightLegacy') {
                return res.status(410).json({
                    error: 'Client-reported Weekly Boss damage has been retired. Start a server-authoritative fight instead.',
                    code: 'weekly-boss-client-damage-retired',
                });
            }

            if (kind === 'startFight' || kind === 'resumeFight') {
                const recoveryOnly = kind === 'resumeFight';
                if (!recoveryOnly && body.spawnId !== undefined && body.spawnId !== weeklyBossSpawnIdentity(boss)) {
                    return res.status(409).json({ error: 'The weekly boss has changed. Check the map before engaging again.', code: 'weekly-boss-changed' });
                }
                const requestedRunId = recoveryOnly ? String(body.runId ?? '').slice(0, 96) : '';
                if (recoveryOnly && !requestedRunId) {
                    return res.status(400).json({ error: 'Missing Weekly Boss run.', code: 'weekly-boss-recovery-run-required' });
                }
                if (!recoveryOnly && !identity.admin && await findTowerBattleStartConflict([actorName])) {
                    return res.status(409).json(towerBattleActiveErrorBody());
                }
                const activeKey = weeklyBossActiveRunKey(actorName, boss.startedAt);
                const started = await withKvLock(activeKey, async () => {
                    let runId = await kv.get<string>(activeKey);
                    if (recoveryOnly && runId !== requestedRunId) {
                        return { status: 404 as const, body: {
                            error: 'No matching interrupted Weekly Boss fight is available.',
                            code: 'weekly-boss-recovery-not-found',
                        } };
                    }
                    let run = runId ? await kv.get<WeeklyBossAuthoritativeRun>(weeklyBossRunKey(runId)) : null;
                    let session = runId ? await readSoloPveSession(runId) : null;

                    const sameSpawn = Boolean(runId && isCurrentWeeklyBossRun({
                        activeRunId: runId,
                        run,
                        session,
                        playerName: actorName,
                        boss: boss!,
                    }));
                    if (runId && (!sameSpawn || run?.settledAt)) {
                        if (recoveryOnly) {
                            return { status: 404 as const, body: {
                                error: 'No matching interrupted Weekly Boss fight is available.',
                                code: 'weekly-boss-recovery-not-found',
                            } };
                        }
                        await kv.del(activeKey);
                        runId = null;
                        run = null;
                        session = null;
                    }

                    // A resume-only request may finish the already-persisted
                    // prepared saga below, but it can never enter the creation
                    // branch and mint a run from stale client-side blockers.
                    if (recoveryOnly && (!run || !session)) {
                        return { status: 404 as const, body: {
                            error: 'No matching interrupted Weekly Boss fight is available.',
                            code: 'weekly-boss-recovery-not-found',
                        } };
                    }

                    // A NEW attempt settles every other fight this player is
                    // holding before it is sealed from the save
                    // (api/pve/_held-fights.ts). Reconnecting to the run already
                    // sealed (below) does not.
                    if (!run || !session) {
                        // Movement after entry never strands a paid fight. For a
                        // fresh attempt, verify the saved location before settling
                        // any held battles or reserving an attempt.
                        if (!identity.admin) {
                            const save = await kv.get<{ currentSector?: number }>(`save:${actorName}`);
                            const position = weeklyBossRoamState(boss, Date.now());
                            if (save && (!position?.active || Number(save.currentSector) !== position.currentSector)) {
                                return { status: 409 as const, body: { code: 'weekly-boss-moved',
                                    error: position?.active ? `The weekly boss is in Sector ${position.currentSector}. Find it there to challenge it.`
                                        : 'The weekly boss is no longer roaming.' } };
                            }
                        }
                        const held = await settleHeldFights(actorName);
                        if (!held.ok) return { status: 409 as const, body: { error: held.error, errorCode: held.reason } };
                    }

                    // Validate and seed the fight against the save with its idle
                    // recovery projected (F13). The stored row trails the player's
                    // real vitals by however long it has been since their last
                    // save, so a raw read refused a challenger who had already
                    // regained the stamina and started them on stale HP. The
                    // locked stamina charge below settles the same recovery.
                    const storedActorSave = await kv.get<Record<string, unknown>>(`save:${actorName}`);
                    const settledActorSave = storedActorSave
                        ? settleVitalsRegen(storedActorSave, { now: Date.now(), battleLocked: await battleLockedFor(actorName) }).record
                        : storedActorSave;
                    const actorSave = await augmentSaveWithForgedDefs(settledActorSave);
                    const actorChar = actorSave?.character as Record<string, unknown> | undefined;
                    // What the client gets back as its character: settled, but without
                    // fight-only projections (the clan blade in the hand slot).
                    const clientChar = settledActorSave?.character as Record<string, unknown> | undefined;
                    if (!actorSave || !actorChar || !clientChar) return { status: 404 as const, body: { error: 'Player save not found.' } };

                    // A lost HTTP response or browser reload reconnects to the
                    // same ready run. No second attempt or stamina debit occurs.
                    if (run && session && run.startState !== 'prepared') {
                        return { status: 200 as const, body: {
                            ok: true,
                            replayed: true,
                            runId: run.runId,
                            session,
                            character: clientChar,
                            _saveVersion: Number(actorSave._saveVersion ?? 0),
                            expiresInSeconds: WEEKLY_BOSS_RUN_TTL_SECONDS,
                        } };
                    }

                    if (!run || !session) {
                        // F2: a fight-committing entry point, so it needs the
                        // shared incapacitation gate. buildSoloPveAiEncounter
                        // seeds `hp: currentHp` with no floor of 1, so a
                        // hospitalized challenger enters at 0 HP and the engine
                        // resolves the run as a loss on the first turn — after
                        // an attempt has been reserved and 20 stamina debited.
                        // Weekly attempts are the scarcest entry in the game:
                        // they do not return until the next spawn.
                        //
                        // Deliberately INSIDE the fresh-build branch. The replay
                        // reconnect above returns an already-paid run, and
                        // refusing that would strand it — the same mistake F3
                        // fixed on the Hollow Gate dive.
                        if (!identity.admin && isIncapacitated(actorChar)) {
                            return { status: 409 as const, body: {
                                error: 'You are in the hospital. Recover before challenging the weekly boss.',
                                errorCode: 'hospitalized',
                            } };
                        }
                        const used = boss!.attemptsByPlayer?.[actorName] ?? 0;
                        if (!identity.admin && used >= WEEKLY_BOSS_MAX_ATTEMPTS) {
                            return { status: 429 as const, body: { error: `Locked out. You've used your ${WEEKLY_BOSS_MAX_ATTEMPTS} attempts for this boss spawn.` } };
                        }
                        if (!identity.admin && Number(actorChar.stamina ?? 0) < 20) {
                            return { status: 400 as const, body: { error: 'You need at least 20 stamina to challenge the weekly boss.' } };
                        }

                        const profile = (await loadAdminAiObjects()).get(boss!.aiId) ?? null;
                        runId = `weekly-${randomUUID().replace(/-/g, '')}`;
                        const now = Date.now();
                        const enemyTemplate = weeklyBossChallengeProfile(profile, { id: boss!.aiId, name: boss!.bossName });
                        session = buildSoloPveAiEncounter({
                            sessionId: runId,
                            playerName: actorName,
                            save: actorSave,
                            now,
                            profile: enemyTemplate,
                            admin: await loadAdminCombatContent(),
                            hostLoadout: body.hostLoadout && typeof body.hostLoadout === 'object' ? body.hostLoadout : undefined,
                            difficultyMode: false,
                            encounter: {
                                kind: 'weekly-boss',
                                id: boss!.weekKey,
                                sourceId: boss!.aiId,
                                bindingId: runId,
                                metadata: { weekKey: boss!.weekKey, bossStartedAt: boss!.startedAt },
                            },
                            environment: { biome: 'central' },
                            weeklyBossRoundBudget: 20,
                            aiTurnPolicy: WEEKLY_BOSS_AI_POLICY,
                            activeTtlSeconds: WEEKLY_BOSS_RUN_TTL_SECONDS,
                        });
                        // Health is simulation metadata only; damage is tracked independently.
                        // Keep the existing baseline for percentage-based mechanics (the
                        // companion damage cap, the AI heal thresholds). Rewards do not read it.
                        session.enemy.hp = session.enemy.maxHp = Math.max(1, Math.floor(Number(boss!.hpMax) || 1));
                        if (!weeklyBossGuardEnabled() && session.weeklyBossGuard) session.weeklyBossGuard.mechanicsEnabled = false;
                        run = {
                            runId,
                            playerName: actorName,
                            weekKey: boss!.weekKey,
                            aiId: boss!.aiId,
                            bossStartedAt: boss!.startedAt,
                            initialBossHp: session.enemy.hp,
                            createdAt: now,
                            startState: 'prepared',
                        };
                        // Persist the prepared session and active pointer before
                        // any debit. A crash from this point is resumable.
                        await writeSoloPveSession(session);
                        await kv.set(weeklyBossRunKey(runId), run, { ex: WEEKLY_BOSS_RUN_TTL_SECONDS });
                        await kv.set(activeKey, runId, { ex: WEEKLY_BOSS_RUN_TTL_SECONDS });
                    }

                    const reserved = await withKvLock(WEEKLY_BOSS_STATE_KEY, async () => {
                        const fresh = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
                        if (!fresh || fresh.weekKey !== run!.weekKey || fresh.startedAt !== run!.bossStartedAt
                            || weeklyBossSpawnIdentity(fresh) !== weeklyBossSpawnIdentity(boss!)
                            || fresh.rewardsDistributed || Date.now() >= fresh.expiresAt) return null;
                        const applied = reserveWeeklyBossAttemptReceipt(fresh, run!.runId, actorName, !identity.admin);
                        if (applied && !applied.replayed) await kv.set(WEEKLY_BOSS_STATE_KEY, applied.boss);
                        return applied;
                    }, { failClosed: true });
                    if (!reserved) {
                        // Also retires the fight's battle-state projection, which a
                        // bare delete left behind (see discardFailedStart).
                        await discardFailedStart({ playerName: actorName, sessionId: run.runId, keys: [weeklyBossRunKey(run.runId)],
                            ifEqual: [{ key: activeKey, value: run.runId }] });
                        return { status: 409 as const, body: { error: 'The boss reset or your attempts were already used.' } };
                    }
                    let updatedCharacter = clientChar;
                    let saveVersion = Number(actorSave._saveVersion ?? 0);
                    if (!identity.admin) {
                        // The stamina check reads the save with its idle recovery
                        // settled, so stamina regained since the last save counts.
                        // The start receipt commits with the debit, so re-running
                        // the charge after a lost compare-and-set debits once.
                        const staminaCharge = await retryOnSaveVersionConflict(async () => {
                            const charged = await mutatePlayerSave<null>(actorName, ({ character: freshChar }) => {
                                const startReceiptId = `weekly-start-${run!.runId}`;
                                const startFingerprint = `${run!.weekKey}:${run!.aiId}:${run!.bossStartedAt}`;
                                const inspected = inspectSettlementReceipt(freshChar, startReceiptId, startFingerprint);
                                if (inspected.status === 'replay') return { ok: true, write: false, character: freshChar, value: null };
                                if (inspected.status !== 'fresh') return { ok: false, status: 409, error: 'The start receipt is unreadable.' };
                                if (Number(freshChar.stamina ?? 0) < 20) return { ok: false, status: 409, error: 'Not enough stamina.' };
                                const nextChar = appendSettlementReceipt(
                                    { ...freshChar, stamina: Number(freshChar.stamina ?? 0) - 20 },
                                    inspected.receipts,
                                    {
                                        requestId: startReceiptId,
                                        fingerprint: startFingerprint,
                                        value: { kind: 'weekly-boss-start', stamina: 20 },
                                        settledAt: Date.now(),
                                    },
                                );
                                return { ok: true, character: nextChar, value: null };
                            }, { ownSoloBattle: run!.runId });
                            return charged.ok ? { character: charged.character, saveVersion: charged._saveVersion } : null;
                        });
                        if (!staminaCharge) {
                            await withKvLock(WEEKLY_BOSS_STATE_KEY, async () => {
                                const fresh = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
                                if (fresh) await kv.set(WEEKLY_BOSS_STATE_KEY, rollbackWeeklyBossAttemptReceipt(fresh, run!.runId, actorName));
                            }, { failClosed: true });
                            await discardFailedStart({ playerName: actorName, sessionId: run.runId, keys: [weeklyBossRunKey(run.runId)],
                                ifEqual: [{ key: activeKey, value: run.runId }] });
                            return { status: 409 as const, body: { error: 'Stamina changed before the fight could start. Try again.' } };
                        }
                        updatedCharacter = staminaCharge.character;
                        saveVersion = staminaCharge.saveVersion;
                        session.player.stamina = Math.max(0, Number(updatedCharacter.stamina ?? 0));
                    }

                    await writeSoloPveSession(session);
                    run = { ...run, startState: 'ready' };
                    await kv.set(weeklyBossRunKey(run.runId), run, { ex: WEEKLY_BOSS_RUN_TTL_SECONDS });
                    await kv.set(activeKey, run.runId, { ex: WEEKLY_BOSS_RUN_TTL_SECONDS });
                    return { status: 200 as const, body: {
                        ok: true,
                        runId: run.runId,
                        session,
                        character: updatedCharacter,
                        _saveVersion: saveVersion,
                        expiresInSeconds: WEEKLY_BOSS_RUN_TTL_SECONDS,
                    } };
                }, { failClosed: true, ttlSec: 30 });
                return res.status(started.status).json(started.body);
            }

            if (kind === 'logFight') {
                const runId = String(body.runId ?? '').slice(0, 96);
                if (!runId) return res.status(400).json({ error: 'Missing Weekly Boss run.' });

                const result = await withKvLock(weeklyBossRunKey(runId), async () => {
                    const run = await kv.get<WeeklyBossAuthoritativeRun>(weeklyBossRunKey(runId));
                    if (!run || run.runId !== runId) return { status: 404 as const, body: { error: 'Weekly Boss run not found or expired.' } };
                    if (!identity.admin && run.playerName !== actorName) return { status: 403 as const, body: { error: 'That Weekly Boss run belongs to another player.' } };
                    if (run.settledAt) {
                        const current = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY) ?? boss!;
                        const session = await readSoloPveSession(runId);
                        const sameBoss = current.weekKey === run.weekKey && current.aiId === run.aiId && current.startedAt === run.bossStartedAt;
                        const receipt = session?.sessionId === runId && session.ownerSlug === run.playerName ? session.terminalEvidence?.receipt : undefined;
                        const damage = run.settledDamage ?? receipt?.rewards?.damage ?? (sameBoss ? current.bankedRunDamage?.[runId] : undefined);
                        const dealt = Math.max(0, Math.floor(Number(damage) || 0));
                        const closed = !sameBoss || !!current.rewardsDistributed || Date.now() >= current.expiresAt;
                        const save = await kv.get<Record<string, unknown>>(`save:${run.playerName}`);
                        return { status: 200 as const, body: { ok: true, runId, closed, alreadySettled: true, boss: publicWeeklyBossState(current), dealt, attemptsUsed: current.attemptsByPlayer?.[run.playerName] ?? 0,
                            ...(save?.character ? { character: save.character, _saveVersion: save._saveVersion } : {}),
                        } };
                    }
                    const session = await readSoloPveSession(runId);
                    const validation = validateAuthoritativeWeeklyBossRun({
                        run,
                        session,
                        playerName: actorName,
                        admin: identity.admin,
                        boss: { weekKey: boss!.weekKey, aiId: boss!.aiId, startedAt: boss!.startedAt },
                    });
                    if (!validation.ok) {
                        const status = validation.reason === 'wrong-player' || validation.reason === 'not-a-member' ? 403
                            : validation.reason === 'stale-boss' ? 409
                            : validation.reason === 'not-finished' ? 400
                            : validation.reason === 'missing-boss' ? 500
                            : 404;
                        return { status, body: { error: `Weekly Boss settlement rejected: ${validation.reason}.` } };
                    }
                    const logged = validation.damage;
                    const banked = await withKvLock(WEEKLY_BOSS_STATE_KEY, async () => {
                        const fresh = await kv.get<WeeklyBossState>(WEEKLY_BOSS_STATE_KEY);
                        if (!fresh || fresh.weekKey !== run.weekKey || fresh.aiId !== run.aiId || fresh.startedAt !== run.bossStartedAt) return null;
                        if ((fresh.rewardsDistributed || Date.now() >= fresh.expiresAt) && !Number.isFinite(fresh.bankedRunDamage?.[runId])) {
                            return { expired: true, boss: fresh };
                        }
                        const applied = applyWeeklyBossRunDamageReceipt(fresh, runId, run.playerName, logged);
                        if (!applied.replayed) await kv.set(WEEKLY_BOSS_STATE_KEY, applied.boss);
                        return applied;
                    }, { failClosed: true });
                    if (!banked) return { status: 409 as const, body: { error: 'Boss despawned or reset before settlement.', boss: publicWeeklyBossState(boss) } };
                    if ('expired' in banked) return { status: 409 as const, body: {
                        error: 'The Weekly Boss event ended before this score was recorded.',
                        code: 'weekly-boss-score-expired', runId, boss: publicWeeklyBossState(banked.boss),
                    } };
                    const settlementId = `weeklyboss-${runId}`.slice(0, 80);
                    const fingerprint = `${run.weekKey}:${run.aiId}:${run.bossStartedAt}`;
                    // The attempt's HP lands ONCE across this settle and the
                    // generic pve-outcome path (the lapse reconciler,
                    // /api/pve/fight-outcome), which writes it from the same
                    // session. Both used to, so a late second write set HP back
                    // up to the attempt's end value.
                    const markedSettled = await readPveOutcomeMarker(session!, run.playerName);
                    let bodyWritten = false;
                    const usage = await mutatePlayerSave(run.playerName, ({ character }) => {
                        bodyWritten = false;
                        const inspected = inspectSettlementReceipt(character, settlementId, fingerprint);
                        if (inspected.status === 'conflict' || inspected.status === 'invalid') {
                            return { ok: false as const, status: 409, error: 'weekly-boss-receipt-conflict' };
                        }
                        if (inspected.status === 'replay') return { ok: true as const, character, value: { replayed: true } };
                        const charged = applySoloPveUsageCosts(character, session!);
                        const physical = applyPveOutcomeBodyOnce({ character: charged, session: session!, playerName: run.playerName, now: Date.now(), markedSettled });
                        bodyWritten = physical.bodyWritten;
                        return {
                            ok: true as const,
                            // The body may have stamped the generic receipt: append to
                            // ITS list, not the one read before it.
                            character: appendSettlementReceipt(physical.character, inspectSettlementReceipt(physical.character, settlementId, fingerprint).receipts, {
                                requestId: settlementId,
                                fingerprint,
                                value: { damage: banked.damage },
                                settledAt: Date.now(),
                            }),
                            value: { replayed: false },
                        };
                    });
                    if (!usage.ok) return { status: usage.status, body: { error: 'Weekly Boss usage settlement could not be committed.' } };
                    if (bodyWritten) await markPveOutcomeSettled(session!, run.playerName, Date.now());
                    await writeSoloPveSession(withSoloPveSettlementReceipt(session!, {
                        kind: 'weekly-boss',
                        id: runId,
                        settledAt: Date.now(),
                        rewards: { damage: banked.damage },
                    }));
                    await kv.set(weeklyBossRunKey(runId), { ...run, settledAt: Date.now(), settledDamage: banked.damage }, { ex: WEEKLY_BOSS_RUN_TTL_SECONDS });
                    const activeKey = weeklyBossActiveRunKey(run.playerName, run.bossStartedAt);
                    await withKvLock(activeKey, async () => {
                        if (await kv.get<string>(activeKey) === runId) await kv.del(activeKey);
                    }, { failClosed: true }).catch(() => undefined);
                    return { status: 200 as const, body: {
                        ok: true,
                        runId,
                        closed: !!banked.boss.rewardsDistributed || Date.now() >= banked.boss.expiresAt,
                        boss: publicWeeklyBossState(banked.boss),
                        dealt: banked.damage,
                        alreadySettled: banked.replayed && usage.value.replayed,
                        attemptsUsed: banked.boss.attemptsByPlayer?.[run.playerName] ?? 0,
                        character: usage.character,
                        _saveVersion: usage._saveVersion,
                    } };
                }, { failClosed: true });
                return res.status(result.status).json(result.body);
            }

            if (kind === 'claim') {
                // Legacy endpoint. Rewards are now auto-distributed at the
                // 72-hour despawn (see distributeRewardsIfExpired). Return the
                // player's summary entry if it exists so old clients can
                // still display it; otherwise tell them rewards aren't ready.
                if (!boss.rewardsDistributed) {
                    return res.status(409).json({ error: 'The boss is still alive. Rewards go out automatically when it despawns.' });
                }
                const entry = (boss.distributionSummary ?? []).find(e => e.name === actorName);
                if (!entry) return res.status(403).json({ error: 'You did not damage this boss.' });
                return res.status(200).json({ boss: publicWeeklyBossState(boss), reward: entry, note: 'Rewards were already credited to your save.' });
            }

            return res.status(400).json({ error: 'Unknown kind.' });
        } catch (err) {
            // A start interrupted by a lost race resumes as a prepared run.
            if (isPlayerSaveVersionConflict(err)) return res.status(503).json(SAVE_VERSION_CONFLICT_REPLY);
            console.error('[weekly-boss]', err);
            return res.status(500).json({ error: 'Internal server error.' });
        }
    }

    return res.status(405).end();
}
