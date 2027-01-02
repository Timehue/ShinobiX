import type { Character, VersionedCharacterCommit } from '../types/character';
import type { SoloPveSession } from './solo-pve-api';
import { readableBattle } from './solo-pve-battle-shape';
import { HOLLOW_GATE_DEEP_MAX_FLOOR, HOLLOW_GATE_DEPTH_MILESTONES } from '../../../shared/hollow-gate-depth';
import { hasPlayerSave } from './save-version';
import { combatInvite } from './trail-invite';

export type HollowGateCombatKind = 'battle' | 'elite' | 'ambush' | 'beast' | 'boss';

export type HollowGateCombatRef = {
    runId: string;
    nodeId: string;
    floor: number;
    kind: HollowGateCombatKind;
};

export type HollowGateServerFight = HollowGateCombatRef & { session: SoloPveSession };

export type HollowGateCombatStartResult = {
    ok: boolean;
    resumed?: boolean;
    runId: string;
    combatMode?: 'solo-pve' | 'pet';
    session?: SoloPveSession;
    error?: string;
};

export type HollowGateCombatSettleResult = {
    terminalReason?: import('../../../shared/solo-pve-terminal').SoloPveTerminalReason;
    opponentName?: string;
    roundLimit?: number;
    ok: boolean;
    won: boolean;
    revived?: boolean;
    escaped?: boolean;
    petDefeat?: boolean;
    ended?: boolean;
    alreadyReported?: boolean;
    reward?: Record<string, number>;
    elementalShards?: number;
    /** Won threat ambushes only: this one's place against the run's paid-ambush cap. */
    ambushPurse?: { ordinal: number; paidCap: number; paid: boolean };
    character?: Character | null;
    _saveVersion?: number;
    error?: string;
};

export async function startHollowGateCombat(params: {
    playerName: string;
    token: string;
    floor: number;
    nodeId: string;
    kind: HollowGateCombatKind;
    mode?: 'pve' | 'pet';
}, signal?: AbortSignal): Promise<HollowGateCombatStartResult> {
    const timeout = AbortSignal.timeout(20_000);
    const response = await fetch('/api/hollow-gate/combat-start', {
        method: 'POST', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, relayCode: params.mode !== 'pet' ? combatInvite('hollow', params.token) : undefined }),
    });
    const data = await response.json().catch(() => ({})) as Partial<HollowGateCombatStartResult>;
    const pet = params.mode === 'pet';
    if (!response.ok || data?.ok !== true || typeof data.runId !== 'string' || !data.runId.trim()
        || data.combatMode !== (pet ? 'pet' : 'solo-pve')) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'The Hollow Gate encounter could not start.');
    }
    if (!pet) {
        const encounter = data.session?.encounter;
        const room = encounter?.metadata;
        if (!readableBattle(data.session, data.runId, params.playerName, false)
            || encounter?.kind !== 'hollow-gate' || encounter.bindingId !== data.runId
            || room?.floor !== params.floor || room.nodeId !== params.nodeId || room.combatKind !== params.kind) {
            throw new Error('The shrine did not return the fight for this room. Retry the encounter.');
        }
    }
    return data as HollowGateCombatStartResult;
}

export async function settleHollowGateCombat(params: {
    playerName: string;
    token: string;
    runId: string;
    petReceipt?: string;
}): Promise<HollowGateCombatSettleResult> {
    const response = await fetch('/api/hollow-gate/combat-settle', {
        method: 'POST', signal: AbortSignal.timeout(20_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
    });
    const data = await response.json().catch(() => ({})) as Partial<HollowGateCombatSettleResult>;
    if (!response.ok || data?.ok !== true || typeof data.won !== 'boolean' || !hasPlayerSave(data, params.playerName)) {
        throw new Error(data?.error ?? 'Your Hollow Gate battle result could not be confirmed. Retry before leaving.');
    }
    const savedToken = data.character.hollowGateRun?.runToken ?? data.character.lastHollowGateStart?.token;
    if (savedToken && savedToken !== params.token) throw new Error('The saved run changed. Reload to resume your current dive.');
    return data as HollowGateCombatSettleResult;
}

export class HollowGateDescentError extends Error {
    pendingAmbush?: { nodeId: string; kind: 'battle' | 'ambush' | 'boss' | 'card' } | null;
    constructor(message: string, pendingAmbush?: HollowGateDescentError['pendingAmbush']) { super(message); this.pendingAmbush = pendingAmbush; }
}

export async function descendHollowGateRun(params: {
    playerName: string;
    token: string;
    fromFloor: number;
}, onVersionedCharacter?: VersionedCharacterCommit): Promise<number> {
    return (await descendHollowGateStair(params, onVersionedCharacter)).floor;
}

/** What a stair returns: the new floor, the run's sealed depth (deeper than
 *  5 once the run passed a boss stair) and a first-arrival milestone. */
export type HollowGateStairResult = {
    floor: number;
    floorDepth?: number;
    alreadyAdvanced?: boolean;
    torch?: number;
    milestone?: { floor: number; fateShards: number; hollowShards: number };
};

export async function descendHollowGateStair(params: {
    playerName: string;
    token: string;
    fromFloor: number;
}, onVersionedCharacter?: VersionedCharacterCommit): Promise<HollowGateStairResult> {
    const response = await fetch('/api/hollow-gate/descend', {
        method: 'POST', signal: AbortSignal.timeout(20_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
    });
    const data = await response.json().catch(() => null) as (Partial<HollowGateStairResult> & {
        ok?: boolean; error?: string; character?: Character; _saveVersion?: number;
        pendingAmbush?: HollowGateDescentError['pendingAmbush'];
    }) | null;
    if (!response.ok || data?.ok !== true) {
        throw new HollowGateDescentError(data?.error ?? 'The next Hollow Gate floor could not be saved. Try the staircase again.', data?.pendingAmbush);
    }
    const { floor, floorDepth, milestone, alreadyAdvanced } = data;
    const saved = data.character?.hollowGateRun;
    if (!hasPlayerSave(data, params.playerName) || !saved || saved.runToken !== params.token
        || typeof floor !== 'number' || !Number.isSafeInteger(floor) || floor <= params.fromFloor
        || floor > HOLLOW_GATE_DEEP_MAX_FLOOR || saved.floor !== floor
        || (floor !== params.fromFloor + 1 && alreadyAdvanced !== true)
        || (floorDepth !== undefined && (!Number.isSafeInteger(floorDepth) || floorDepth < floor || floorDepth > HOLLOW_GATE_DEEP_MAX_FLOOR))) {
        throw new HollowGateDescentError('The saved run did not confirm this staircase. Retry or reload the shrine.');
    }
    if (milestone) {
        const reward = HOLLOW_GATE_DEPTH_MILESTONES[floor];
        if (!reward || alreadyAdvanced || milestone.floor !== floor || milestone.fateShards !== reward.fateShards || milestone.hollowShards !== reward.hollowShards) {
            throw new HollowGateDescentError('The depth milestone did not match this floor. Retry the staircase.');
        }
    }
    if (onVersionedCharacter && !onVersionedCharacter(data.character, data._saveVersion)) {
        throw new HollowGateDescentError('A newer save is available. Reload the shrine before descending.');
    }
    return {
        floor, floorDepth, milestone, alreadyAdvanced: alreadyAdvanced === true,
        torch: Number.isInteger(saved.torch) && saved.torch >= 0 && saved.torch <= 10 ? saved.torch : undefined,
    };
}
