/*
 * Normal solo-PvE wire contract. This deliberately has no Tower imports: the
 * Arena client renders this state directly and sends intent-only actions with
 * optimistic session versions plus stable retry tokens.
 */

import type { HollowGateTelegraph } from '../../../shared/hollow-gate-telegraph';
import type { SoloPveTerminalReason } from '../../../shared/solo-pve-terminal';
import type { SoloPveBossHoldView } from './boss-hold-view';

export type SoloPveStatus = {
    name: string;
    rounds: number;
    activeRound?: number;
    inactiveRound?: number;
    percent?: number;
    amount?: number;
    discipline?: string;
    kind: 'positive' | 'negative';
};

export type SoloPveFighter = {
    name: string;
    hp: number;
    /** Server-sealed unlimited-health score attack. */
    unlimitedHealth?: boolean;
    damageReceived?: number;
    maxHp: number;
    chakra: number;
    maxChakra: number;
    stamina: number;
    maxStamina: number;
    shield: number;
    statuses: SoloPveStatus[];
    character: Record<string, unknown>;
    pos: number;
};

export type SoloPveGroundEffect = {
    id: string;
    owner: 'p1' | 'p2';
    name: string;
    kind?: 'occupant';
    tiles: number[];
    rounds: number;
    tags: Array<{ name: string; percent?: number; amount?: number }>;
};

export type SoloPveEventSnapshot = {
    player: Pick<SoloPveFighter, 'hp' | 'unlimitedHealth' | 'damageReceived' | 'maxHp' | 'chakra' | 'stamina' | 'shield' | 'pos' | 'statuses'>;
    enemy: Pick<SoloPveFighter, 'hp' | 'unlimitedHealth' | 'damageReceived' | 'maxHp' | 'chakra' | 'stamina' | 'shield' | 'pos' | 'statuses'>;
    enemyCompanion?: SoloPveEventSnapshot['companion'];
    companion?: Pick<SoloPveFighter, 'hp' | 'unlimitedHealth' | 'damageReceived' | 'maxHp' | 'chakra' | 'stamina' | 'shield' | 'pos' | 'statuses'> & { roundsLeft: number; cooldowns: Record<string, number> };
    ap: { player: number; enemy: number };
    cooldowns: { player: Record<string, number>; enemy: Record<string, number> };
    groundEffects: SoloPveGroundEffect[];
    itemCharges: Record<string, number>;
    itemsUsed: Record<string, number>;
};

// Runtime-neutral server projection. This is optional on the wire while
// schema-v1 sessions created before the rollout remain reconnectable.
export type AuthoritativeCombatEvent = {
    schemaVersion: 1;
    runtime: string;
    mode: string;
    sessionId: string;
    sequence: number | null;
    round: { before: number; after: number };
    actor: 'player' | 'enemy' | 'companion' | 'enemyCompanion';
    target: 'player' | 'enemy' | 'companion' | 'enemyCompanion' | 'tile' | null;
    action: { type: string; id?: string; tile?: number };
    applied: boolean;
    rejectionReason?: string;
    actorSpend: { ap: number; hp: number; chakra: number; stamina: number };
    actors: Array<{
        role: 'player' | 'enemy' | 'companion' | 'enemyCompanion';
        presentBefore: boolean;
        presentAfter: boolean;
        before?: { hp: number; maxHp: number; chakra: number; stamina: number; shield: number; pos: number };
        after?: { hp: number; maxHp: number; chakra: number; stamina: number; shield: number; pos: number };
        hpDelta?: number;
        damageToHp?: number;
        healing?: number;
        shieldDelta?: number;
        damageToShield?: number;
        shieldGained?: number;
        chakraDelta?: number;
        staminaDelta?: number;
        movement?: { from: number; to: number };
    }>;
    statusChanges: Array<{ role: 'player' | 'enemy' | 'companion' | 'enemyCompanion'; before: SoloPveStatus[]; after: SoloPveStatus[] }>;
    groundEffects: {
        added: SoloPveGroundEffect[];
        removed: SoloPveGroundEffect[];
        updated: Array<{ before: SoloPveGroundEffect; after: SoloPveGroundEffect }>;
    };
    items: Array<{ id: string; chargeDelta: number; usedDelta: number }>;
    terminal: {
        status: 'active' | 'done';
        winner: 'player' | 'enemy' | 'draw' | null;
        outcome: 'win' | 'loss' | 'fled' | 'draw' | null;
    };
};

