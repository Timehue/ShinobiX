/**
 * Woodcutting rewards (Skysplit). See docs/plans/gear-schematics-plan.md Part A.
 * A tree pays graded Timber, so the grade roll is the shared resourceQuality one.
 * This file only adds what is woodcutting's own: the Heartwood Bark by-product
 * and the two-for-a-perfect-run bonus harvesting has.
 */
import type { ResourceNodeLevel } from './resource-nodes';

export const TIMBER_FAMILY = 'gather-timber' as const;
/** Heartwood Bark already exists (a forest harvest trace). Trees are its main source. */
export const WOODCUTTING_TRACE_ID = 'gather-heartwood-bark' as const;
/** Proposed, awaiting owner review: the same curve as harvesting's trace. */
export const WOODCUTTING_TRACE_CHANCE: Readonly<Record<ResourceNodeLevel, number>> = { 1: 0, 4: 0.08, 7: 0.15 };
/** A clean launch and eight clean billets. */
export const WOODCUTTING_PERFECT_PERFORMANCE = 10;

export type WoodcuttingPayout = { count: 1 | 2; traceId?: typeof WOODCUTTING_TRACE_ID };
/**
 * What one successful felling pays beside its grade, from the SEALED level and
 * draw only. Relaxed mode always has performance 0, so it never earns the bonus.
 */
export function woodcuttingPayout(input: { level: ResourceNodeLevel; performance: number; traceDraw: number }): WoodcuttingPayout {
    const chance = WOODCUTTING_TRACE_CHANCE[input.level] ?? 0;
    const traced = Number.isFinite(input.traceDraw) && input.traceDraw < chance;
    return { count: input.performance >= WOODCUTTING_PERFECT_PERFORMANCE ? 2 : 1, ...(traced ? { traceId: WOODCUTTING_TRACE_ID } : {}) };
}
