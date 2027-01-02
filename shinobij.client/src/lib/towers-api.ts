import { capturePlayerSession } from '../authFetch';
import { isTowerBoard, TOWER_BOARD_PENDING } from './tower-board';
import { hasPlayerSave } from './save-version';
import { validTowerRoom, validTowerRoomReply } from './tower-party-state';
import type { ClanBossGuardState } from '../../../shared/clan-boss-guard.js';
import type { TowerTacticsState, TowerClearComparison } from "../../../shared/tower-progression";
/*
 * Battle Towers — client API + session types.
 *
 * Thin typed wrappers over the server endpoints (api/towers/*). Auth headers are attached
 * automatically by the global authFetch interceptor, so these are plain fetch() calls; the
 * logged-in player's name is passed in the body and the server cross-validates it against
 * the auth headers. The session types mirror the server's TowerSession shape (the repo
 * duplicates server↔client combat types the same way for PvP).
 */
import type { Character } from '../types/character';

export type TowerSide = 'squad' | 'enemy' | 'npc';

export type TowerStatus = {
    name: string;
    /** Server-authored jutsu, weapon, zone, or Tower grid policy that created the status. */
    source?: string;
    rounds: number;
    activeRound?: number;
    inactiveRound?: number;
    kind?: 'positive' | 'negative';
    percent?: number;
    amount?: number;
    discipline?: 'Taijutsu' | 'Bukijutsu' | 'Genjutsu' | 'Ninjutsu';
};

export type TowerActor = {
    id: string;
    side: TowerSide;
    name: string;
    ownerSlug: string | null;
    ai: boolean;
    hp: number;
    maxHp: number;
    chakra: number;
    maxChakra: number;
    stamina: number;
    maxStamina: number;
    shield: number;
    statuses: TowerStatus[];
    pos: number;
    character: Record<string, unknown>;
    /** The adjacent teammate this fighter is guarding until their next turn. */
    guarding?: string;
    /** per-fight consumable budget {itemId: charges} — sealed weapons/potions left to use */
    itemCharges?: Record<string, number>;
    /** server-recorded consumables spent in this run */
    itemsUsed?: Record<string, number>;
    /** active jutsu cooldowns {jutsuId: turns left} */
    cooldowns?: Record<string, number>;
};

export type TowerFeature =
    | { kind: 'pylon'; tiles: number[]; element: string; weakenElement: string; percent: number; label?: string }
    | { kind: 'ward'; tiles: number[]; percent: number; label?: string }
    | { kind: 'hazard'; tiles: number[]; percent: number; label?: string };

/** A board object — a tile worth HOLDING. Fonts restore whoever stands on them at round
 *  end (any side, capped); shrines grant the holding team a capped damage bonus. */
export type TowerBoardObject =
    | { kind: 'font'; resource: 'hp' | 'chakra' | 'stamina'; percent: number; cap: number; tiles?: number[]; label?: string }
    | { kind: 'shrine'; percent: number; tiles?: number[]; label?: string };

export type TowerMap = {
    width: number;
    height: number;
    /** floor biome — drives the battlefield floor art */
    biome?: string;
    blockedTiles: number[];
    hazardTiles: number[];
    objectiveTiles: number[];
    /** reach-tile only: the exit counts from this round on. */
    goalOpensRound?: number;
    /** board objects (fonts / shrines) with resolved tiles — drawn + tinted on the board */
    boardObjects?: TowerBoardObject[];
    /** dynamic hazards (geyser vents) with resolved tiles — drawn on the board; the tiles about
     *  to erupt also come through nextRoundHazardTiles (crimson telegraph) so they pulse a round ahead */
    dynamicHazards?: Array<{ kind: string; tiles: number[]; pct: number; everyRounds: number; firstRound?: number }>;
    /** positional battlefield features (pylons/wards/hazards) — drawn on the board */
    features?: TowerFeature[];
    /** Endless Spire telegraph: tiles that will burn at the END of the current round from
     *  ascension hazard keystones (exact deterministic hazards only). Painted as a danger
     *  overlay so the squad can pre-position; absent for story runs. */
    nextRoundHazardTiles?: number[];
    /** Closing-ring hazard (story boss finale): the safe zone shrinks toward centre each
     *  round; tiles outside it chip the squad at round end. Client re-derives the lethal
     *  tiles via towerClosingRingTiles (a byte-mirror of the server) to paint them ember. */
    closingRing?: { pct?: number; fromRound?: number; minRadius?: number };
};

export type TowerObjectiveState = {
    kind: string;
    npcAlive?: boolean;
    reachedGoal?: boolean;
    /** Server-counted completed rounds for survive / timed hold objectives. */
    roundsSurvived?: number;
    /** Authoritative boss-barrier projection; includes delayed reinforcement waves. */
    addsRemaining?: number;
    bossUnlocked?: boolean;
    /** Authoritative break-objective projection (new wire names plus rollout aliases). */
    breakProgress?: number;
    breakGoal?: number;
    breakStagesCompleted?: number;
    breakStagesTotal?: number;
    completed: boolean;
    failed: boolean;
};

