import type { ClanBossGuardState } from '../../shared/clan-boss-guard.js';
import type { TowerTacticsState } from "../../shared/tower-progression.js";
/*
 * Battle Towers — live battle SESSION model (Phase 1, P1.A1).
 *
 * The N-actor generalization of PvpSession: instead of hard-coded p1/p2, the session
 * holds an ARRAY of actors, each tagged with a side (squad/enemy/npc), plus a computed
 * turn queue and per-actor combat state. This is the authoritative live record
 * persisted under tower:<runId> (KV); the deterministic engine (_engine.ts) resolves
 * actions against it. See docs/battle-towers-plan.md §4, §6, §25, §28.
 *
 * Reuses the PvP status / ground-effect SHAPES (import type only — fully erased, so no
 * runtime coupling to the PvP handler) so combat semantics match the live game. The
 * deterministic engine must never read createdAt/lastActionAt (wall-clock set by the
 * handler); they live here for TTL/AFK bookkeeping only, exactly like PvpSession.
 */
import type { PvpStatus, PvpGroundEffect } from '../pvp/session.js';
import type { TowerFeature, TowerBoardObject, TowerFieldRule } from './_floor-catalog.js';
import type { TowerFloor } from './_floor-catalog.js';
import type { TowerModifier } from './_modifiers.js';
import type { CatacombsSignature, CatacombsSignatureState } from './_catacombs-signature.js';
import type { ClanBossContribution } from '../../shared/clan-boss-operation.js';
import type { WorldBossContribution } from '../../shared/world-boss-event.js';
import { timeStartingShield } from '../combat-core/shields.js';

export type TowerActorId = string;
export type TowerSide = 'squad' | 'enemy' | 'npc';

export type TowerActor = {
    id: TowerActorId;
    side: TowerSide;
    name: string;
    /** controlling player's slug for squad humans; null for AI (enemies, npcs, async allies, AFK) */
    ownerSlug: string | null;
    /** true when the engine's AI policy drives this actor (enemies/npcs; async allies; AFK humans) */
    ai: boolean;
    hp: number;
    maxHp: number;
    chakra: number;
    maxChakra: number;
    stamina: number;
    maxStamina: number;
    shield: number;
    /** Round at whose start the remaining shield disappears. */
    shieldExpiresAtRound?: number;
    statuses: PvpStatus[];
    cooldowns: Record<string, number>;
    /** hex tile index on the floor's map */
    pos: number;
    /** sealed, sanitized combat snapshot (stats / jutsu / equipment) — like PvpFighter.character */
    character: Record<string, unknown>;
    /** per-fight consumable budget {itemId: charges} sealed from the save (thrown/item/potion).
     *  The engine spends against this deterministically; absent/empty for AI (no items). */
    itemCharges?: Record<string, number>;
    /** server-recorded consumables spent in this run, deducted from the save at settlement. */
    itemsUsed?: Record<string, number>;
    /** Guard (PvE party fights): the adjacent teammate whose next hit this actor
     *  takes instead. Cleared when it fires or when this actor's next turn starts. */
    guarding?: TowerActorId;
};

