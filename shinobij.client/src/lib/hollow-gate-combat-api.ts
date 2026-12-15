import type { Character, VersionedCharacterCommit } from '../types/character';
import type { SoloPveSession } from './solo-pve-api';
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
}): Promise<HollowGateCombatStartResult> {
    const response = await fetch('/api/hollow-gate/combat-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, relayCode: params.mode !== 'pet' ? combatInvite('hollow', params.token) : undefined }),
    });
    const data = await response.json().catch(() => ({})) as Partial<HollowGateCombatStartResult>;
    if (!response.ok || !data.runId) throw new Error(data.error ?? 'The Hollow Gate encounter could not start.');
    return data as HollowGateCombatStartResult;
}

export async function settleHollowGateCombat(params: {
    playerName: string;
    token: string;
    runId: string;
    petReceipt?: string;
}): Promise<HollowGateCombatSettleResult> {
    const response = await fetch('/api/hollow-gate/combat-settle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
    });
    const data = await response.json().catch(() => ({})) as Partial<HollowGateCombatSettleResult>;
    if (!response.ok || data.ok !== true || typeof data.won !== 'boolean') throw new Error(data.error ?? 'Your Hollow Gate battle result could not be confirmed. Retry before leaving.');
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
    milestone?: { floor: number; fateShards: number; hollowShards: number };
};

export async function descendHollowGateStair(params: {
    playerName: string;
    token: string;
    fromFloor: number;
}, onVersionedCharacter?: VersionedCharacterCommit): Promise<HollowGateStairResult> {
    const response = await fetch('/api/hollow-gate/descend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
    });
    const data = await response.json().catch(() => ({})) as { ok?: boolean; floor?: number; floorDepth?: number; milestone?: HollowGateStairResult['milestone'];
        error?: string; character?: Character; _saveVersion?: number; pendingAmbush?: { nodeId: string; kind: 'battle' | 'ambush' | 'boss' | 'card' } | null };
    if (!response.ok || data.ok !== true || !Number.isFinite(data.floor)) {
        throw new HollowGateDescentError(data.error ?? 'The next Hollow Gate floor could not be saved. Try the staircase again.', data.pendingAmbush);
    }
    if (data.character) onVersionedCharacter?.(data.character, data._saveVersion);
    // A replayed stair (alreadyAdvanced) omits floorDepth; the floor it
    // reached still tells the block it belongs to.
    return {
        floor: Math.max(1, Math.floor(Number(data.floor))),
        ...(Number.isFinite(data.floorDepth) ? { floorDepth: Math.floor(Number(data.floorDepth)) } : {}),
        ...(data.milestone ? { milestone: data.milestone } : {}),
    };
}