/** A persistent ground-effect zone (from a tile-placed EMPTY_GROUND jutsu). */
export type TowerGroundEffect = {
    id: string;
    owner: string;
    name: string;
    kind?: 'occupant';
    tiles: number[];
    rounds: number;
    tags: Array<{ name: string; percent?: number }>;
};

/** A sealed Endless Spire modifier (rendered as a pre-fight manifest chip). */
export type TowerModifier = { kind: string; value: number; label: string; variant?: string };

export type TowerRouteChoiceId = 'rest-shrine' | 'focused-assault' | 'elite-shortcut';
export type TowerRouteChoice = {
    id: TowerRouteChoiceId;
    label: string;
    summary: string;
    scoreMultiplier: number;
};

export const TOWER_ROUTE_CHOICES: readonly TowerRouteChoice[] = [
    { id: 'rest-shrine', label: 'Rest Shrine', summary: 'Start the floor with a 12% max-HP barrier.', scoreMultiplier: 1 },
    { id: 'focused-assault', label: 'Focused Assault', summary: 'Deal 10% more damage for the first 3 rounds.', scoreMultiplier: 1 },
    { id: 'elite-shortcut', label: 'Elite Shortcut', summary: 'Enemies gain 18% HP and 10% damage; clear score and Story first-clear ryo ×1.25.', scoreMultiplier: 1.25 },
] as const;

export type TowerFloorView = {
    id?: number;
    name?: string;
    chapter?: number;
    chapterTitle?: string | null;
    chapterSubtitle?: string | null;
    chapterSummary?: string | null;
    artKey?: string | null;
    briefing?: { situation: string; tactics: string[]; warnings: string[] } | null;
    objective?: string;
    roundBudget?: number;
    boss?: {
        targetMode?: 'lowest-hp' | 'squishiest' | 'support';
        strike?: { kind: 'nova' | 'volley' | 'slam'; pct: number; radius: number; everyRounds: number; firstRound?: number };
    };
};

export type TowerSession = {
    /** Hunt and narrative grids only: how the outer solo-PvE fight ended. */
    terminalReason?: import('../../../shared/solo-pve-terminal').SoloPveTerminalReason;
    clanBossGuard?: ClanBossGuardState;
    towerTactics?: TowerTacticsState;
    towerId: string;
    runId: string;
    floor: number;
    seed: number;
    partySize: number;
    map: TowerMap;
    actors: TowerActor[];
    /** Enemy pods sealed for a future round; never infer these from current board HP. */
    pendingEnemyWaves?: Array<{ round: number; afterClear?: boolean; actors: TowerActor[] }>;
    turnQueue: string[];
    activeIndex: number;
    round: number;
    activeAp: number;
    actionsThisTurn: number;
    objectiveState: TowerObjectiveState;
    phaseState: { bossId?: string; pendingPhases: number[]; triggeredPhases: number[] };
    status: 'active' | 'done';
    winner: TowerSide | 'draw' | null;
    log: string[];
    /** Server-sealed solo Story route. */
    routeChoice?: TowerRouteChoice;
    /** active persistent ground-effect zones (drawn on the board) */
    groundEffects?: TowerGroundEffect[];
    /** wall-clock when the current human's turn began (co-op AFK countdown) */
    turnStartedAt?: number;
    /** sealed encounter weather (combat missions): ±element outgoing-damage term + strip display */
    weather?: { positiveElement?: string; negativeElement?: string };
    /** the player's sealed active pet, summonable onto the field once via {type:'summon'};
     *  server-consumed on use, so its presence is what enables the Pet action */
    pendingCompanion?: { petId: string; name: string; hp: number; damage: number; summonApCost?: number };
    caravanAmbush?: { runId: string; playerSlug: string; nodeId: string };
    companionUsage?: { petId: string; pveGearId?: string; consumableId?: string };
    // ── Endless Spire (sealed at entry; present only on ascension runs) ──────────
    ascensionTier?: number;
    spireBossId?: string;
    /** the hard round cap this floor (drives the round-clock HUD) */
    roundCap?: number;
    enrageCap?: number;
    dmgMult?: number;
    /** the sealed modifiers, rendered as manifest chips */
    modifierStack?: TowerModifier[];
    /** the boss's currently-primed telegraphed strike: the exact tiles that detonate at the
     *  END of `round` (painted violet, distinct from the crimson spire hazards) */
    bossStrike?: {
        tiles: number[]; round: number; pct: number; kind: string; label: string; center?: number;
        /** soak: fighters meant to share the hit */
        soakers?: number;
        /** channel: damage needed this round to break it, and the boss's HP + shield when it began */
        breakHp?: number; hpAtPrime?: number;
    };
    /** Sealed multi-stage boss transformation state (shared/boss-transformations.ts). */
    bossForms?: import('../../../shared/boss-transformations').BossTransformationState;
    /** Narrow client view of the run-sealed catalog truth used by tactical HUD copy. */
    sealedCatalogFloor?: TowerFloorView;
    /** Exact server-sealed rules for a non-catalog authoritative encounter. */
    encounterFloor?: TowerFloorView;
    /** Present only on the sealed level-80 world-crisis triad encounter. */
    worldCrisis80?: { crisisId: string; village: string; sourceId: string };
    /** Present only on a server-matched roaming world-boss encounter. */
    worldBossEvent?: { eventId: string; matchId: string; matchHpAtStart: number; bossId?: string };
    /** Monotonic server action revision used by optional reconnect-safe commands. */
    actionVersion?: number;
    /**
     * Cosmetic combat VFX plates for the last resolved action or DoT tick
     * (api/towers/_engine.ts). Replaced wholesale each time, with `vfxSeq`
     * bumping so the screen can tell new plates from a re-poll of the same ones.
     * Display-only — never read back as combat authority.
     */
    vfx?: TowerVfxEvent[];
    vfxSeq?: number;
};