export type TowerMap = {
    width: number;
    height: number;
    /** floor biome (drives the client's battlefield floor art); mirrors the floor catalog */
    biome?: string;
    /** sealed floor-wide combat affix; absent is exactly equivalent to `none` */
    fieldRule?: TowerFieldRule;
    blockedTiles: number[];
    hazardTiles: number[];
    objectiveTiles: number[];
    /** reach-tile only: the goal counts from this round on (the exit opens). Absent = from round 1. */
    goalOpensRound?: number;
    /** positional battlefield features (pylons/wards/hazards) — read by both the engine
     *  (deterministic effects) and the client (rendering). Optional: floors without a
     *  tactical layer omit it and every engine helper treats it as empty. */
    features?: TowerFeature[];
    /** Endless Spire telegraph: tiles that will be chipped at the END of the CURRENT round
     *  by ascension hazard keystones (EXACT deterministic hazards only — proximity hazards
     *  are reactive and intentionally not forecast). Recomputed by the engine each round;
     *  absent for story runs (no modifierStack) → unchanged wire. Client paints as danger. */
    nextRoundHazardTiles?: number[];
    /** Closing-ring hazard (story boss finale): the safe zone shrinks toward the board centre
     *  each round, and tiles OUTSIDE it chip the squad at round end (telegraphed). Pure function
     *  of (map, round) — no positions — so settle reproduces it. Absent → no ring, byte-identical. */
    closingRing?: { pct?: number; fromRound?: number; minRadius?: number };
    /** Board objects (fonts / shrines) with their tiles resolved by the encounter builder.
     *  The engine resolves them each round by pure occupancy; the client draws them. Absent →
     *  no objects, byte-identical. */
    boardObjects?: TowerBoardObject[];
    /** Dynamic hazards (geyser vents) with their tiles resolved by the encounter builder. The
     *  engine erupts them on a round-cadence (chip + telegraph); the client draws the vents.
     *  Absent → none, byte-identical. */
    dynamicHazards?: Array<{ kind: string; tiles: number[]; pct: number; everyRounds: number; firstRound?: number }>;
};

export type TowerObjectiveState = {
    /** the floor's objective id (mirrors TowerObjective in _floor-catalog) */
    kind: string;
    npcAlive?: boolean;
    reachedGoal?: boolean;
    addsRemaining?: number;
    /** Server-derived visibility for objectives that shield the boss behind living adds. */
    bossUnlocked?: boolean;
    /** Server-derived break progress; phaseState remains the authoritative source of truth. */
    breakStagesCompleted?: number;
    breakStagesTotal?: number;
    roundsSurvived?: number;
    completed: boolean;
    failed: boolean;
};

export type TowerPhaseState = {
    bossId?: TowerActorId;
    /** boss HP-threshold phases (descending %) not yet triggered; the engine pops them as HP crosses */
    pendingPhases: number[];
    triggeredPhases: number[];
};

export type TowerStatus = 'active' | 'done';

/** Provenance for an immutable floor snapshot sealed by an authoritative server route. */
export type TowerFloorProvenance =
    | {
        kind: 'story-catalog';
        mintedBy: 'tower-start';
        contentVersion: string;
        floorId: number;
    }
    | {
        kind: 'spire-generated';
        mintedBy: 'tower-start';
        contentVersion: string;
        tier: number;
    }
    | {
        kind: 'embedded';
        mintedBy: 'authoritative-pve';
        contentVersion: string;
        floorId: number;
    };

/**
 * One cosmetic VFX plate. `target` is an ACTOR ID on this board (the tower is
 * n-actor, unlike PvP's fixed p1/p2), or omitted for a plate the client anchors
 * from `tiles` alone.
 */
export type TowerVfxEvent = {
    bossBurst?: { element: 'Lightning' | 'Earth'; sourceTile: number; impactTiles: number[] };
    key: string;
    target?: TowerActorId;
    anchor: 'caster' | 'target' | 'tile' | 'area';
    tiles?: number[];
    persistent?: boolean;
};

