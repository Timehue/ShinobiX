import type {
    CombatFxTarget,
    CombatJutsu,
    CombatItem,
} from '../combat-core/types.js';
import type { PvpFighter, PvpGroundEffect } from '../pvp/session.js';
import type { CompanionMove, CompanionSeal } from '../combat-core/companion.js';
import type { AuthoritativeCombatEvent } from '../combat-core/events.js';
import { timeStartingShield } from '../combat-core/shields.js';
import { assertSoloPveLoadoutCompatible } from './_compatibility.js';
import { HOLLOW_GATE_SHINOBI_ROUND_LIMIT, hollowGateShinobiRoundLimit } from '../../shared/hollow-gate-round-limit.js';
import { sealHollowGateTelegraph, type HollowGateTelegraph } from '../../shared/hollow-gate-telegraph.js';
import type { SoloPveTerminalReason } from '../../shared/solo-pve-terminal.js';

export const SOLO_PVE_RUNTIME = 'solo-pve' as const;
export const SOLO_PVE_SCHEMA_VERSION = 1 as const;
export const SOLO_PVE_SESSION_TTL_SECONDS = 30 * 60;
export const SOLO_PVE_TERMINAL_TTL_SECONDS = 7 * 24 * 60 * 60;
/**
 * How long an ACTIVE row is kept in storage PAST its gameplay expiry (F08).
 * `expiresAt` is when the fight lapses unattended; the row outlives that so
 * the lapse can be terminalized from the session's own evidence (the abandon
 * rule, at the HP the player last stood at) rather than vanishing into a
 * "session not found" that costs nothing. Storage cleanup and gameplay
 * expiry are deliberately different clocks.
 */
export const SOLO_PVE_LAPSED_RETENTION_SECONDS = 24 * 60 * 60;
export const SOLO_PVE_MOVE_TOKEN_HISTORY = 32;
export const SOLO_PVE_EVENT_HISTORY = 80;
const MAX_SAFE_ROUND_BUDGET = 25;

export type SoloPveSide = 'player' | 'enemy';
export type SoloPveActor = SoloPveSide | 'companion' | 'enemyCompanion';
export type SoloPveWinner = SoloPveSide | 'draw' | null;
export type SoloPveOutcome = 'win' | 'loss' | 'fled' | 'draw' | null;
export type SoloPveSettlementState = 'pending' | 'settled';

export type SoloPveSettlementReceipt = {
    kind: string;
    id: string;
    settledAt: number;
    rewards?: Record<string, number | string | boolean | null>;
};

export type SoloPveTerminalEvidence = {
    reason?: SoloPveTerminalReason;
    finishedAt: number;
    /** Present only when the fight was terminalized because it LAPSED (F08):
     *  the gameplay expiry it lapsed at. `finishedAt` equals it. */
    lapsedAt?: number;
    finalMoveToken: string;
    finalVersion: number;
    finalEventSeq: number;
    winner: Exclude<SoloPveWinner, null>;
    outcome: Exclude<SoloPveOutcome, null>;
    itemsUsed: Record<string, number>;
    companionUsage?: SoloPveCompanionUsage;
    settlementState: SoloPveSettlementState;
    receipt?: SoloPveSettlementReceipt;
};

export type SoloPveCompanionUsage = {
    petId: string;
    pveGearId?: string;
    consumableId?: string;
};

export type SoloPveEncounter = {
    kind: string;
    id: string;
    sourceId?: string;
    level?: number;
    bindingId?: string;
    metadata?: Record<string, string | number | boolean | null>;
};
export type SoloPveEnvironment = {
    biome: string;
    weatherPositiveElement?: string;
    weatherNegativeElement?: string;
    blockedTiles: number[];
};

export type SoloPveDifficultyGuard = {
    enemyLevel: number;
    playerHpTurnStart: number;
    dealtThisTurn: number;
    /** The enemy is a player body (api/_npc-player-body.ts): capped only at levels 1-30. */
    playerBody?: boolean;
};