/** One VFX plate. `target` is an ACTOR ID on the board (the tower is n-actor,
 *  unlike PvP's fixed p1/p2); tile-anchored plates carry `tiles` instead. */
export type TowerVfxEvent = {
    bossBurst?: { element: 'Lightning' | 'Earth'; sourceTile: number; impactTiles: number[] };
    key: string;
    target?: string;
    anchor: "caster" | "target" | "tile" | "area";
    tiles?: number[];
    persistent?: boolean;
};

/** How long a player has before their turn auto-passes; party finales get less. */
export { TOWER_TURN_AFK_MS, towerTurnAfkMs } from "../../../shared/tower-turn-afk";

/** Endless Spire — number of ascension floors (mirrors the server SPIRE_MAX_TIER). */
export const SPIRE_MAX_TIER = 20;
/** Milestone floors (title/border unlocks). */
export const SPIRE_MILESTONE_FLOORS = [5, 10, 15, 20];

export type TowerActionInput =
    | { type: 'disrupt'; tile: number }
    | { type: 'move'; tile: number }
    | { type: 'dash'; tile: number }
    | { type: 'attack'; targetId: string }
    | { type: 'jutsu'; jutsuId: string; targetId?: string; tile?: number }
    | { type: 'weapon'; targetId: string; itemId?: string }
    | { type: 'item'; itemId?: string }
    /** `targetId`: a teammate, for a Healer in the Catacombs. */
    | { type: 'heal'; targetId?: string }
    | { type: 'cleanse' }
    | { type: 'clear'; targetId: string }
    /** With `spiritId`, call a clan spirit (shared/clan-spirits.ts); without, the pet. */
    | { type: 'summon'; spiritId?: string }
    /** Take the next hit aimed at an adjacent teammate (PvE party fights). */
    | { type: 'guard'; targetId: string }
    | { type: 'wait' }
    /** Public Tower Team Arena only; Story/Spire never render this command. */
    | { type: 'forfeit' };

/** The host's client-computed combat extras the SAVE doesn't persist (pvpItems + the
 *  equipment-derived passives) — sent to /start so the tower fighter matches PvP. */
export type TowerHostLoadout = {
    pvpItems: unknown[];
    bloodlineMult: number;
    armorFactor: number;
    armorRawDR: number;
    itemDamagePct: number;
    itemAbsorbPct: number;
    itemReflectPct: number;
    itemLifeStealPct: number;
    itemShield: number;
};

export type TowerActionResponse = {
    applied: boolean;
    reason?: string;
    session: TowerSession;
    currentVersion: number;
    /** Temporary rollout alias accepted defensively; the final endpoint uses currentVersion. */
    actionVersion?: number;
    replayed?: boolean;
};
export type TowerActionCommandMeta = { moveToken: string; expectedVersion?: number };
export type TowerSettleResult = {
    paid: boolean; reason?: string; score?: number; gearDrop?: { itemId?: string };
    /** Endless Spire ryo purse for this clear (2026-10 rebalance, owner amendment A7). */
    purse?: { ryo: number; minutes: number };
    /** Endless Spire Fate Shards this clear paid; 0 when the tier was already banked this week. */
    shards?: number;
};
export type TowerConsumedItemsResult = { consumed: boolean; reason?: string; used?: Record<string, number> };
export type TowerSettleResponse = {
    personalBest?: TowerClearComparison;
    runId: string;
    winner: TowerSession['winner'];
    results: Record<string, TowerSettleResult>;
    consumables?: Record<string, TowerConsumedItemsResult>;
    character?: Character | null;
    _saveVersion?: number;
    /** Explicit endpoint confirmation that every receipt outcome is terminal. */
    settled: boolean;
};

