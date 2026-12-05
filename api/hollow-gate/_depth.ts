import { HOLLOW_GATE_DEPTH_MILESTONES } from '../../shared/hollow-gate-depth.js';

const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

/**
 * The character after reaching `floor` on a Hollow Gate stair: the Deepest
 * Floor record rises, and the first arrival at floor 10, 15 or 20 pays that
 * floor's one-time reward (shared/hollow-gate-depth.ts, owner ruling
 * 2026-12-04). The `hollowGateDepthMilestones` receipt makes it exact-once.
 *
 * The reward goes straight to the wallet, not into the run's ledger, so it is
 * not at risk: descend writes it through mutatePlayerSave, whose default
 * 'external' currency source records it as protected income for the run.
 */
export function applyHollowGateDepthReached(character: Record<string, unknown>, floor: number): {
    character: Record<string, unknown>;
    milestone: { floor: number; fateShards: number; hollowShards: number } | null;
} {
    const reached = whole(floor);
    const deepest = Math.max(whole(character.hollowGateDeepestFloor), reached);
    const claimed = Array.isArray(character.hollowGateDepthMilestones)
        ? (character.hollowGateDepthMilestones as unknown[]).map(whole).filter((value) => value > 0) : [];
    const reward = HOLLOW_GATE_DEPTH_MILESTONES[reached];
    if (!reward || claimed.includes(reached)) {
        return { character: { ...character, hollowGateDeepestFloor: deepest }, milestone: null };
    }
    return {
        character: {
            ...character,
            hollowGateDeepestFloor: deepest,
            hollowGateDepthMilestones: [...claimed, reached].sort((a, b) => a - b),
            fateShards: whole(character.fateShards) + reward.fateShards,
            hollowShards: whole(character.hollowShards) + reward.hollowShards,
        },
        milestone: { floor: reached, ...reward },
    };
}