export type TowerSession = {
    clanBossGuard?: ClanBossGuardState;
    towerTactics?: TowerTacticsState;
    towerId: string;
    runId: string;
    floor: number;
    seed: number;
    partySize: number;
    map: TowerMap;
    actors: TowerActor[];
    /** delayed enemy pods, removed as they deploy at the start of their authored round */
    pendingEnemyWaves?: TowerEnemyWave[];
    /** ordered actor ids for the round, incl. enemy-interrupt slots (built by the engine) */
    turnQueue: TowerActorId[];
    /** index into turnQueue of the actor currently to move */
    activeIndex: number;
    round: number;
    /** remaining AP for the active actor's turn (the per-turn budget) */
    activeAp: number;
    /** actions taken by the active actor this turn (caps at MAX_ACTIONS) */
    actionsThisTurn: number;
    groundEffects: PvpGroundEffect[];
    objectiveState: TowerObjectiveState;
    phaseState: TowerPhaseState;
    status: TowerStatus;
    winner: TowerSide | 'draw' | null;
    /** idempotency ring for action retries (mirrors PvP recentMoveTokens) */
    recentMoveTokens: string[];
    /** Additive intent binding for new action receipts; old sessions remain token-replay compatible. */
    recentMoveReceipts?: Array<{ token: string; fingerprint: string }>;
    rewardSettlementState: 'pending' | 'settled';
    log: string[];
    /** Solo Story route sealed at entry. It can affect encounter stats and the
     * final score, but is never accepted again from an action request. */
    routeChoice?: {
        id: 'rest-shrine' | 'focused-assault' | 'elite-shortcut';
        label: string;
        summary: string;
        scoreMultiplier: number;
    };
    /**
     * Cosmetic combat VFX for the plates the client draws. Authored by the
     * engine alongside each resolved action / DoT tick and REPLACED wholesale
     * each time (mirrors PvP's session.vfx), with `vfxSeq` bumping so a client
     * can tell new plates from a re-poll of the same ones.
     *
     * Never read back as authority — damage, statuses, and settlement come from
     * the actors and the log. Safe to drop entirely from an old session.
     */
    vfx?: TowerVfxEvent[];
    vfxSeq?: number;
    createdAt: number;
    lastActionAt: number;
    /**
     * Gameplay expiry (ms epoch): the moment an ACTIVE run lapses unattended.
     * Stamped by the store on every active write (lastActionAt + the session
     * TTL) and deliberately NOT the row's storage TTL, which now outlives it
     * (F08). A row that predates the field lapses at lastActionAt + TTL.
     */
    expiresAt?: number;
    /** Set only when the run was terminalized because it lapsed (F08): its expiry.
     *  A voluntary forfeit (api/towers/_lapse.ts forfeitTowerRun) stamps it too,
     *  with the forfeit's own clock, so the same receipt-idempotent consequences
     *  retry until they all succeed. */
    lapsedAt?: number;
    /** Set only when a solo run's owner forfeited it on purpose. */
    forfeitedAt?: number;
    /**
     * Wall-clock of the first write that saw the run terminal, stamped by the
     * store (writeSession, writeTowerPvpMatch) and never moved after. With
     * createdAt it bounds the run's active minutes for the activity purses
     * (api/_activity-purse.ts). Absent on rows that ended before it existed,
     * which pay no purse. The engine never reads it.
     */
    terminalAt?: number;
    /** wall-clock when the CURRENT human's turn began (handler-set). Drives the co-op
     *  AFK auto-pass so a live run never deadlocks on an absent player. */
    turnStartedAt?: number;

    /**
     * Server-sealed floor definition for non-catalog encounters (combat missions,
     * Weekly Boss, and future authoritative PvE). It is minted with the session
     * and never accepted from a client. Catalog tower runs leave it absent.
     */
    encounterFloor?: TowerFloor;

    /**
     * Exact Story/Spire rules and reward snapshot for a newly minted public
     * Tower run. Unlike encounterFloor, this field never opts a dynamic mode
     * into public Tower settlement; floorProvenance supplies that identity.
     */
    sealedCatalogFloor?: TowerFloor;
    floorProvenance?: TowerFloorProvenance;

    /** Server-only ownership binding for the level-80 global crisis. Presence
     * routes this embedded encounter to its own settlement authority and keeps
     * it out of public Tower rewards. */
    worldCrisis80?: {
        crisisId: string;
        village: import('../../shared/world-crisis-80.js').WorldCrisis80Village;
        sourceId: string;
    };

    /** Server-minted Sunscar encounter binding. Settlement and lease repair are owned by Caravan.
     *  `seededVitals` is what the save stored when the ambush re-seeded its
     *  fighter from it (see missions/_ai-fight-outcome.ts `sessionSeededVitals`);
     *  absent on an older ambush. */
    caravanAmbush?: { runId: string; playerSlug: string; nodeId: string; seededVitals?: { hp?: number; chakra?: number; stamina?: number } };

    /**
     * Sealed weather for the encounter. Hunt encounters copy their Solo
     * session's weather here (api/solo-pve/_hunt-combat.ts). Adds the Arena's
     * weather term (+5% matching-element / −2% opposed-element outgoing damage)
     * via the engine's wMult junction, keyed on a jutsu's weatherElement before
     * its element. Optional + minted with the session, never client-accepted;
     * absent for every other tower/spire/clan-boss run, so those paths read ×1
     * (weatherMultiplier) and stay byte-identical.
     */
    weather?: { positiveElement?: string; negativeElement?: string };

    /**
     * Sealed companion — the player's ACTIVE pet, mintable onto the field once per
     * fight via the 'summon' action (combat missions). Server-sealed at start and
     * consumed (set undefined) on summon, so the client can neither forge the pet's
     * numbers nor summon twice. Absent for every other tower/spire/clan-boss run.
     * (Type-only import — erased at runtime, so the _companion ↔ _tower-session
     * cycle costs nothing.)
     */
    pendingCompanion?: import('./_companion.js').CompanionSeal;
    /** Pet resource receipts used by Caravan's normal defeat/win settlement. */
    companionUsage?: { petId: string; pveGearId?: string; consumableId?: string };

    /**
     * Standard-PvE difficulty guard (generic AI fights — see api/_pve-difficulty.ts
     * and docs/runbooks/combat-mode-migration.md step 3b).
     *
     * PRESENCE IS THE GATE: only a session that sealed this runs the per-hit /
     * per-turn / mercy-floor clamp on enemy→squad damage. Every existing mode
     * (towers, spire, clan boss, missions, story, hollow gate) leaves it
     * undefined and is byte-identical — this must NOT be turned on for them
     * without a deliberate balance pass, because their enemy templates were
     * hand-tuned without it.
     *
     * `enemyLevel` is the band input (the ENCOUNTER's level, not the player's),
     * sealed at start so the client cannot move the band mid-fight. The two
     * records are per-squad-actor turn state, reset at the start of each enemy
     * actor's turn — the server equivalent of Arena.tsx's enemyTurnStartHpRef /
     * enemyTurnDealtRef.
     */
    pveGuard?: {
        enemyLevel: number;
        /** squad actor id → HP at the start of the current enemy turn */
        turnStartHp: Record<string, number>;
        /** squad actor id → damage already taken during the current enemy turn */
        dealtThisTurn: Record<string, number>;
        /** The enemies are player bodies (api/_npc-player-body.ts): capped only at levels 1-30. */
        playerBody?: boolean;
    };

    // ── Endless Spire — sealed ascension state (Wave 1) ──────────────────────────
    // All optional; every engine read defaults (?? ...) so story/legacy sessions are
    // byte-identical. Sealed ONCE at spire entry (before the first writeSession), then
    // read-only — the engine never recomputes them.
    /** spire tier === floor (1..20); absent for story-floor runs */
    ascensionTier?: number;
    /** which of the 4 spire bosses this run features (display/settle) */
    spireBossId?: string;
    /** hard round cap; the engine reads this in place of MAX_ROUNDS */
    roundCap?: number;
    /** max enrage stacks (spire); absent → uncapped (story enrage unchanged) */
    enrageCap?: number;
    /** enemy OUTGOING damage multiplier, folded at the wMult junction for enemy attackers */
    dmgMult?: number;
    /** per-round regen flat cap (spire regen boss); absent → uncapped */
    regenFlatCap?: number;
    /** sealed modifier list — rendered as manifest chips; (Waves 2/3) consumed by the engine */
    modifierStack?: TowerModifier[];
    /** Wave 3 — the HP% gate the boss's one-time desperation blast fires at (injected into
     *  pendingPhases at creation); absent → no extra phase (story + floors < 15 unchanged) */
    extraPhaseThreshold?: number;
    /** A boss's currently-primed telegraphed strike: the tiles it will detonate at the END of
     *  `round` (snapshot when primed at startRound so telegraph == detonation even if the boss
     *  moves), the % maxHp chip, and its kind/label. Cleared when it detonates. Absent → no
     *  strike this round; floors whose boss carries no strike config never set it (byte-identical). */
    bossStrike?: {
        tiles: number[]; round: number; pct: number; kind: string; label: string; center?: number;
        /** soak: how many fighters share the hit (the damage splits among those inside). */
        soakers?: number;
        /** channel: damage the squad must deal to the boss this round to break it,
         *  the boss's HP + shield when it began, and its Stun count then. */
        breakHp?: number; hpAtPrime?: number; stunsAtPrime?: number;
    };

    /** Multi-stage boss transformation sealed at encounter build (api/towers/_boss-forms.ts).
     *  Records every form entered, so each fires once even across refreshes. Absent on floors
     *  whose boss has no plan and on runs started before plans existed (byte-identical). */
    bossForms?: import('../../shared/boss-transformations.js').BossTransformationState;
    /** What the sealed forms learn or summon, frozen with the run. */
    bossFormKit?: {
        jutsu: Record<string, import('./_enemy-templates.js').EnemyJutsu>;
        summons?: Record<string, { template: import('./_enemy-templates.js').EnemyTemplate; count: number }>;
    };

    /** Server-derived per-actor operation credit. Present only on Clan Boss
     * sessions; ordinary Tower/Spire sessions remain byte-compatible. */
    clanBossContributions?: Record<string, ClanBossContribution>;

    /** Separate roaming-event binding and per-player verified action credit. */
    worldBossEvent?: {
        eventId: string;
        matchId: string;
        matchHpAtStart: number;
        bossId?: string;
        defenseHpBudget?: number;
        bossDamageDealtMultiplier?: number;
        bossDamageReceivedMultiplier?: number;
        /** Per member slug: the HP their save STORED when the raid seated them at
         *  their current HP (see missions/_ai-fight-outcome.ts `sessionSeededVitals`).
         *  Absent on a raid sealed before raids carried HP in and out. */
        seededVitals?: Record<string, { hp?: number }>;
    };
    worldBossContributions?: Record<string, WorldBossContribution>;
    /** Engine-verified damage whose retained effect has no provable player owner. */
    worldBossUnattributedDamage?: number;

    /**
     * A Catacombs boss fight (api/catacombs/_boss-fight.ts). The Catacombs run
     * owns its outcome: fighters are seated at the HP they carry in the run and
     * leave with it there, and a loss is a knockout in the run, so nothing from
     * this fight settles to a save (api/pve/_fight-outcome-settlement.ts).
     */
    catacombs?: {
        runId: string; floor: number; bossId?: string; mobId?: string;
        /** The top level of the boss's level bracket (api/catacombs/_bosses.ts). */
        bracket?: number;
        /** The boss's signature move (api/towers/_catacombs-signature.ts). Absent: no move. */
        signature?: CatacombsSignature;
        /** What a pending signature move chose at round start, and the toll count. */
        signatureState?: CatacombsSignatureState;
    };

    /**
     * A coast expedition fight (api/coast/_expedition-fight.ts). Such a fight
     * also carries the `catacombs` marker above, which is how the engine knows
     * an outer run owns a party fight's outcome; this field names that run.
     */
    coastExpedition?: { runId: string; foeKey: string };
};