export type TowerFloorMeta = {
    id: number;
    name: string;
    /** Public story-arc presentation authored by the same catalog as the encounter. */
    chapter?: number;
    chapterTitle?: string | null;
    chapterSubtitle?: string | null;
    chapterSummary?: string | null;
    /** Tower-local visual key. Resolution is fail-safe and never affects combat. */
    artKey?: string | null;
    /** Concise, server-authored pre-run intelligence for this exact encounter. */
    briefing?: {
        situation: string;
        tactics: string[];
        warnings: string[];
    } | null;
    biome: string;
    objective: string;
    roundBudget: number;
    recommendedLevel?: number;
    recommendedPartySize?: number;
    isBoss: boolean;
    bossMechanic: string | null;
    bossTargetMode: 'lowest-hp' | 'squishiest' | 'support' | null;
    bossStrike: {
        kind: 'nova' | 'volley' | 'slam';
        everyRounds: number;
        firstRound: number;
        radius: number;
    } | null;
    /** Strikes only a squad meets: 'soak' and/or 'channel' (absent on older servers). */
    bossSquadStrikes?: Array<'soak' | 'channel'>;
    closingRing: { fromRound: number; minRadius: number; percent: number } | null;
    dynamicHazards: Array<{ kind: string; everyRounds: number; firstRound: number; count: number }>;
    fieldRule: { kind: 'hazard' | 'debuff' | 'buff'; tag: string; percent?: number } | null;
    enemyCount: number;
    /** Additional enemies authored at boss HP gates; excluded from enemyCount because
     *  they are not present at encounter start. Older cached catalogs may omit it. */
    phaseReinforcementCount?: number;
    reinforcementWaves: number[];
    firstClearReward: {
        ryo: number;
        statPoints: number;
        fateShards: number;
        boneCharms: number;
        milestone: string | null;
    };
    milestone: string | null;
    map: { width: number; height: number };
};

export type TowerPartyBinding =
    | { mode: 'story'; floor: number; routeChoice?: 'rest-shrine' | 'focused-assault' | 'elite-shortcut' }
    | { mode: 'spire'; ascensionTier: number; routeChoice?: 'rest-shrine' | 'focused-assault' | 'elite-shortcut' };

export type TowerPartyMember = {
    slug: string;
    displayName: string;
    joinedAt: number;
    ready: boolean;
    /** Server-authored novice recruit. It has no player identity or rewards. */
    ai?: boolean;
    aiProfile?: 'story-recruit-v1';
};

export type TowerPartyView = {
    id: string;
    inviteCode: string;
    hostSlug: string;
    binding: TowerPartyBinding;
    status: 'forming' | 'launching' | 'active' | 'closed';
    members: TowerPartyMember[];
    invitedSlugs: string[];
    version: number;
    createdAt: number;
    updatedAt: number;
    expiresAt: number;
    launch?: {
        requestId: string;
        runId: string;
        seed: number;
        state: 'prepared' | 'active' | 'completed' | 'failed' | 'blocked';
        preparedAt: number;
        startCount?: number;
        errorCode?: string;
    };
    sizeRequirements: { min: number; max: number; required: number | null };
    allReady: boolean;
    canLaunch: boolean;
    liveMemberCount: number;
    aiMemberCount: number;
    aiPolicy: {
        allowed: boolean;
        max: number;
        profile: 'story-recruit-v1';
        progressionEligible: false;
    };
};

export type TowerPartyInvitationView = {
    partyId: string;
    inviteCode: string;
    hostSlug: string;
    hostDisplayName?: string;
    binding: TowerPartyBinding;
    memberCount: number;
    expiresAt: number;
};

export type TowerPartyEnvelope = {
    party: TowerPartyView | null;
    invitations: TowerPartyInvitationView[];
    replayed?: boolean;
};

export type TowerPartyMutation =
    | { action: 'create'; mode: 'story'; floor: number; routeChoice?: TowerRouteChoiceId }
    | { action: 'create'; mode: 'spire'; ascensionTier: number; routeChoice?: TowerRouteChoiceId }
    | { action: 'join'; inviteCode: string; expectedVersion?: number }
    | { action: 'accept' | 'decline' | 'leave' | 'ready' | 'unready'; partyId: string; expectedVersion: number }
    | { action: 'invite' | 'kick' | 'revoke-invite' | 'remove-ai'; partyId: string; target: string; expectedVersion: number }
    | { action: 'add-ai'; partyId: string; expectedVersion: number };

export type TowerPartyMutationRequest = TowerPartyMutation & { playerName: string; requestId: string };

export type TowerPartyLaunchRequest = {
    hostName: string;
    partyId: string;
    requestId: string;
    expectedVersion: number;
    hostLoadout?: TowerHostLoadout;
} & TowerPartyBinding;