export type SoloPveCombatEvent = {
    kind: 'action' | 'system';
    terminalReason?: SoloPveTerminalReason;
    seq: number;
    round: number;
    actor: 'player' | 'enemy' | 'companion' | 'enemyCompanion';
    target: 'player' | 'enemy' | 'companion' | 'enemyCompanion' | 'tile' | null;
    action: SoloPveActionInput['type'] | 'companionMove' | 'companionWait' | 'roundEnd';
    actionId?: string;
    actionName?: string;
    tile?: number;
    before: SoloPveEventSnapshot;
    after: SoloPveEventSnapshot;
    log: string[];
    vfx: Array<{
        key: string;
        target: 'player' | 'enemy' | 'companion' | 'enemyCompanion' | 'tile' | 'area';
        anchor: 'caster' | 'target' | 'tile' | 'area';
        tiles?: number[];
        persistent?: boolean;
    }>;
    status: 'active' | 'done';
    winner: 'player' | 'enemy' | 'draw' | null;
    outcome: 'win' | 'loss' | 'fled' | 'draw' | null;
    combat?: AuthoritativeCombatEvent;
};

export type SoloPveRejectionEvent = {
    kind: 'rejected';
    round: number;
    actor: 'player' | 'enemy';
    action: SoloPveActionInput['type'];
    actionId?: string;
    tile?: number;
    reason: string;
    combat?: AuthoritativeCombatEvent;
};

export type SoloPveSession = {
    expedition?: import('../../../shared/expedition-combat').ExpeditionCombat;
    terminalReason?: SoloPveTerminalReason;
    hollowGateTelegraph?: HollowGateTelegraph;
    hollowGateRoundLimit?: number;
    /** Sealed multi-stage boss transformation state (shared/boss-transformations.ts). */
    bossForms?: import('../../../shared/boss-transformations').BossTransformationState;
    /** A quest boss's Hold (api/solo-pve/_boss-hold.ts): it cannot fall until the quest tool breaks this. */
    bossHold?: SoloPveBossHoldView;
    huntCombat?: { purpose?: 'story-twins' | 'narrative-group'; groupId?: string; requiredEnemyIds?: string[]; formation: Omit<import('../../../shared/hunt-combat').HuntFormation, 'count'> & { count: number }; battle: import('./towers-api').TowerSession };
    runtime: 'solo-pve';
    schemaVersion: 1;
    sessionId: string;
    ownerSlug: string;
    encounter: {
        kind: string;
        id: string;
        sourceId?: string;
        level?: number;
        bindingId?: string;
        metadata?: Record<string, string | number | boolean | null>;
    };
    player: SoloPveFighter;
    enemy: SoloPveFighter;
    round: number;
    activeSide: 'player' | 'enemy';
    ap: { player: number; enemy: number };
    actionsThisTurn: number;
    cooldowns: { player: Record<string, number>; enemy: Record<string, number> };
    groundEffects: SoloPveGroundEffect[];
    pendingCompanion?: {
        summonApCost?: number;
        petId: string;
        name: string;
        hp: number;
        damage: number;
        happiness: number;
        loyal: boolean;
        moves: Array<{ name: string; kind: string; power: number; cooldown: number; rounds: number; signature: boolean }>;
        pveGearId: string;
        consumableId?: string;
    };
    enemyCompanion?: SoloPveSession['companion'];
    companion?: SoloPveFighter & {
        petId: string;
        baseDamage: number;
        happiness: number;
        loyal: boolean;
        moves: Array<{ name: string; kind: string; power: number; cooldown: number; rounds: number; signature: boolean }>;
        cooldowns: Record<string, number>;
        roundsLeft: number;
        pveGearId: string;
    };
    companionUsage?: { petId: string; pveGearId?: string; consumableId?: string };
    itemCharges: Record<string, number>;
    itemsUsed: Record<string, number>;
    environment: {
        biome: string;
        weatherPositiveElement?: string;
        weatherNegativeElement?: string;
        blockedTiles: number[];
    };
    status: 'active' | 'done';
    winner: 'player' | 'enemy' | 'draw' | null;
    outcome: 'win' | 'loss' | 'fled' | 'draw' | null;
    settlementState: 'pending' | 'settled';
    terminalEvidence?: {
        reason?: SoloPveTerminalReason;
        finishedAt: number;
        finalMoveToken: string;
        finalVersion: number;
        finalEventSeq: number;
        winner: 'player' | 'enemy' | 'draw';
        outcome: 'win' | 'loss' | 'fled' | 'draw';
        itemsUsed: Record<string, number>;
        companionUsage?: { petId: string; pveGearId?: string; consumableId?: string };
        settlementState: 'pending' | 'settled';
        receipt?: { kind: string; id: string; settledAt: number; rewards?: Record<string, number | string | boolean | null> };
    };
    log: string[];
    events: SoloPveCombatEvent[];
    eventSeq: number;
    fx?: Array<{ target: string; amount: number; kind: 'damage' | 'heal' }>;
    fxSeq?: number;
    version: number;
    createdAt: number;
    lastActionAt: number;
    expiresAt: number;
    recentMoveTokens: string[];
};