/**
 * Server-sealed enemy reinforcements that have not entered the board yet.
 *
 * Actors are fully hydrated at encounter creation so a later deploy never reads
 * mutable content. Their authored `pos` is a deterministic preferred entry tile;
 * the engine relocates it to the nearest legal enemy-side tile if combatants have
 * occupied that tile before the wave arrives.
 */
export type TowerEnemyWave = {
    round: number;
    /** Deploy this wave only after all deployed enemies are defeated. */
    afterClear?: boolean;
    actors: TowerActor[];
};

// ─── accessors / invariants ──────────────────────────────────────────────────

export function getActor(session: TowerSession, id: TowerActorId): TowerActor | undefined {
    return session.actors.find(a => a.id === id);
}

export function actorsOnSide(session: TowerSession, side: TowerSide): TowerActor[] {
    return session.actors.filter(a => a.side === side);
}

export function livingOnSide(session: TowerSession, side: TowerSide): TowerActor[] {
    return session.actors.filter(a => a.side === side && a.hp > 0);
}

export function isSideAlive(session: TowerSession, side: TowerSide): boolean {
    return session.actors.some(a => a.side === side && a.hp > 0);
}

/** The actor whose turn it currently is (undefined if the queue is exhausted / session done). */
export function activeActor(session: TowerSession): TowerActor | undefined {
    const id = session.turnQueue[session.activeIndex];
    return id ? getActor(session, id) : undefined;
}