export type TowerPartyStartResponse = {
    runId: string;
    partyId: string;
    party: TowerPartyView;
    session: TowerSession;
    chargedRyo: number;
    replayed: boolean;
    character?: Character;
    _saveVersion?: number;
};

export type TowerPartyMemberRequirement = {
    member: string;
    requiredFloor?: number;
    requiredLevel?: number;
};

export type TowerMyRunStatus = {
    runId: string | null;
    pvpMatchId?: string;
    session?: TowerSession;
    recoveryPending?: boolean;
    leaseReleased?: boolean;
};

/** Mirrors api/_utils.safeName for Tower owner/receipt keys. */
export function towerPlayerSlug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9\-_]/g, '').slice(0, 32);
}

async function towerJson<T>(res: Response): Promise<T> {
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
        throw new Error('The Battle Towers API is unavailable. Run the full game server instead of the client-only preview.');
    }
    try {
        return await res.json() as T;
    } catch {
        throw new Error('The Battle Towers server returned an unreadable response.');
    }
}

/** Shown when a Tower refusal carries no sentence of its own. */
const TOWER_REQUEST_REFUSED = 'The Battle Towers server did not answer. Try again in a moment.';

/** The public floor-catalog metadata for the lobby picker. */
export async function fetchTowerFloors(): Promise<TowerFloorMeta[]> {
    return withTowerFetch('/api/towers/floors', undefined, async res => {
        if (!res.ok) throw new Error(TOWER_REQUEST_REFUSED);
        const data = await towerJson<{ floors: TowerFloorMeta[] }>(res);
        return data.floors;
    });
}

export class TowerTransportError extends Error {
    override readonly name = 'TowerTransportError';
}

/** Keep a dead connection from pinning Tower polling, actions, or settlement forever. */
export const TOWER_REQUEST_TIMEOUT_MS = 12_000;

/**
 * Compose a caller cancellation signal with a bounded request deadline. The timer and
 * external listener are always released, including when response-body parsing fails.
 */
export async function withTowerRequestDeadline<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    externalSignal?: AbortSignal,
    timeoutMs = TOWER_REQUEST_TIMEOUT_MS,
): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    let rejectDeadline!: (reason: Error) => void;
    const deadline = new Promise<never>((_resolve, reject) => { rejectDeadline = reject; });
    const abortFromCaller = () => {
        controller.abort();
        rejectDeadline(new DOMException('Aborted', 'AbortError'));
    };
    if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
    externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
    const timeout = globalThis.setTimeout(() => {
        timedOut = true;
        controller.abort();
        rejectDeadline(new TowerTransportError('The Tower request timed out. Check your connection and try again.'));
    }, Math.max(1, timeoutMs));
    try {
        // Aborting fetch is best effort: injected transports or stalled response
        // readers may ignore it. The UI must still leave its pending state.
        return await Promise.race([operation(controller.signal), deadline]);
    } catch (error) {
        if (timedOut) throw new TowerTransportError('The Tower request timed out. Check your connection and try again.');
        throw error;
    } finally {
        globalThis.clearTimeout(timeout);
        externalSignal?.removeEventListener('abort', abortFromCaller);
    }
}

async function withTowerFetch<T>(
    url: string,
    init: RequestInit | undefined,
    read: (response: Response) => Promise<T>,
): Promise<T> {
    const externalSignal = init?.signal ?? undefined;
    return withTowerRequestDeadline(async signal => {
        let response: Response;
        try {
            response = await fetch(url, { ...init, signal });
        } catch (error) {
            if (externalSignal?.aborted) throw error;
            throw new TowerTransportError(error instanceof Error ? error.message : 'Network request failed.');
        }
        return read(response);
    }, externalSignal);
}

export class TowerPartyApiError extends Error {
    override readonly name = 'TowerPartyApiError';
    readonly status: number;
    readonly errorCode?: string;
    readonly party?: TowerPartyView | null;
    readonly members?: string[];
    readonly requiredTier?: number;
    readonly requiredFloor?: number;
    readonly requiredLevel?: number;
    readonly memberRequirements?: TowerPartyMemberRequirement[];

    constructor(
        message: string,
        status: number,
        errorCode?: string,
        party?: TowerPartyView | null,
        members?: string[],
        requiredTier?: number,
        requiredFloor?: number,
        requiredLevel?: number,
        memberRequirements?: TowerPartyMemberRequirement[],
    ) {
        super(message);
        this.status = status;
        this.errorCode = errorCode;
        this.party = party;
        this.members = members;
        this.requiredTier = requiredTier;
        this.requiredFloor = requiredFloor;
        this.requiredLevel = requiredLevel;
        this.memberRequirements = memberRequirements;
    }
}

export class TowerStateApiError extends Error {
    override readonly name = 'TowerStateApiError';
    readonly status: number;
    readonly errorCode?: 'run-publication-pending' | 'run-unavailable' | string;
    readonly leaseReleased?: boolean;

