/** Canonical rules shared by the Outpost, world nodes and authoritative settlement. */
import type { ResourceActivity, ResourceFamily, ResourceGrade } from './resource-items';
import type { KunaiCatch } from './kunai-fishing';
import type { KamaCutTally } from './kama-reaping';
import type { SkysplitTally } from './skysplit';
import type { GatheringToolSlot } from './gathering-tool-items';
import type { HarvestCommonId, HarvestTraceId } from './harvesting';
export { RESOURCE_GRADES, RESOURCE_FAMILIES, RESOURCE_ITEMS, TIMBER_WOODS, resourceGradeLabel, resourceItemArt, resourceItemId } from './resource-items';
export type { ResourceActivity, ResourceGrade, ResourceFamily } from './resource-items';
/** Gathers a shared world node allows before it empties and starts its refill
 *  (api/world/_shared-resource-nodes.ts). */
export const RESOURCE_NODE_ATTEMPTS = 3;
export const RESOURCE_REFILL_MS = 10 * 60_000;
export const RESOURCE_ATTEMPT_MS = 90_000;
export const DAILY_SECTOR_EXPLORE_LIMIT = 100;
export const DAILY_RESOURCE_ATTEMPT_LIMIT = 50;
export const RESOURCE_SUCCESS_XP = 5;
export const RESOURCE_FAILURE_XP = 1;
export const RESOURCE_SKILL_XP = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200] as const;
/**
 * The one place an activity names its tool slot and words. Use this instead of
 * `activity === 'mining' ? ... : fishing`, which silently treats every other
 * activity as fishing.
 */