export type SoloPveWeeklyBossGuard = {
    roundBudget: number;
    playerHpTurnStart: number;
    dealtThisTurn: number;
    mechanicsEnabled?: boolean;
};

export type SoloPveFighterEventState = {
    hp: number;
    /** Server-sealed unlimited-health score attack. */
    unlimitedHealth?: boolean;
    damageReceived?: number;
    maxHp: number;
    chakra: number;
    stamina: number;
    shield: number;
    pos: number;
    statuses: PvpFighter['statuses'];
};

export type SoloPveCompanion = PvpFighter & {
    reviveAvailable?: boolean;
    speed?: number;
    signatureReadyAfter?: number;
    ordinaryActions?: number;
    defense?: number;
    spDefense?: number;
    referenceHp?: number;
    petId: string;
    baseDamage: number;
    happiness: number;
    loyal: boolean;
    moves: CompanionMove[];
    cooldowns: Record<string, number>;
    roundsLeft: number;
    pveGearId: string;
};

export type SoloPveEventSnapshot = {
    player: SoloPveFighterEventState;
    enemy: SoloPveFighterEventState;
    companion?: SoloPveFighterEventState & { roundsLeft: number; cooldowns: Record<string, number>; signatureActionsRemaining?: number };
    enemyCompanion?: SoloPveFighterEventState & { roundsLeft: number; cooldowns: Record<string, number>; signatureActionsRemaining?: number };
    ap: Record<SoloPveSide, number>;
    cooldowns: Record<SoloPveSide, Record<string, number>>;
    groundEffects: PvpGroundEffect[];
    itemCharges: Record<string, number>;
    itemsUsed: Record<string, number>;
};

export type SoloPveVfxEvent = {
    key: string;
    target: SoloPveActor | 'tile' | 'area';
    anchor: 'caster' | 'target' | 'tile' | 'area';
    tiles?: number[];
    persistent?: boolean;
};

/**
 * Durable, ordered combat evidence. The client renders this stream, but combat
 * and settlement never read it back as authority. Full before/after snapshots
 * make overkill, shields, resources, displacement, statuses, zones, and items
 * unambiguous without asking the client to reconstruct server outcomes.
 */
export type SoloPveCombatEvent = {
    terminalReason?: SoloPveTerminalReason;
    kind: 'action' | 'system';
    seq: number;
    round: number;
    actor: SoloPveActor;
    target: SoloPveActor | 'tile' | null;
    action: SoloPveAction['type'] | 'companionMove' | 'companionWait' | 'roundEnd';
    actionId?: string;
    actionName?: string;
    tile?: number;
    before: SoloPveEventSnapshot;
    after: SoloPveEventSnapshot;
    log: string[];
    vfx: SoloPveVfxEvent[];
    status: SoloPveSession['status'];
    winner: SoloPveWinner;
    outcome: SoloPveOutcome;
    combat: AuthoritativeCombatEvent;
};

/** Response-only evidence for an intent the server refused. */
export type SoloPveRejectionEvent = {
    kind: 'rejected';
    round: number;
    actor: SoloPveSide;
    action: SoloPveAction['type'];
    actionId?: string;
    tile?: number;
    reason: string;
    combat: AuthoritativeCombatEvent;
};