    constructor(message: string, status: number, errorCode?: string, leaseReleased?: boolean) {
        super(message);
        this.status = status;
        this.errorCode = errorCode;
        this.leaseReleased = leaseReleased;
    }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
    return withTowerFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        }, async res => {
            if (!res.ok) {
                const err = await res.json().catch(() => ({})) as { error?: string };
                throw new Error(err.error || TOWER_REQUEST_REFUSED);
            }
            return towerJson<T>(res);
        });
}

async function towerPartyFetch<T>(url: string, init?: RequestInit): Promise<T> {
    return withTowerFetch(url, init, async res => {
        if (!res.ok) {
            const errorBody = (await res.json().catch(() => null) ?? {}) as {
                error?: string;
                errorCode?: string;
                party?: TowerPartyView | null;
                members?: string[];
                requiredTier?: number;
                requiredFloor?: number;
                requiredLevel?: number;
                memberRequirements?: TowerPartyMemberRequirement[];
            };
            throw new TowerPartyApiError(
                typeof errorBody.error === "string" && errorBody.error || TOWER_REQUEST_REFUSED,
                res.status,
                errorBody.errorCode,
                errorBody.party,
                Array.isArray(errorBody.members) ? errorBody.members : undefined,
                errorBody.requiredTier,
                errorBody.requiredFloor,
                errorBody.requiredLevel,
                Array.isArray(errorBody.memberRequirements) ? errorBody.memberRequirements.filter(r => typeof r?.member === "string") : undefined,
            );
        }
        try {
            return await res.json() as T;
        } catch (error) {
            throw new TowerTransportError(error instanceof Error ? error.message : 'The Tower ready room response was lost.');
        }
    });
}

export type TowerPartyMutationTransport = (request: TowerPartyMutationRequest) => Promise<TowerPartyEnvelope>;
export type TowerPartyLaunchTransport = (request: TowerPartyLaunchRequest) => Promise<TowerPartyStartResponse>;

const ROOM_UNCONFIRMED = 'The Ready Room response was incomplete. Check your squad before making another change.';

async function postTowerPartyMutation(request: TowerPartyMutationRequest): Promise<TowerPartyEnvelope> {
    const result = await towerPartyFetch<TowerPartyEnvelope>('/api/towers/party', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
    });
    if (!validTowerRoomReply(result)) throw new TowerTransportError(ROOM_UNCONFIRMED);
    if (request.action !== "leave" && request.action !== "decline"
        && !result.party?.members?.some(m => m.slug === towerPlayerSlug(request.playerName))) {
        throw new TowerTransportError(ROOM_UNCONFIRMED);
    }
    return result;
}

async function postTowerPartyLaunch(request: TowerPartyLaunchRequest): Promise<TowerPartyStartResponse> {
    const result = await towerPartyFetch<TowerPartyStartResponse>('/api/towers/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
    });
    if (!result || result.partyId !== request.partyId || !isTowerBoard(result.session, result.runId, request.hostName)
        || (result.party != null && (!validTowerRoom(result.party) || result.party.id !== request.partyId))) {
        throw new TowerTransportError(ROOM_UNCONFIRMED);
    }
    return result;
}

/** Reuse an interrupted command exactly once. Switches, including logout and
 * re-entry on the same account, retire both the command and its reply. */
export async function replayTowerTransportOnce<T>(request: () => Promise<T>): Promise<T> {
    const current = capturePlayerSession();
    let result: T;
    try {
        result = await request();
    } catch (error) {
        if (!(error instanceof TowerTransportError) || !current()) throw error;
        result = await request();
    }
    if (!current()) throw new Error("The player changed. Reopen the battle.");
    return result;
}

/** Private authenticated ready-room status; the server only returns member/invited rooms. */
export async function fetchTowerParty(playerName: string, partyId?: string, signal?: AbortSignal): Promise<TowerPartyEnvelope> {
    const query = new URLSearchParams({ playerName });
    if (partyId) query.set('partyId', partyId);
    const result = await towerPartyFetch<TowerPartyEnvelope>(`/api/towers/party?${query.toString()}`, { signal });
    if (!validTowerRoomReply(result) || (result.party && partyId && result.party.id !== partyId)) {
        throw new TowerTransportError(ROOM_UNCONFIRMED);
    }
    return result;
}

export function mutateTowerPartyWithLostResponseRetry(
    playerName: string,
    mutation: TowerPartyMutation,
    transport: TowerPartyMutationTransport = postTowerPartyMutation,
): Promise<TowerPartyEnvelope> {
    const request = { playerName, requestId: createTowerPartyRequestId(), ...mutation } as TowerPartyMutationRequest;
    return replayTowerTransportOnce(() => transport(request));
}