export const RESOURCE_ACTIVITY_INFO: Readonly<Record<ResourceActivity, { slot: GatheringToolSlot; skill: string; tool: string }>> = {
    fishing: { slot: 'fishingPole', skill: 'Fishing', tool: 'fishing kunai' },
    mining: { slot: 'pickaxe', skill: 'Mining', tool: 'pickaxe' },
    harvesting: { slot: 'kama', skill: 'Harvesting', tool: 'harvest kama' },
    woodcutting: { slot: 'axe', skill: 'Woodcutting', tool: 'felling axe' },
};
/** Every activity, in display order. Loop over this instead of naming them. */
export const RESOURCE_ACTIVITIES = Object.keys(RESOURCE_ACTIVITY_INFO) as readonly ResourceActivity[];
const whole = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
export function resourceSkillLevel(xp: unknown): number {
    const value = whole(xp);
    return RESOURCE_SKILL_XP.reduce<number>((level, threshold, i) => value >= threshold ? i + 1 : level, 1);
}
export const resourceGradeUnlock = (level: number): ResourceGrade => level >= 7 ? 3 : level >= 4 ? 2 : level >= 2 ? 1 : 0;
export function resourceSuccessRate(level: number, difficulty: number, performance = 0): number {
    return Math.min(95, Math.max(15, 60 + 5 * (level - difficulty) + Math.min(10, Math.max(0, performance))));
}
const QUALITY_ANCHORS = [
    { level: 1, weights: [100, 0, 0, 0] }, { level: 2, weights: [90, 10, 0, 0] },
    { level: 4, weights: [65, 25, 10, 0] }, { level: 7, weights: [40, 35, 20, 5] },
    { level: 10, weights: [15, 35, 35, 15] },
];
export function resourceQualityWeights(levelRaw: number, ceiling: ResourceGrade): number[] {
    const level = Math.min(10, Math.max(1, levelRaw));
    const low = [...QUALITY_ANCHORS].reverse().find(a => a.level <= level)!;
    const high = QUALITY_ANCHORS.find(a => a.level >= level)!;
    const blend = high.level === low.level ? 0 : (level - low.level) / (high.level - low.level);
    const weights = low.weights.map((w, i) => w + (high.weights[i] - w) * blend);
    const allowed = Math.min(ceiling, resourceGradeUnlock(level));
    for (let i = 3; i > allowed; i--) { weights[allowed] += weights[i]; weights[i] = 0; }
    return weights;
}
export function resourceQuality(level: number, ceiling: ResourceGrade, draw: number): ResourceGrade {
    let remaining = Math.min(0.999999999, Math.max(0, draw)) * 100;
    const weights = resourceQualityWeights(level, ceiling);
    for (let i = 0; i < weights.length; i++) { remaining -= weights[i]; if (remaining < 0) return i as ResourceGrade; }
    return 0;
}
export type ResourceNodeState = { attempts: number; refillAt: number };
export function resourceNodeState(state: ResourceNodeState | undefined, now: number): ResourceNodeState {
    return !state || (state.refillAt > 0 && now >= state.refillAt)
        ? { attempts: 0, refillAt: 0 } : { attempts: Math.min(3, whole(state.attempts)), refillAt: whole(state.refillAt) };
}
export type ResourcePublicAttempt = {
    id: string; nodeId: string; activity: ResourceActivity; startedAt: number; expiresAt: number;
    skillLevel: number; mode: 'active' | 'relaxed'; template: number; hookAt: number; movementSequence: number; toolBroke?: boolean; toolId?: string;
    fishingStyle?: 'kunai';
    fishingShoal?: 'ranked';
    /** The sealed level's mineral. Attempts started before rotation omit it. */
    deposit?: ResourceFamily;
    /** Harvesting: the plant this attempt bloomed with, and the rare find its level allows.
     * Both are already public on the map; the reward draws stay sealed. */
    harvest?: { family: HarvestCommonId; trace?: HarvestTraceId };
    /** Woodcutting: the tree's level, which shapes the Skysplit log. It is already
     * public on the map. The server scores from its own sealed copy, never this one. */
    wood?: { level: 1 | 4 | 7 };
};
export type ResourceReceipt = {
    id: string; activity: ResourceActivity; outcome: 'success' | 'failed' | 'cancelled' | 'expired';
    /** Harvesting pays ungraded ids, so its receipts carry no grade and may carry count 2. */
    itemId?: string; grade?: ResourceGrade; count?: number; xp: number; performance: number; toolBroke: boolean;
    miningFailure?: 'fracture' | 'extraction';
    traceId?: string;
    fishingCatch?: KunaiCatch;
    harvestCuts?: KamaCutTally;
    /** Woodcutting: what the Skysplit run made of the log. */
    woodCuts?: SkysplitTally;
    worldBossEventId?: string;
    settledAt?: number;
};
export type ResourceGatheringState = {
    fishingXp: number; miningXp: number; harvestingXp: number; woodcuttingXp: number; date: string; attemptsToday: number;
    miningAttemptsToday: number; fishingAttemptsToday: number; harvestingAttemptsToday: number; woodcuttingAttemptsToday: number;
    nodes: Record<string, ResourceNodeState>; active?: ResourcePublicAttempt; receipts: ResourceReceipt[];
};
export function readResourceGathering(value: unknown): ResourceGatheringState {
    const raw = (value && typeof value === 'object' ? value : {}) as Partial<ResourceGatheringState>;
    // Saves from before harvesting or woodcutting lack those fields; they read as 0.
    return { fishingXp: whole(raw.fishingXp), miningXp: whole(raw.miningXp), harvestingXp: whole(raw.harvestingXp),
        woodcuttingXp: whole(raw.woodcuttingXp), date: String(raw.date ?? ''),
        miningAttemptsToday: whole(raw.miningAttemptsToday), fishingAttemptsToday: whole(raw.fishingAttemptsToday),
        harvestingAttemptsToday: whole(raw.harvestingAttemptsToday), woodcuttingAttemptsToday: whole(raw.woodcuttingAttemptsToday),
        attemptsToday: whole(raw.attemptsToday), nodes: raw.nodes ?? {}, active: raw.active,
        receipts: Array.isArray(raw.receipts) ? raw.receipts.slice(-100) : [] };
}
export function exploreActionsToday(character: object, now = Date.now()): number {
    const c = character as Record<string, unknown>, day = new Date(now).toISOString().slice(0, 10);
    return c.serverExploreDate === day ? whole(c.serverExploresToday) : 0;
}
export function resourceAttemptsToday(character: object, activity: ResourceActivity, now = Date.now()): number {
    const state = readResourceGathering((character as Record<string, unknown>).resourceGathering);
    return state.date === new Date(now).toISOString().slice(0, 10) ? state[`${activity}AttemptsToday`] : 0;
}
/** Legacy combined statistic only; admission and UI use the independent counters. */
export function resourceActionsToday(character: object, now = Date.now()): number {
    const c = character as Record<string, unknown>, day = new Date(now).toISOString().slice(0, 10);
    const state = readResourceGathering(c.resourceGathering);
    return (c.serverExploreDate === day ? whole(c.serverExploresToday) : 0) + (state.date === day ? state.attemptsToday : 0);
}