export type SoloPveSession = {
    terminalReason?: SoloPveTerminalReason;
    hollowGateTelegraph?: HollowGateTelegraph;
    hollowGateRoundLimit?: number;
    runtime: typeof SOLO_PVE_RUNTIME;
    schemaVersion: typeof SOLO_PVE_SCHEMA_VERSION;
    sessionId: string;
    ownerSlug: string;
    encounter: SoloPveEncounter;
    player: PvpFighter;
    enemy: PvpFighter;
    /** Multi-actor hunts and paired story trials use the embedded grid engine. Player/enemy
     * below remain settlement projections; the actor collection owns combat. */
    huntCombat?: import('./_hunt-combat.js').HuntCombatState;
    /** New shrine encounters only; lifetime AI support budget survives reconnects. */
    shrineAi?: { version: 1; healsUsed: number; healLimit: number; lastSupportRound?: number; supportLimit?: number; supportsUsed?: number };
    round: number;
    activeSide: SoloPveSide;
    ap: Record<SoloPveSide, number>;
    actionsThisTurn: number;
    cooldowns: Record<SoloPveSide, Record<string, number>>;
    groundEffects: PvpGroundEffect[];
    pendingCompanion?: CompanionSeal;
    pendingEnemyCompanion?: CompanionSeal;
    enemyCompanion?: SoloPveCompanion;
    companion?: SoloPveCompanion;
    companionUsage?: SoloPveCompanionUsage;
    itemCharges: Record<string, number>;
    itemsUsed: Record<string, number>;
    environment: SoloPveEnvironment;
    difficultyGuard?: SoloPveDifficultyGuard;
    weeklyBossGuard?: SoloPveWeeklyBossGuard;
    status: 'active' | 'done';
    winner: SoloPveWinner;
    outcome: SoloPveOutcome;
    settlementState: SoloPveSettlementState;
    terminalEvidence?: SoloPveTerminalEvidence;
    log: string[];
    events: SoloPveCombatEvent[];
    /** Lifetime applied facts, independent of the bounded presentation history.
     * Optional for active sessions created before this field was introduced. */
    legacyTotals?: import('./_legacy-totals.js').SoloPveLegacyTotals;
    eventSeq: number;
    fx?: CombatFxTarget[];
    fxSeq?: number;
    version: number;
    recentMoveTokens: string[];
    createdAt: number;
    lastActionAt: number;
    expiresAt: number;
    /** Optional server-sealed active TTL for long score attacks. */
    activeTtlSeconds?: number;
    /**
     * What the player's save held when this fight was sealed, recorded by a
     * builder that seeded the player from it (buildSoloPveAiEncounter): HP
     * always, chakra and stamina for a continuous fight. Settlement charges
     * whatever the save has lost since on top of what the fight left
     * (missions/_ai-fight-outcome.ts `vitalLostSinceSeal`), and a new fight
     * settles this one first (api/pve/_held-fights.ts). Absent on a session
     * sealed before it existed, which keeps the absolute write.
     */
    seededVitals?: { hp?: number; chakra?: number; stamina?: number };
    /**
     * Multi-stage boss transformation, sealed when the fight was built
     * (api/solo-pve/_boss-forms.ts). Records every form entered, so a form
     * fires once even across refreshes. Absent for every other encounter.
     */
    bossForms?: import('../../shared/boss-transformations.js').BossTransformationState;
    /** The techniques the boss's forms learn, sealed with the kit's own costs. */
    bossFormKit?: { jutsu: Record<string, SoloPveJutsu>; masteryLevel: number };
    /**
     * A quest boss's Hold (api/solo-pve/_boss-hold.ts). While it stands the
     * enemy cannot fall; the player using the named quest tool breaks it.
     * Sealed by the host when the fight starts. Absent for every other encounter.
     */
    bossHold?: import('./_boss-hold.js').SoloPveBossHold;
    expedition?: import('../../shared/expedition-combat.js').ExpeditionCombat;
    /**
     * An Elemental Relic Dungeon run's side-chamber ward (api/dungeon/step.ts):
     * the player takes `damageTakenPct` less damage from attacks of `element`.
     * Sealed by the host when the boss fight starts. Absent for every other encounter.
     */
    dungeonWard?: { element: string; damageTakenPct: number };
};