export function launchTowerPartyWithLostResponseRetry(
    hostName: string,
    party: TowerPartyView,
    hostLoadout?: TowerHostLoadout,
    transport: TowerPartyLaunchTransport = postTowerPartyLaunch,
): Promise<TowerPartyStartResponse> {
    const request = {
        hostName,
        partyId: party.id,
        requestId: createTowerPartyRequestId(),
        expectedVersion: party.version,
        ...party.binding,
        ...(hostLoadout ? { hostLoadout } : {}),
    } as TowerPartyLaunchRequest;
    return replayTowerTransportOnce(() => transport(request));
}

/** Start a host-only Story run. AI teammates are added only through the Story Ready Room. */
export function startTowerRun(hostName: string, floor: number, hostLoadout?: TowerHostLoadout, routeChoice: TowerRouteChoiceId = 'rest-shrine'): Promise<{ runId: string; session: TowerSession; character?: Character; chargedRyo?: number; _saveVersion?: number }> {
    return postJson('/api/towers/start', { hostName, floor, hostLoadout, routeChoice });
}

/** Admin/dev compatibility only. Regular Spire progression requires an exact-four live ready room. */
export function startSpireRun(hostName: string, ascensionTier: number, hostLoadout?: TowerHostLoadout): Promise<{ runId: string; session: TowerSession }> {
    return postJson('/api/towers/start', { hostName, mode: 'spire', ascensionTier, hostLoadout });
}

/** Confirm membership and refresh the server-sealed session on entry. The join route is
 *  deliberately read-only: every actor was sealed from its own save at /start, and `loadout`
 *  remains in the body only for older-server compatibility. Best-effort failures stay soft. */
export async function joinTowerRun(runId: string, playerName: string, loadout: TowerHostLoadout): Promise<TowerSession | null> {
    try {
        const data = await postJson<{ session?: TowerSession }>('/api/towers/join', { runId, playerName, loadout });
        return isTowerBoard(data.session, runId, playerName) ? data.session : null;
    } catch {
        return null;
    }
}

/** Submit one action for the human's actor on their turn. Metadata is optional for legacy callers. */
export function submitTowerAction(runId: string, playerName: string, action: TowerActionInput, metadata?: TowerActionCommandMeta): Promise<TowerActionResponse> {
    return withTowerFetch('/api/towers/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId, playerName, ...action, ...metadata }),
    }, async res => {
        const body = await res.json().catch(() => null) as (TowerActionResponse & {
            error?: string;
            errorCode?: string;
        }) | null;
        const session = body?.session;
        // A stale turn may advance the board. A failed sign-in, another run
        // or a partial session must never replace the player's current fight.
        if (body && res.status !== 401 && res.status !== 403 && isTowerBoard(session, runId, playerName)) {
            const revision = session.actionVersion ?? 0;
            const currentVersion = body.currentVersion ?? body.actionVersion ?? revision;
            if (Number.isSafeInteger(revision) && revision >= 0 && currentVersion === revision) {
                if (res.ok && typeof body.applied === 'boolean') return { ...body, currentVersion };
                if (!res.ok) return {
                    applied: false,
                    reason: body.reason ?? body.errorCode ?? (res.status === 409 ? 'stale-version' : undefined),
                    session,
                    currentVersion,
                };
            }
        }
        if (res.ok) throw new TowerTransportError(TOWER_BOARD_PENDING);
        throw new Error(typeof body?.error === 'string' && body.error || TOWER_REQUEST_REFUSED);
    });
}

function createTowerClientToken(prefix: 'tower' | 'party'): string {
    const randomId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
    return `${prefix}_${randomId}`.slice(0, 80);
}

export function createTowerMoveToken(): string {
    return createTowerClientToken('tower');
}

export function createTowerPartyRequestId(): string {
    return createTowerClientToken('party');
}

/**
 * Retry exactly once only when fetch lost the response. The metadata object is
 * created once, so the replay can never accidentally mint a second move token.
 */
export async function submitTowerActionWithLostResponseRetry(
    runId: string,
    playerName: string,
    action: TowerActionInput,
    expectedVersion?: number,
    request: typeof submitTowerAction = submitTowerAction,
): Promise<TowerActionResponse> {
    const metadata: TowerActionCommandMeta = {
        moveToken: createTowerMoveToken(),
        ...(Number.isSafeInteger(expectedVersion) ? { expectedVersion } : {}),
    };
    return replayTowerTransportOnce(() => request(runId, playerName, action, metadata));
}

/** Reconnect / poll the live session (gated to run members). */
export async function fetchTowerState(runId: string, playerName: string, signal?: AbortSignal): Promise<TowerSession> {
    return withTowerFetch(`/api/towers/state?runId=${encodeURIComponent(runId)}&playerName=${encodeURIComponent(playerName)}`, { signal }, async res => {
        if (!res.ok) {
            const err = await res.json().catch(() => ({})) as { error?: string; errorCode?: string; leaseReleased?: boolean };
            throw new TowerStateApiError(err.error || TOWER_REQUEST_REFUSED, res.status, err.errorCode, err.leaseReleased);
        }
        const data = await towerJson<{ session: TowerSession } | null>(res);
        if (!data || !isTowerBoard(data.session, runId, playerName)) throw new TowerTransportError(TOWER_BOARD_PENDING);
        return data.session;
    });
}