// ─── factory ─────────────────────────────────────────────────────────────────

export type CreateTowerSessionParams = {
    towerId: string;
    runId: string;
    floor: number;
    seed: number;
    partySize: number;
    map: TowerMap;
    actors: TowerActor[];
    objectiveKind: string;
    bossId?: TowerActorId;
    bossPhases?: number[];
    /** Endless Spire — sealed ascension modifiers (absent for story runs) */
    ascension?: import('./_modifiers.js').AscensionSeal;
    /** Endless Spire — which of the 4 bosses this run features */
    spireBossId?: string;
    /** Endless Spire — per-round regen flat cap for the featured boss */
    regenFlatCap?: number;
    /** wall-clock from the caller (handler) — kept OUT of the deterministic engine */
    now: number;
};

export function createTowerSession(p: CreateTowerSessionParams): TowerSession {
    for (const actor of p.actors) Object.assign(actor, timeStartingShield(actor));
    const hasNpc = p.actors.some(a => a.side === 'npc');
    // Wave 3: a sealed 'extraPhase' modifier injects a DESPERATION gate into the boss's
    // HP-phase ladder. Merge it into the authored phases (deduped) so tickBossPhases fires it
    // exactly once; seal the threshold so the engine knows WHICH crossing is the blast. Story +
    // floors < 15 carry no extraPhase modifier → basePhases only, byte-identical.
    const basePhases = (p.bossPhases ?? []).slice();
    const extraPhases = (p.ascension?.modifierStack ?? [])
        .filter(m => m.kind === 'extraPhase')
        .map(m => Math.max(1, Math.min(99, Math.floor(Number(m.value) || 0))))
        .filter(v => v > 0);
    const extraPhaseThreshold = extraPhases.length ? Math.max(...extraPhases) : undefined;
    // Add only NON-colliding extra gates so a collision fires one gate (native mechanic + blast),
    // never two; base phases are left byte-for-byte untouched (story runs seal no extraPhases →
    // basePhases only, identical to the pre-Wave-3 `.slice().sort()`).
    const extrasToAdd = extraPhases.filter(v => !basePhases.includes(v));
    const pendingPhases = [...basePhases, ...extrasToAdd].sort((a, b) => b - a);
    return {
        towerId: p.towerId,
        runId: p.runId,
        floor: p.floor,
        seed: p.seed,
        partySize: p.partySize,
        map: p.map,
        actors: p.actors,
        turnQueue: [],        // built by the engine on first advance
        activeIndex: 0,
        round: 1,
        activeAp: 0,
        actionsThisTurn: 0,
        groundEffects: [],
        objectiveState: {
            kind: p.objectiveKind,
            ...(hasNpc ? { npcAlive: true } : {}),
            completed: false,
            failed: false,
        },
        phaseState: {
            bossId: p.bossId,
            // descending so the engine pops the highest threshold first (Wave-3 desperation
            // gate already merged + deduped into pendingPhases above).
            pendingPhases,
            triggeredPhases: [],
        },
        status: 'active',
        winner: null,
        recentMoveTokens: [],
        rewardSettlementState: 'pending',
        log: [],
        createdAt: p.now,
        lastActionAt: p.now,
        // Endless Spire: seal the ascension modifiers (absent → undefined, story unchanged).
        ...(p.ascension ? {
            ascensionTier: p.ascension.ascensionTier,
            spireBossId: p.spireBossId,
            roundCap: p.ascension.roundCap,
            enrageCap: p.ascension.enrageCap,
            dmgMult: p.ascension.dmgMult,
            modifierStack: p.ascension.modifierStack,
            ...(typeof extraPhaseThreshold === 'number' ? { extraPhaseThreshold } : {}),
        } : {}),
        // Authored regen caps also protect non-Spire encounters (notably the
        // solo-capable Clan Boss) from a binary percentage-heal wall.
        ...(typeof p.regenFlatCap === 'number' ? { regenFlatCap: p.regenFlatCap } : {}),
    };
}