export type CreateSoloPveSessionParams = {
    sessionId: string;
    ownerSlug: string;
    encounter: SoloPveEncounter;
    player: PvpFighter;
    enemy: PvpFighter;
    now: number;
    environment?: Partial<SoloPveEnvironment>;
    itemCharges?: Record<string, number>;
    difficultyEnemyLevel?: number;
    weeklyBossRoundBudget?: number;
    activeTtlSeconds?: number;
    companion?: CompanionSeal | null;
    /** The save's vitals the player was seeded from (see SoloPveSession.seededVitals). */
    seededVitals?: { hp?: number; chakra?: number; stamina?: number };
};

function cloneFighter(fighter: PvpFighter): PvpFighter {
    return {
        ...fighter,
        statuses: fighter.statuses.map((status) => ({ ...status })),
        character: structuredClone(fighter.character),
    };
}

export function createSoloPveSession(params: CreateSoloPveSessionParams): SoloPveSession {
    const now = Math.max(0, Math.floor(params.now));
    const player = timeStartingShield(cloneFighter(params.player));
    const enemy = timeStartingShield(cloneFighter(params.enemy));
    if (params.encounter.kind === 'weekly-boss') {
        enemy.unlimitedHealth = true;
        enemy.damageReceived = 0;
        enemy.hp = enemy.maxHp;
    }
    assertSoloPveLoadoutCompatible(player.character);
    assertSoloPveLoadoutCompatible(enemy.character);
    const difficultyLevel = Number(params.difficultyEnemyLevel);
    const weeklyBossRoundBudget = Math.max(1, Math.min(MAX_SAFE_ROUND_BUDGET, Math.floor(Number(params.weeklyBossRoundBudget) || 0)));
    const activeTtlSeconds = Math.max(SOLO_PVE_SESSION_TTL_SECONDS, Math.min(2 * 60 * 60, Math.floor(Number(params.activeTtlSeconds) || SOLO_PVE_SESSION_TTL_SECONDS)));
    const seededVitals: { hp?: number; chakra?: number; stamina?: number } = {};
    for (const field of ['hp', 'chakra', 'stamina'] as const) {
        const value = params.seededVitals?.[field];
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) seededVitals[field] = Math.floor(value);
    }
    const session: SoloPveSession = {
        runtime: SOLO_PVE_RUNTIME,
        schemaVersion: SOLO_PVE_SCHEMA_VERSION,
        sessionId: params.sessionId,
        ownerSlug: params.ownerSlug,
        encounter: structuredClone(params.encounter),
        player,
        enemy,
        round: 1,
        activeSide: 'player',
        ap: { player: 100, enemy: 100 },
        actionsThisTurn: 0,
        cooldowns: { player: {}, enemy: {} },
        groundEffects: [],
        ...(params.companion ? { pendingCompanion: structuredClone(params.companion) } : {}),
        itemCharges: { ...(params.itemCharges ?? {}) },
        itemsUsed: {},
        environment: {
            biome: params.environment?.biome ?? 'central',
            weatherPositiveElement: params.environment?.weatherPositiveElement,
            weatherNegativeElement: params.environment?.weatherNegativeElement,
            blockedTiles: [...(params.environment?.blockedTiles ?? [])],
        },
        ...(Number.isFinite(difficultyLevel) && difficultyLevel > 0 ? {
            difficultyGuard: {
                enemyLevel: Math.floor(difficultyLevel),
                playerHpTurnStart: player.hp,
                dealtThisTurn: 0,
            },
        } : {}),
        ...(Number(params.weeklyBossRoundBudget) > 0 ? {
            weeklyBossGuard: {
                roundBudget: weeklyBossRoundBudget,
                playerHpTurnStart: player.hp,
                dealtThisTurn: 0,
            },
        } : {}),
        status: 'active',
        winner: null,
        outcome: null,
        settlementState: 'pending',
        log: [`Battle started: ${player.name} versus ${enemy.name}.`],
        events: [],
        eventSeq: 0,
        version: 1,
        recentMoveTokens: [],
        createdAt: now,
        lastActionAt: now,
        expiresAt: now + activeTtlSeconds * 1000,
        ...(activeTtlSeconds !== SOLO_PVE_SESSION_TTL_SECONDS ? { activeTtlSeconds } : {}),
        ...(Object.keys(seededVitals).length > 0 ? { seededVitals } : {}),
    };
    if (session.encounter.kind === 'hollow-gate') {
        session.hollowGateRoundLimit = HOLLOW_GATE_SHINOBI_ROUND_LIMIT;
        sealHollowGateTelegraph(session);
    }
    return session;
}