/** Settle a completed run. Rewards pay only on squad clears; recorded consumables
 *  and throwables are finalized for any completed run. Idempotent. */
export async function settleTowerRun(runId: string, playerName: string): Promise<TowerSettleResponse> {
    const reply = await postJson<TowerSettleResponse>('/api/towers/settle', { runId, playerName });
    const slug = towerPlayerSlug(playerName);
    if (reply?.runId !== runId || typeof reply.settled !== 'boolean'
        || !['squad', 'enemy', 'draw', 'npc'].includes(reply.winner ?? '')
        || !reply.results || Array.isArray(reply.results) || !Object.hasOwn(reply.results, slug)
        || !Object.values(reply.results).every(result => typeof result?.paid === 'boolean')
        || (reply.consumables !== undefined && (!reply.consumables || typeof reply.consumables !== 'object'
            || Array.isArray(reply.consumables) || !Object.values(reply.consumables).every(result => typeof result?.consumed === 'boolean')))
        || (reply.character != null && !hasPlayerSave(reply, playerName))) {
        throw new TowerTransportError('Could not confirm your Tower result. Retry settlement.');
    }
    return reply;
}

/** Full lease-recovery projection, including a run that is still being republished. */
export async function fetchMyRunStatus(playerName: string): Promise<TowerMyRunStatus | null> {
    return withTowerFetch(`/api/towers/my-run?playerName=${encodeURIComponent(playerName)}`, undefined, async res => {
        // Pollers keep the last confirmed run on transport errors. Only an
        // explicit empty lease can clear it while a paid entry is publishing.
        if (!res.ok) throw new TowerTransportError(TOWER_BOARD_PENDING);
        const data = await res.json().catch(() => null) as TowerMyRunStatus | null;
        if (!data || (data.runId !== null && (typeof data.runId !== 'string' || !data.runId.trim()))
            || (data.leaseReleased !== undefined && typeof data.leaseReleased !== 'boolean')
            || (data.recoveryPending !== undefined && typeof data.recoveryPending !== 'boolean')
            || (data.pvpMatchId !== undefined && (typeof data.pvpMatchId !== 'string' || !data.pvpMatchId.trim()))
            || (data.runId === null ? data.recoveryPending || data.session != null : data.leaseReleased || data.pvpMatchId)) {
            throw new TowerTransportError(TOWER_BOARD_PENDING);
        }
        return data.runId || data.pvpMatchId || data.leaseReleased ? data : null;
    });
}

/** Backward-compatible active run helper for consumers that require a published session. */
export async function fetchMyRun(playerName: string): Promise<{ runId: string; session: TowerSession } | null> {
    const status = await fetchMyRunStatus(playerName);
    if (!status?.runId || status.session == null) return null;
    if (!isTowerBoard(status.session, status.runId, playerName)) throw new TowerTransportError(TOWER_BOARD_PENDING);
    return { runId: status.runId, session: status.session };
}

// ─── Endless Spire — weekly leaderboard (best tier cleared this week) ─────────
export type SpireLeaderboardRow = { rank: number; name: string; tier: number; village?: string; level?: number };
export type SpireWeeklyAffix = { id: string; name: string; blurb: string; icon: string };
export type SpireLeaderboard = { weekKey: string; total: number; weekEndsAt?: number; affix?: SpireWeeklyAffix; leaderboard: SpireLeaderboardRow[] };

/** Public weekly Spire board + this week's Blessing. Best-effort — a failure yields an empty board. */
export async function fetchSpireLeaderboard(top = 25): Promise<SpireLeaderboard> {
    try {
        return await withTowerFetch(`/api/towers/spire-leaderboard?top=${top}`, undefined, async res => {
            if (!res.ok) return { weekKey: '', total: 0, leaderboard: [] };
            const data = await res.json().catch(() => ({})) as Partial<SpireLeaderboard>;
            return {
                weekKey: data.weekKey ?? '', total: data.total ?? 0,
                weekEndsAt: typeof data.weekEndsAt === 'number' ? data.weekEndsAt : undefined,
                affix: data.affix && typeof data.affix.id === 'string' && typeof data.affix.name === 'string'
                    && typeof data.affix.blurb === 'string' ? data.affix : undefined,
                leaderboard: Array.isArray(data.leaderboard) ? data.leaderboard.filter(row =>
                    typeof row?.name === 'string' && row.name.trim() && Number.isSafeInteger(row.rank) && row.rank > 0
                    && Number.isSafeInteger(row.tier) && row.tier > 0) : [],
            };
        });
    } catch {
        return { weekKey: '', total: 0, leaderboard: [] };
    }
}