export type SoloPveActionInput =
    | { type: 'huntAction'; action: import('../../../shared/hunt-combat').HuntCombatAction }
    | { type: 'move'; tile: number }
    | { type: 'basicAttack'; target?: 'companion'|'enemyCompanion' }
    | { type: 'basicHeal' }
    | { type: 'clear' }
    | { type: 'cleanse' }
    | { type: 'jutsu'; jutsuId: string; tile?: number }
    | { type: 'weapon'; itemId: string }
    | { type: 'item'; itemId: string }
    | { type: 'summon' }
    | { type: 'wait' }
    | { type: 'flee' }
    | { type: 'abandon' };

export type SoloPveActionResponse = {
    applied?: boolean;
    duplicate?: boolean;
    reason?: string;
    error?: string;
    event?: SoloPveCombatEvent | SoloPveRejectionEvent;
    session?: SoloPveSession;
};

async function json<T>(response: Response): Promise<T> {
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) throw new Error('The solo combat server is unavailable.');
    return response.json() as Promise<T>;
}
export async function fetchSoloPveState(sessionId: string, playerName: string): Promise<SoloPveSession> {
    const response = await fetch(`/api/solo-pve/state?sessionId=${encodeURIComponent(sessionId)}&playerName=${encodeURIComponent(playerName)}`);
    const body = await json<{ error?: string; session?: SoloPveSession }>(response);
    if (!response.ok || !body.session) throw new Error(body.error ?? 'The combat server did not return this fight. Try again in a moment.');
    return body.session;
}

/**
 * Submit one stable intent. Reuse the SAME moveToken when retrying a failed
 * network request; create a new token only for a genuinely new player action.
 * A stale-version 409 intentionally returns the current session for recovery.
 */
export async function submitSoloPveAction(params: {
    sessionId: string;
    playerName: string;
    expectedVersion: number;
    moveToken: string;
    action: SoloPveActionInput;
}): Promise<SoloPveActionResponse> {
    // Hard 12s deadline (same as the PvP move submit): without it a hung fetch
    // holds the caller's in-flight latch and freezes all combat input until the
    // server's AFK path. The throw lands on the caller's normal error path.
    let response: Response;
    try {
        response = await fetch('/api/solo-pve/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sessionId: params.sessionId,
                playerName: params.playerName,
                expectedVersion: params.expectedVersion,
                moveToken: params.moveToken,
                ...params.action,
            }),
            signal: AbortSignal.timeout(12_000),
        });
    } catch (cause) {
        if (cause instanceof DOMException && (cause.name === 'TimeoutError' || cause.name === 'AbortError')) {
            throw new Error('The combat server did not respond in time. Try the action again.', { cause });
        }
        // A raw fetch TypeError reads "Failed to fetch" / "Load failed" in the HUD.
        throw new Error('The combat server could not be reached. Check your connection and try the action again.', { cause });
    }
    const body = await json<SoloPveActionResponse>(response);
    if (!response.ok && !body.session) throw new Error(body.error ?? 'The combat server did not accept that action. Try it again.');
    return body;
}
