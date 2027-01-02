import { hollowGateWandererFriendly, hollowGateWandererOrigin } from '../../../shared/hollow-gate-wanderers';
import type { HollowGateShrineRun } from '../types/character';
import type { HollowGateMoveEffect } from './hollow-gate-movement-projection';

export function hollowGateStepInteraction(run: HollowGateShrineRun, step: HollowGateStepResult, fx: HollowGateMoveEffect): HollowGateMoveEffect['justResolved'] {
    const x = step.position?.x ?? fx.step?.toX ?? run.playerX, y = step.position?.y ?? fx.step?.toY ?? run.playerY;
    const index = y * run.width + x, npcs = step.wanderers ?? run.wanderers;
    const traveler = npcs?.find(n => !n.spent && n.tile === index && hollowGateWandererFriendly(n));
    if (traveler && !step.ambush) return { tile: { ...run.tiles[index], kind: 'npc' }, nx: x, ny: y };
    return hollowGateWandererOrigin(npcs, index) ? null : fx.justResolved;
}

export type HollowGateStepResult = {
    ok: boolean;
    wanderers?: import('../../../shared/hollow-gate-wanderers').HollowGateWanderer[];
    alreadyReported?: boolean;
    position?: { x: number; y: number };
    torch?: number;
    threat?: number;
    wardSteps?: number;
    stepVersion?: number;
    torchSputtered?: boolean;
    ambush?: { nodeId: string; kind: "battle" | "ambush" | "boss" | "card" } | null;
    pendingAmbush?: { nodeId: string; kind: "battle" | "ambush" | "boss" | "card" } | null;
    activeCombat?: { runId: string; nodeId: string; floor: number; kind: "battle" | "elite" | "ambush" | "beast" | "boss"; mode: "pve" | "pet" };
    /** The unresolved combat tile under the player that refused this step. */
    sealedCombat?: HollowGateSealedCombat;
    _saveVersion?: number;
    error?: string;
};

export type HollowGateSealedCombat = { nodeId: string; kind: "battle" | "elite" | "beast" | "boss" };

/**
 * The startHollowGateBattle options that reopen a sealed combat tile. A step
 * off an unresolved combat tile is refused, and a tile fires only when it is
 * stepped onto, so a fight whose start failed would otherwise never reopen.
 */
export function hollowGateSealedCombatOpts(sealed: HollowGateSealedCombat): {
    nodeId: string; isBoss?: boolean; isBeast?: boolean; isElite?: boolean;
} {
    return {
        nodeId: sealed.nodeId,
        ...(sealed.kind === "boss" ? { isBoss: true } : {}),
        ...(sealed.kind === "beast" ? { isBeast: true } : {}),
        ...(sealed.kind === "elite" ? { isElite: true } : {}),
    };
}

function count(n: unknown, max = Number.MAX_SAFE_INTEGER): n is number {
    return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max;
}

function stepMatchesFloor(data: HollowGateStepResult, floor?: number) {
    const node = (id: unknown) => typeof id === "string" && !!id && (!floor || id.startsWith(`floor:${floor}:`));
    const { activeCombat, sealedCombat, position, wanderers } = data;
    if (position && (!count(position.x) || !count(position.y))) return false;
    if (activeCombat && (!node(activeCombat.nodeId) || typeof activeCombat.runId !== "string" || !activeCombat.runId.trim()
        || (floor && activeCombat.floor !== floor) || !["pve", "pet"].includes(activeCombat.mode)
        || !["battle", "elite", "ambush", "beast", "boss"].includes(activeCombat.kind))) return false;
    if (sealedCombat && (!node(sealedCombat.nodeId) || !["battle", "elite", "beast", "boss"].includes(sealedCombat.kind))) return false;
    for (const ambush of [data.ambush, data.pendingAmbush]) {
        if (ambush && (!node(ambush.nodeId) || !["battle", "ambush", "boss", "card"].includes(ambush.kind))) return false;
    }
    return wanderers === undefined || (Array.isArray(wanderers) && wanderers.every(n => n && node(n.nodeId) && count(n.tile)));
}

export async function sealHollowGateStep(params: {
    playerName: string;
    token: string;
    floor?: number;
    floorFeaturesVersion?: 1;
    requestId: string;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
}): Promise<HollowGateStepResult> {
    try {
        const response = await fetch("/api/hollow-gate/step", {
            method: "POST", signal: AbortSignal.timeout(12_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(params),
        });
        const data = await response.json().catch(() => ({})) as HollowGateStepResult;
        const failed = { ok: false, error: "Your Hollow Gate move could not be confirmed. Reconnect to check your position." };
        if (!data || !stepMatchesFloor(data, params.floor)) return failed;
        if (!response.ok || data.ok !== true) return { ...data, ok: false,
            error: typeof data.error === "string" && data.error || failed.error };
        if (!data.position || !count(data.torch, 10) || !count(data.threat, 100)
            || !count(data.wardSteps) || !count(data.stepVersion)) return failed;
        // Replaying a recorded step returns the current position, which can
        // already be past the tile the original request meant to open.
        if (data.position.x !== params.toX || data.position.y !== params.toY) {
            return data.alreadyReported === true ? { ok: false, position: data.position,
                pendingAmbush: data.ambush, error: "Your position changed. Movement has stopped at the latest confirmed tile." } : failed;
        }
        return data;
    } catch {
        return { ok: false, error: "The Hollow Gate step service is unreachable." };
    }
}