/** Publish one action or a fatal duel charge with the same retry and settlement evidence. */
export function recordSoloPveStep(
    before: Pick<SoloPveSession, 'version' | 'recentMoveTokens'>,
    after: SoloPveSession,
    moveToken: string,
    actionAt: number,
): SoloPveSession {
    const version = before.version + 1;
    const terminalEvidence = after.status === 'done' && after.winner && after.outcome
        ? {
            finishedAt: actionAt,
            finalMoveToken: moveToken,
            finalVersion: version,
            finalEventSeq: after.eventSeq,
            winner: after.winner,
            outcome: after.outcome,
            ...(after.terminalReason ? { reason: after.terminalReason } : {}),
            itemsUsed: { ...after.itemsUsed },
            ...(after.companionUsage ? { companionUsage: { ...after.companionUsage } } : {}),
            settlementState: after.settlementState,
        }
        : after.terminalEvidence;
    return {
        ...after,
        version,
        recentMoveTokens: [...before.recentMoveTokens, moveToken].slice(-SOLO_PVE_MOVE_TOKEN_HISTORY),
        lastActionAt: actionAt,
        expiresAt: actionAt + (after.status === 'done'
            ? SOLO_PVE_TERMINAL_TTL_SECONDS
            : soloPveActiveTtlSeconds(after)) * 1000,
        ...(terminalEvidence ? { terminalEvidence } : {}),
    };
}

/** Wire projection only: never alter a stored predecessor used by compare-set. */
export function soloPveSessionForResponse(session: SoloPveSession): SoloPveSession {
    const limit = session.status === 'active' ? hollowGateShinobiRoundLimit(session) : undefined;
    return limit !== undefined && session.hollowGateRoundLimit !== limit
        ? { ...session, hollowGateRoundLimit: limit } : session;
}

/** The sealed active TTL a session was created with (clamped exactly as creation clamps it). */
export function soloPveActiveTtlSeconds(session: Pick<SoloPveSession, 'activeTtlSeconds'>): number {
    return Math.max(
        SOLO_PVE_SESSION_TTL_SECONDS,
        Math.min(2 * 60 * 60, Math.floor(Number(session.activeTtlSeconds) || SOLO_PVE_SESSION_TTL_SECONDS)),
    );
}

/** An ACTIVE session whose gameplay expiry has passed: lapsed, not finished. */
export function isSoloPveSessionLapsed(session: Pick<SoloPveSession, 'status' | 'expiresAt'>, now: number = Date.now()): boolean {
    return session.status === 'active' && Number(session.expiresAt) <= now;
}

export function isSoloPveSession(value: unknown): value is SoloPveSession {
    if (!value || typeof value !== 'object') return false;
    const session = value as Partial<SoloPveSession>;
    return session.runtime === SOLO_PVE_RUNTIME
        && session.schemaVersion === SOLO_PVE_SCHEMA_VERSION
        && typeof session.sessionId === 'string'
        && typeof session.ownerSlug === 'string'
        && typeof session.version === 'number'
        && (session.status === 'active' || session.status === 'done');
}

export type SoloPveJutsu = CombatJutsu & {
    visualEffect?: string;
    suppressBloodline?: boolean;
};

export type SoloPveItem = CombatItem;

export type SoloPveAction =
    | { type: 'huntAction'; action: import('../../shared/hunt-combat.js').HuntCombatAction }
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

export type SoloPveActionResult = {
    applied: boolean;
    reason?: string;
    event?: SoloPveCombatEvent | SoloPveRejectionEvent;
    session: SoloPveSession;
};
