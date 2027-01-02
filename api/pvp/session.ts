import { readVillageHush } from '../village/_hush.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import type { ActionReceipt } from '../_receipts.js';
import { createHash, randomUUID, randomBytes } from 'crypto';
import { isDeepStrictEqual } from 'node:util';
import { combatSpawnPositions } from '../combat-core/spawns.js';
import { kv } from '../_storage.js';
import { storedValueEquals } from '../_stored-value.js';
import { withKvLock } from '../_lock.js';
import { isWildSector, sectorBiomeOf } from '../../shared/sector-geo.js';
import { coastBiomeOf } from '../../shared/coast-world.js';
import { sealDuelGround,type DuelGround } from './_duel-ground.js';
import { withDuelWitnesses } from './_duel-witnesses.js';
import { resolveSectorWeather, sectorWeatherElements } from '../../shared/sector-weather.js';
import { PVP_PREFIGHT_COUNTDOWN_MS } from '../../shared/pvp-turn.js';
import { shieldExpiryForGrant } from '../combat-core/shields.js';
import { isCancelledUnstartedPvpDuel, PVP_OPPONENT_UNAVAILABLE, PVP_RANKED_NO_CONTEST, pvpJoinWindowLapsed } from '../../shared/pvp-cancellation.js';
import { clanBareSlug, cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin, playerSessionsEnabled } from '../_auth.js';
import { enforceRateLimitKv, PUBLIC_READ_IP_BACKSTOP, requestPlayerKey } from '../_ratelimit.js';
import { onlineStore } from '../_realtime/online-store.js';
import { strongholdLocation } from '../_stronghold-presence.js';
import { villageCampaignStronghold } from '../_village-war-campaign.js';
import { sealEspionageBattleEvidence, type EspionageBattleEvidence } from '../_village-war-field-operations.js';
import { sessionOpponentBlock, worldInteractionBlock, isBelowAttackableFloor, ATTACKABLE_MIN_LEVEL } from '../_realtime/presence-gating.js';
import { journeyChallengeLocation } from '../first-pact/_journey-presence.js';
import { rankedLevelEligible, RANKED_LEVEL_WARNING } from '../../shared/ranked-eligibility.js';
import {
    consumeRankedMatchTokenForBattle,
    proveRankedMatchTokenForBattle,
    provePlayerRankedMatchToken,
} from '../_ranked-match-token.js';
import {
    activatePlayerRankedAdmission,
    getPlayerRankedAdmission,
    makePlayerRankedSessionOrphanTombstone,
    markPlayerRankedSessionPublished,
    readPetRankedSeasonGateFresh,
    parsePlayerRankedSessionCloseTombstone,
    parsePlayerRankedSessionOrphanTombstone,
    playerRankedOrphanTombstoneMatchesAdmission,
    PLAYER_RANKED_ORPHAN_TOMBSTONE_TTL_SECONDS,
    type PlayerRankedAdmission,
} from '../pet/_ranked-preparation.js';
import {
    isPvpSessionPublicationCapability,
    makePvpSessionPublicationTombstone,
    pvpSessionPublicationTombstoneFor,
    pvpSessionPublicationTombstoneMatchesCapability,
    PVP_PUBLICATION_ADMIN_CREATOR,
    PVP_SESSION_PUBLICATION_TOMBSTONE_TTL_SECONDS,
    type PvpSessionPublicationCapability,
} from './_session-publication-tombstone.js';
import { releaseChallengePvpReservation, reserveChallengeForPvpSession } from './_challenge-authorization.js';
import { enforcePvpTurnDeadline } from './_turn-deadline.js';
import { isPvpSessionLapsed } from './_lapse-rules.js';
import { terminalizeLapsedPvpSession } from './_lapse.js';
import { PVP_ACTIVE_ROW_TTL } from '../combat-core/constants.js';
import {
    matchesClanWarPvpSession,
    readActiveClanWarDuel,
    releaseClanWarPvpReservation,
    requireClanWarPvpReservation,
    reserveClanWarPvpSession,
} from './_clan-war-authorization.js';
import { JUTSU_CATALOG } from './_jutsu-catalog.js';
import { LEGACY_JUTSU_CATALOG, LEGACY_JUTSU_ID_BY_LEGACY } from './_legacy-jutsu-catalog.js';
import { legacySignatureMasteryLevel } from '../../shared/legacy-signature.js';
import { legacyEnabled, LEGACY_PVP_RECEIPT_TTL_SECONDS } from '../_legacy-track.js';
import { deriveCombatMultipliers, deriveEquipmentStatBonuses, derivePveBonuses, buildItemLookup } from './_multipliers.js';
import { namedGearFitsEquipSlot } from '../../shared/named-gear-rules.js';
import { isQuestOnlyItem } from '../../shared/quest-items.js';
import { weaponEffectValueCap } from '../../shared/schematic-roll.js';
import { combatEquipment } from '../../shared/gathering-tools.js';
import { territoryRewardsSuspended } from '../_territory-lifecycle.js';
import { terrainBuffStatToJutsuType } from '../clan/territory/_assign-core.js';
import { coastHomeSchool } from '../coast/_land.js';
import { sealedSectorWeather } from '../_sector-weather-seal.js';
import { carriedBloodlines, characterMayUseJutsu } from './_bloodline-gate.js';
import { loadAdminCombatContent, type AdminCombatContent } from '../_admin-content.js';
import { safeLogValue } from '../_safe-log.js';
import { KNOWN_TAG_NAMES, STACKABLE_STATUS, canonicalTagName, REQUIRES_DAMAGE_TAGS, jutsuHasFixedEffectPower, FIXED_EFFECT_STANDARD_EP } from './_tags.js';
import { sanitizeJutsuVisualEffect } from '../_jutsu-visuals.js';
import { normalizePlayerBloodlineJutsus } from '../bloodlines/_jutsu-schema.js';
import { battleLockFlagsForPlayers, isIncapacitated, settleSaveRecord } from '../_elapsed-state.js';
import { COMBAT_RESOURCES_V2, v2JutsuCosts } from '../_combat-resources.js';
import { CHAKRA_CAP_V2, STAMINA_CAP_V2 } from '../_xp-engine.js';
import { augmentSaveWithForgedDefs, FORGED_ITEM_ID } from '../_forged-item-registry.js';
import { maxLoadout } from '../_entitlements.js';
import { findTowerBattleStartConflict, towerBattleActiveErrorBody } from '../_tower-battle-guard.js';
import {
    PLAYER_RANKED_V2_DISABLED_MESSAGE,
    playerRankedV2AdmissionsEnabled,
} from './_player-ranked-rollout.js';
import {
    projectRankedFormatCharacter,
    sealRankedFormatCombatCharacter,
    resolveRankedFormatWeaponId,
    sealRankedFormatItemCharges,
} from './_ranked-format.js';
import {
    activatePvpPendingSessionPointer,
    clearPvpPendingSessionPointer,
    loadPvpPendingSessionPointer,
    pendingPointerMatchesSession,
    pendingPointerForSessionRole,
    pvpPendingReservationIsFresh,
    publishPvpPendingSessionPointer,
    requirePvpPendingSessionOwnership,
} from './_pending-session.js';
import {
    ensurePvpTerminalRecoveryPublication,
    loadPvpRewardRecoverySnapshot,
    sealPvpRewardRecoverySnapshot,
} from './_reward-recovery.js';
import { pvpRewardCompletionStatus } from './_reward-completion.js';
import {
    sectorWarRoleOf,
    type SealedWarRoleEvidence,
} from '../_war-role.js';
import { pvpSessionHp } from './_low-level-hp.js';
import { worldBossPvpProtectionBlock, withWorldBossPvpLock } from '../world-boss-event/_pvp-protection.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { cinderholdPortraitForModel } from '../../shared/cinderhold-world-models.js';
import { isPlayerModel, readStarterWorldModel } from '../../shared/player-model-ref.js';
import { npcDuelPays, npcSeatOf as npcSeatOfSession, sealNpcDuel, type NpcDuelStamp } from '../_npc-duel.js';

// combatResourcesV2: seal each jutsu's concrete one-bar cost (chakra XOR stamina)
// from the fighter's level + specialty, so move.ts's existing per-bar deduction
// splits the two bars for free. No-op (list returned unchanged) when the flag is
// off. Applied AFTER legacy stamping so 60-AP "Any" signatures already carry a
// concrete type. See docs/chakra-stamina-redesign-plan.md.
function sealV2JutsuCosts(list: unknown, level: number, specialty: string): unknown {
    if (!COMBAT_RESOURCES_V2 || !Array.isArray(list)) return list;
    return list.map((j) => {
        const jj = (j ?? {}) as { ap?: number; type?: string; chakraCost?: number; staminaCost?: number };
        return { ...jj, ...v2JutsuCosts(jj, level, specialty) };
    });
}

export type PvpStatus = {
    name: string;
    /** Server-authored jutsu, weapon, or zone that created this effect. */
    source?: string;
    rounds: number;
    activeRound?: number;
    /** Status remains usable before this round, then yields to a deferred refresh. */
    inactiveRound?: number;
    percent?: number;
    amount?: number;
    // 'Increase Discipline' only: which offense composite the stack lifts.
    // Captured from the cast jutsu's type in applyJutsu (never client-supplied),
    // read back by disciplineBonuses when the capped fighters are built.
    discipline?: 'Taijutsu' | 'Bukijutsu' | 'Genjutsu' | 'Ninjutsu';
    kind: 'positive' | 'negative';
};

// Structured "your action did not apply" annotation. Attached ONLY to a direct
// /api/pvp/move RESPONSE (never persisted to KV, never on GET/SSE) so an invalid
// action explains itself instead of returning an unchanged session that looks
// like the game froze. `applied:false` is the contract; the client surfaces
// `reason` and keeps the player's pending selection so they can adjust.
export type PvpRejection = {
    applied: false;
    reason: string;
    serverRound: number;
    activePlayer: 'p1' | 'p2';
};

export type PvpFighter = {
    name: string;
    hp: number;
    /** Server-sealed unlimited-health score attack. */
    unlimitedHealth?: boolean;
    damageReceived?: number;
    finiteHpAtScoreAttackCutover?: number;
    maxHp: number;
    chakra: number;
    maxChakra: number;
    stamina: number;
    maxStamina: number;
    shield: number;
    /** Round at whose start the remaining shield disappears. */
    shieldExpiresAtRound?: number;
    statuses: PvpStatus[];
    character: Record<string, unknown>;
    pos: number; // hex grid position (0–119 for 12×10 grid)
};

export type PvpGroundEffect = {
    id: string;
    owner: 'p1' | 'p2';
    name: string;
    /** 'occupant' = a 40-AP buff tile for whoever stands on it; absent = hostile field. */
    kind?: 'occupant';
    tiles: number[];
    rounds: number;
    /** First round in which the zone may reapply after its one cast-time hit. */
    activeRound?: number;
    /** Whether an in-zone target actually consumed the opener's cast-time pulse. */
    castPulseConsumed?: boolean;
    /** Casting jutsu's bloodline rank, so a zone's Poison answers to the same rank ceiling as a direct cast. */
    bloodlineRank?: string;
    tags: Array<{ name: string; percent?: number; amount?: number }>;
};

export type PvpSession = {
    villageWarEspionage?: EspionageBattleEvidence[];
    villageWarObjective?: { warId: string; generation: number; objectiveId: string; runId: string };
    battleId: string;
    /** Exact stable-create request generation; lets a lost POST ACK resume the original row. */
    createRequestFingerprint?: string;
    /**
     * Server-owned monotonic projection revision. Creation starts at 1 and
     * every persisted live mutation advances it exactly once. Clients use this
     * only to reject late Realtime/SSE/HTTP snapshots; it is never accepted
     * from a session-create or move request.
     *
     * Optional only for the bounded lifetime of pre-deploy sessions and older
     * test fixtures. New sessions always carry it and the first successful move
     * upgrades a legacy row to a revisioned projection.
     */
    stateRevision?: number;
    p1: PvpFighter;
    p2: PvpFighter;
    round: number;
    activePlayer: 'p1' | 'p2'; // whose turn it is
    /** First actor in each two-turn round. Legacy rows omit this and use p1. */
    roundOpener?: 'p1' | 'p2';
    ap: { p1: number; p2: number };
    actionsThisTurn: number;
    cooldowns: { p1: Record<string, number>; p2: Record<string, number> };
    groundEffects?: PvpGroundEffect[];
    log: string[];
    status: 'active' | 'done';
    terminalReason?: 'cancelled-unjoined' | 'no-show';
    winner: 'p1' | 'p2' | 'draw' | null;
    // Durable proof that this battle was created by a sanctioned server flow.
    // A client may still create an unsanctioned/casual session, but every reward
    // consumer fails closed unless this stamp exists AND both fighters joined.
    rewardAuthority?: 'challenge' | 'clan-war' | 'ranked' | 'world' | 'road' | 'admin';
    /** Server-purpose authority independent of the caller's optional payout flag. */
    progressionAuthorityVersion?: 1;
    // World raids bind the authenticated session creator as the attacker.
    // Fighter ordering is presentation input and cannot establish raid credit.
    worldAttacker?: { side: 'p1' | 'p2'; name: string; village?: string; clan?: string };
    firstPactRoad?:boolean;
    /** Server-sealed territory target and damage evidence at battle creation. */
    worldTerritoryEvidence?: {
        version: 1;
        sector: number;
        ownerClan: string;
        ownerVillage: string;
        raidDamage: number;
        observedAt: number;
    };
    /** Immutable server role evidence used by village-war continuation. Seats
     * or Anbu appointments granted after battle creation cannot amplify it. */
    warRoleEvidence?: SealedWarRoleEvidence;
    challengeId?: string;
    /** Server-derived official Kage duel prerequisite. Moves help it forward
     * before combat can advance; the browser cannot opt out or forge it. */
    kageDuelAuthority?: { version: 1; village: string; challengeId: string };
    clanWarId?: string;
    clanWarChallengeId?: string;
    joined?: { p1: boolean; p2: boolean };
    fleedBy?: 'p1' | 'p2';
    /**
     * Sealed copy of the create-time `useCurrentVitals` decision. Both fighters
     * were hydrated from their saves, so terminal settlement must write the
     * vitals back (api/pvp/_vitals-settlement.ts). A spar/ranked/arena row is
     * `false` and settles nothing, because it reset both fighters to full on
     * entry. Absent on rows sealed before this field existed; readers fall back
     * to `rewardAuthority === 'world'`.
     */
    continuousVitals?: boolean;
    createdAt: number;
    /** Immutable server time sealed by the CAS that first terminalizes combat. */
    endedAt?: number;
    /** Set only when the duel was terminalized because it LAPSED (F08): the expiry it lapsed at. */
    lapsedAt?: number;
    // Stamped every time a successful move commits. Used as a crashed-tab
    // fallback by the 'claim-afk-win' action — if the active player hasn't
    // moved in 90s the inactive player can claim the win even if the
    // round-timer never fired.
    lastMoveAt?: number;
    /**
     * Server time the active player's clock last (re)started: stamped by
     * endTurn, by the join that seats the second fighter (offset by the
     * pre-fight countdown), and — crucially — again by `commit()` on every REAL
     * action, so it means "since your last action", not "since your turn
     * began". A turn allows several actions; anchoring the deadline to the turn
     * start capped a multi-action turn at one turn length.
     * `api/pvp/_turn-deadline.ts` auto-waits the active player once
     * `now > turnStartedAt + PVP_TURN_MS + PVP_TURN_GRACE_MS`
     * (shared/pvp-turn.ts). The browser's ring is anchored to this same stamp.
     * Absent on pre-deploy rows: the first enforcement check stamps it instead
     * of lapsing the turn.
     */
    turnStartedAt?: number;
    // Consecutive auto-waited (timer-expired) turns per player where the
    // player took ZERO real actions. Resets to 0 on any non-auto action.
    // claim-afk-win succeeds when opponent's count reaches 2 — i.e., they
    // let the 45s round timer run out twice in a row without doing anything.
    // Incremented by the client's legacy `auto: true` wait AND by the server's
    // own deadline enforcement (the server never trusts the flag to bypass it).
    consecAutoWait?: { p1?: number; p2?: number };
    // Server-sealed combat-consumable budget. `itemCharges` is the remaining
    // uses per equipped item id for each fighter, sealed at create time from
    // their save's owned count (the Rejuvenation Potion / any "potion" slot is
    // additionally capped at POTION_USES_PER_BATTLE). move.ts decrements a
    // charge on each throw / consumable / potion use and rejects at 0;
    // `itemsUsed` tallies what was actually spent so claim-rewards can deduct it
    // from the save inventory at settlement. Ranked Format is the exception:
    // its version stamp identifies a fixed neutral kit that is validated but
    // never charged to either player's inventory. Absent on legacy in-flight
    // sessions (move.ts then treats every consumable as unlimited, the old
    // behaviour).
    itemCharges?: { p1: Record<string, number>; p2: Record<string, number> };
    itemsUsed?: { p1: Record<string, number>; p2: Record<string, number> };
    /**
     * V1 disabled mutable-inventory consumables for every real fighter (the
     * budget was pinned to zero at create and move refused the spend). V2
     * seals a real fighter's charges from their save exactly like an NPC's,
     * move spends against that budget, and settlement deducts what was used,
     * forgiving any shortfall the player created by moving the item mid-fight
     * rather than wedging their claim. Player-ranked V2 uses the separately
     * stamped Ranked Format neutral budget (see `rankedFormatVersion` below).
     * Missing-version in-flight sessions keep the legacy post-battle debit
     * during rolling deployment.
     */
    pvpConsumableAuthorityVersion?: 1 | 2;
    /** New sessions require the durable browser continuation/ACK protocol. */
    pvpCompletionAuthorityVersion?: 1;
    /** New sessions settle Vanguard rewards through the crash-recoverable save-marker saga. */
    vanguardRewardAuthorityVersion?: 2;
    // Which sides resolved to an authoritative SAVE at create time (real
    // players). claim-rewards settles a side's consumables from EITHER player's
    // claim, but ONLY for sides stamped real here — an NPC opponent that
    // happens to share a real player's name (sector wanderers mimic player
    // names) must never cause a deduction from that player's save. Absent on
    // legacy in-flight sessions → claim-rewards falls back to claimer-only.
    realFighters?: { p1: boolean; p2: boolean };
    /** A Cinderhold NPC duel the server plays (api/_npc-duel.ts). Sealed at create. */
    npcDuel?: NpcDuelStamp;
    // Environment snapshot captured at create time. /api/pvp/move reads
    // these from the session instead of trusting the request body — stops
    // clients from changing biome / weather between rounds.
    biome?: string;
    weatherPositiveElement?: string;
    weatherNegativeElement?: string;
    // Idempotency for move retries. Client generates a per-move UUID
    // and includes it in every POST /api/pvp/move. Server appends to
    // this ring buffer (capped at PVP_MOVE_TOKEN_HISTORY) after a
    // successful move. A retry that arrives with a token already in
    // the list short-circuits with the current session state instead
    // of re-applying the move.
    recentMoveTokens?: string[];
    /**
     * One replay capsule for the latest committed combat action. The capsule is
     * replaced only after the preceding action receipt has been made durable,
     * allowing a retry/next move to repair a crash immediately after combat CAS.
     */
    lastActionReceipt?: {
        version: 1;
        stateRevision: number;
        receipt: ActionReceipt;
    };
    // Server-authoritative ranked-rating snapshot (audit #7 / Stage 3).
    // Set ONLY when this session is a ranked match: `ranked` flags it,
    // `rankedKind` selects the ladder, and p1Rating/p2Rating are each
    // fighter's pre-match Elo read from their SAVE at create time (not from
    // the client body). claim-rewards uses these + the server-verified
    // winner to compute and credit the rating change, so the client can no
    // longer fake the delta. Absent on casual / clan-war / tournament fights.
    ranked?: boolean;
    rankedKind?: 'player' | 'pet';
    /**
     * Player-ranked v2 deliberately keeps `ranked !== true` so d76a claim
     * workers are economically inert during the staged rollout. Only upgraded
     * workers recognize this exact authority version and the bound gate proof.
     */
    playerRankedAuthorityVersion?: 2;
    /** Fixed neutral loadout/consumable ledger; never debited from inventory. */
    rankedFormatVersion?: 1;
    p1Rating?: number;
    p2Rating?: number;
    rankedMatchId?: string;
    rankedSeasonId?: number;
    rankedSeasonEpoch?: number;
    // Server-authoritative base PvP-win reward (audit #7 / Stage 3 Phase 3).
    // `baseRewards` opts this session into server crediting of the winner's base
    // ryo + XP (via the ported gainXp) on claim-rewards; `rewardSector` is the
    // battle's sector, used ONLY for the Death's Gate (99) bonus — everything
    // else is read from the winner's full save under the claim lock. Absent on
    // pre-Phase-3 / non-opted sessions, which keep the NX-only casual path.
    /** Server-verified world PvP with both fighters inside sector 99 at creation. */
    rewardStronghold?: 'deathsgate';
    /** Successfully committed casts, unique per side; never accepted from a client. */
    jutsuUsed?: { p1: string[]; p2: string[] };
    baseRewards?: boolean;
    rewardSector?: number;
    duelGround?: DuelGround;
    // Response-only (see PvpRejection) — present on a /api/pvp/move reply when the
    // submitted action was rejected. NEVER written to KV; stripped implicitly
    // because rejects don't persist the session.
    rejected?: PvpRejection;
    // Cosmetic floating-number events for the LAST resolved action / DoT tick:
    // the TRUE per-hit damage/heal per fighter (the same values written to the
    // combat log), NOT a client-side HP delta. `fxSeq` is a monotonic counter
    // bumped whenever a new fx batch is set, so a client renders each batch
    // exactly once regardless of poll cadence (and overkill / multi-hit reads the
    // real number instead of the post-clamp remainder). Display-only — combat
    // never reads these back.
    fx?: HitFxTarget[];
    fxSeq?: number;
    // Optional visual-only action effects for the LAST resolved action / DoT tick.
    // Kept separate from numeric fx so existing floating-number events stay stable.
    vfx?: CombatVfxTarget[];
    vfxSeq?: number;
    /** Season close exact-CAS fence. Active moves derived before it must lose. */
    rankedCloseFence?: {
        version: 'player-ranked-session-close-fence-v1';
        matchId: string;
        seasonId: number;
        seasonEpoch: number;
        transitionId: string;
        fencedAt: number;
    };
};

export const PLAYER_RANKED_SESSION_AUTHORITY_VERSION = 2 as const;

export const INITIAL_PVP_STATE_REVISION = 1 as const;

/** Advance a persisted session projection without trusting client input. */
export function nextPvpStateRevision(session: Pick<PvpSession, 'stateRevision'>): number {
    const current = session.stateRevision ?? 0;
    if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER) {
        throw new Error('pvp-session-revision-invalid');
    }
    return current + 1;
}

export function isPlayerRankedV2Session(session: Pick<
    PvpSession,
    'ranked' | 'rankedKind' | 'playerRankedAuthorityVersion' | 'rankedMatchId'
    | 'rankedSeasonId' | 'rankedSeasonEpoch' | 'rewardAuthority' | 'baseRewards'
>): boolean {
    return session.playerRankedAuthorityVersion === PLAYER_RANKED_SESSION_AUTHORITY_VERSION
        && session.ranked !== true
        && session.rankedKind === 'player'
        && typeof session.rankedMatchId === 'string'
        && Number.isSafeInteger(session.rankedSeasonId)
        && Number(session.rankedSeasonId) > 0
        && Number.isSafeInteger(session.rankedSeasonEpoch)
        && Number(session.rankedSeasonEpoch) > 0
        && session.rewardAuthority === 'ranked'
        && session.baseRewards !== true;
}

/** A close-fenced active row is terminal no-contest control data for readers. */
export function pvpSessionHasRankedCloseFence(value: unknown): value is PvpSession {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const session = value as Partial<PvpSession>;
    const fence = session.rankedCloseFence;
    if (!fence || typeof fence !== 'object') return false;
    return session.status === 'active'
        && typeof session.battleId === 'string'
        && isPlayerRankedV2Session(session as PvpSession)
        && fence.version === 'player-ranked-session-close-fence-v1'
        && fence.matchId === session.rankedMatchId
        && fence.seasonId === session.rankedSeasonId
        && fence.seasonEpoch === session.rankedSeasonEpoch
        && typeof fence.transitionId === 'string'
        && fence.transitionId.length > 0
        && Number.isSafeInteger(fence.fencedAt)
        && fence.fencedAt > 0;
}

/** New authority plus legacy in-flight v1 rows that upgraded workers must drain. */
export function isAuthoritativePlayerRankedSession(session: PvpSession): boolean {
    return isPlayerRankedV2Session(session)
        || (session.ranked === true && session.rankedKind === 'player');
}

/**
 * Player-ranked V2 admissions already prove both players accepted the exact
 * queue pairing. Sessions written before direct queue seating shipped can
 * still carry the old p2=false handshake state, which would leave an otherwise
 * valid match waiting forever. Upgrade only that verified authority shape,
 * under CAS, when either client next reads the session.
 */
async function seatVerifiedPlayerRankedSession(
    battleId: string,
    session: PvpSession,
): Promise<PvpSession> {
    if (!isPlayerRankedV2Session(session) || session.status !== 'active') return session;
    const bothSeated = session.joined?.p1 === true && session.joined?.p2 === true;
    const clockStarted = Number.isFinite(session.turnStartedAt) && Number(session.turnStartedAt) > 0;
    if (bothSeated && clockStarted) return session;

    const upgraded: PvpSession = {
        ...session,
        stateRevision: nextPvpStateRevision(session),
        joined: { p1: true, p2: true },
        ...(clockStarted ? {} : { turnStartedAt: Date.now() + PVP_PREFIGHT_COUNTDOWN_MS }),
    };
    if (await kv.compareSet(`pvp:${battleId}`, session, upgraded, {
        ex: PVP_ACTIVE_ROW_TTL,
    })) return upgraded;

    // A concurrent join or move won the race. Its committed projection is the
    // authority; a later poll retries the migration only if it still needs it.
    const current = await kv.get<PvpSession>(`pvp:${battleId}`);
    return current?.battleId === battleId ? current : session;
}

export function playerRankedSessionMatchesAdmission(
    session: PvpSession,
    admission: PlayerRankedAdmission,
): boolean {
    const p1 = safeName(session.p1?.name ?? '');
    const p2 = safeName(session.p2?.name ?? '');
    const pair = [p1, p2].sort();
    const p1Rating = p1 === admission.a ? admission.aRating : admission.bRating;
    const p2Rating = p2 === admission.a ? admission.aRating : admission.bRating;
    return session.battleId === admission.battleId
        && isPlayerRankedV2Session(session)
        && session.rankedMatchId === admission.matchId
        && session.rankedSeasonId === admission.seasonId
        && session.rankedSeasonEpoch === admission.seasonEpoch
        && pair[0] === admission.a
        && pair[1] === admission.b
        && session.p1Rating === p1Rating
        && session.p2Rating === p2Rating;
}

function pvpSessionMatchesCreateRetry(existing: unknown, desired: PvpSession): existing is PvpSession {
    if (!existing || typeof existing !== 'object' || Array.isArray(existing)) return false;
    const row = existing as Partial<PvpSession>;
    return row.battleId === desired.battleId
        && row.createdAt === desired.createdAt
        && row.createRequestFingerprint === desired.createRequestFingerprint
        && safeName(String(row.p1?.name ?? '')) === safeName(desired.p1.name)
        && safeName(String(row.p2?.name ?? '')) === safeName(desired.p2.name)
        && row.challengeId === desired.challengeId
        && row.clanWarId === desired.clanWarId
        && row.clanWarChallengeId === desired.clanWarChallengeId
        && row.rankedMatchId === desired.rankedMatchId
        && row.rankedKind === desired.rankedKind
        && row.rewardStronghold === desired.rewardStronghold
        && row.rewardAuthority === desired.rewardAuthority
        && row.rewardSector === desired.rewardSector
        && isDeepStrictEqual(row.worldAttacker, desired.worldAttacker)
        && (row.status === 'active' || row.status === 'done');
}

// Publication can be interrupted after the battle insert but before the
// season acknowledges it. A POST retry must repair that gap before it tells
// the player that a fight can be resumed.
async function confirmRankedPublication(session: PvpSession, publishing?: PlayerRankedAdmission): Promise<PvpSession | null> {
    if (publishing && !playerRankedSessionMatchesAdmission(session, publishing)) throw new Error('player-ranked-session-authority-conflict');
    if (!isPlayerRankedV2Session(session) || session.status === 'done') return session;
    if (pvpSessionHasRankedCloseFence(session as unknown)) return null;
    let admission = publishing;
    if (!admission) {
        const gate = await readPetRankedSeasonGateFresh(kv);
        admission = gate?.playerAdmissions.find(row => row.matchId === session.rankedMatchId);
        if (!admission || admission.phase === 'cancelled') return null;
        if (admission.phase !== 'active' || !playerRankedSessionMatchesAdmission(session, admission)) {
            throw new Error('player-ranked-session-authority-conflict');
        }
        if (gate?.state === 'open' && admission.sessionPublishedAt) return session;
    }
    try {
        const confirmed = await markPlayerRankedSessionPublished(kv, admission.matchId, session.battleId, Date.now());
        if (confirmed.phase === 'active' && playerRankedSessionMatchesAdmission(session, confirmed)) return session;
    } catch (error) {
        // A transport failure leaves a retryable publication. Only a definitive
        // refusal by the season can retire a battle.
        if (!(error instanceof Error) || !['player-ranked-season-admission-closed', 'player-ranked-admission-session-conflict'].includes(error.message)) {
            throw error;
        }
    }
    const terminal = await quarantineUnconfirmedPlayerRankedSession(admission);
    if (!terminal) return null;
    // Closing the season can lose its final write to a completed fight. Only
    // the exact creation that this request saw can supply that result.
    if (terminal.status !== 'done' || !pvpSessionMatchesCreateRetry(terminal, session)
        || !playerRankedSessionMatchesAdmission(terminal, admission)) {
        throw new Error('player-ranked-session-authority-conflict');
    }
    return terminal;
}

async function quarantineUnconfirmedPlayerRankedSession(
    admission: PlayerRankedAdmission,
): Promise<PvpSession | null> {
    if (!admission.battleId) throw new Error('player-ranked-quarantine-battle-missing');
    const gate = await readPetRankedSeasonGateFresh(kv);
    if (gate?.state === 'closing' && gate.transitionId && gate.seasonId === admission.seasonId && gate.epoch === admission.seasonEpoch) {
        // A season transition requires its own cancellation marker. The same
        // helper the close runner uses preserves a terminal win that won the race.
        const { fencePlayerRankedSessionForClose } = await import('./_session-mutation.js');
        const result = await fencePlayerRankedSessionForClose(kv, admission, gate.transitionId, Date.now());
        return result.status === 'terminal' ? result.session : null;
    }
    const key = `pvp:${admission.battleId}`;
    const tombstone = makePlayerRankedSessionOrphanTombstone(admission, Date.now());
    for (let attempt = 0; attempt < 20; attempt += 1) {
        const current = await kv.get<unknown>(key);
        if (playerRankedOrphanTombstoneMatchesAdmission(current, admission)
            || parsePlayerRankedSessionCloseTombstone(current)?.battleId === admission.battleId
            || pvpSessionHasRankedCloseFence(current)) return null;
        if (current !== null
            && (!current || typeof current !== 'object' || Array.isArray(current)
                || !playerRankedSessionMatchesAdmission(current as PvpSession, admission))) {
            // Another exact close/cancellation capability already blocks this
            // battle id. Never overwrite a foreign row merely to improve the
            // response path.
            throw new Error('player-ranked-quarantine-authority-conflict');
        }
        if (current && (current as PvpSession).status !== 'active') return current as PvpSession;
        try {
            if (await kv.compareSet(key, current, tombstone, {
                ex: PLAYER_RANKED_ORPHAN_TOMBSTONE_TTL_SECONDS,
            })) return null;
        } catch (error) {
            const recovered = await kv.get<unknown>(key).catch(() => null);
            if (playerRankedOrphanTombstoneMatchesAdmission(recovered, admission)
                && isDeepStrictEqual(recovered, tombstone)) return null;
            throw error;
        }
    }
    throw new Error('player-ranked-quarantine-busy');
}

/**
 * Take back the exact row this request published when the rest of the
 * publication saga failed.
 *
 * The battle id is fenced with a same-capability tombstone rather than simply
 * deleted, so that a stale copy of this very request — one still paused inside
 * the publication block — cannot re-place the row after we walked away from it
 * and leave a live session that no recovery pointer indexes. The identical
 * request retrying is the one writer allowed to take the id back; see
 * _session-publication-tombstone.ts for why both halves of that rule matter.
 *
 * Player-ranked battle ids are exempt: the admission gate owns them and its own
 * cancellation CAS only tolerates the exact session row, its own orphan
 * tombstone, or absence. Those keep the delete.
 */
async function rollbackExactUnownedPvpSession(
    expected: PvpSession,
    capability: PvpSessionPublicationCapability | null,
): Promise<void> {
    const key = `pvp:${expected.battleId}`;
    const fence = capability
        && !isAuthoritativePlayerRankedSession(expected)
        && isPvpSessionPublicationCapability(capability)
        && capability.battleId === expected.battleId
        ? capability
        : null;
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const current = await kv.get<unknown>(key);
        if (current === null) return;
        if (fence && pvpSessionPublicationTombstoneMatchesCapability(current, fence)) return;
        // `current` is the stored JSON form; `expected` is the in-memory session.
        if (!storedValueEquals(current, expected)) {
            throw new Error('pvp-session-publication-rollback-conflict');
        }
        if (!fence) {
            try {
                if (await kv.delIfEqual(key, current)) return;
            } catch (error) {
                const recovered = await kv.get<unknown>(key);
                if (recovered === null) return;
                throw error;
            }
            continue;
        }
        const tombstone = makePvpSessionPublicationTombstone(fence, Date.now());
        try {
            if (await kv.compareSet(key, current, tombstone, {
                ex: PVP_SESSION_PUBLICATION_TOMBSTONE_TTL_SECONDS,
            })) return;
        } catch (error) {
            const recovered = await kv.get<unknown>(key).catch(() => null);
            if (pvpSessionPublicationTombstoneMatchesCapability(recovered, fence)) return;
            throw error;
        }
    }
    throw new Error('pvp-session-publication-rollback-busy');
}

export function pvpSessionMayReward(session: Pick<PvpSession, 'rewardAuthority' | 'joined'> & Partial<Pick<PvpSession, 'p1' | 'p2' | 'npcDuel' | 'battleId' | 'status' | 'winner' | 'endedAt'>>): boolean {
    // A fight with a Cinderhold NPC pays only when it is an AI duel the server
    // sealed as payable AND (owner ruling 2026-11-11, "Only player wins") the
    // player WON it with a pay slot to spend: the first win over that NPC
    // today, within the daily cap (api/_npc-duel.ts npcDuelPays; every paying
    // path settles that slot first, settleNpcDuelWin). A loss pays nothing.
    // Under admin control it never pays: losing on purpose must not feed a
    // friend purses, raid progress or standing. The NPC's own claim is never
    // credited (claim-rewards).
    if (isNpcAccount(String(session.p1?.name ?? '')) || isNpcAccount(String(session.p2?.name ?? ''))) {
        if (session.npcDuel?.version !== 1 || !npcDuelPays(session)) return false;
    }
    return !!session.rewardAuthority && session.joined?.p1 === true && session.joined?.p2 === true;
}

export function sealedWorldRaidAttacker(
    session: Pick<PvpSession, 'rewardAuthority' | 'worldAttacker' | 'p1' | 'p2' | 'firstPactRoad'>,
): { side: 'p1' | 'p2'; name: string; village: string; clan: string } | null {
    if (session.firstPactRoad || session.rewardAuthority !== 'world') return null;
    const side = session.worldAttacker?.side;
    const name = safeName(String(session.worldAttacker?.name ?? ''));
    if ((side !== 'p1' && side !== 'p2') || !name) return null;
    const fighterName = safeName(String(side === 'p1' ? session.p1.name : session.p2.name));
    if (fighterName !== name) return null;
    const fighter = side === 'p1' ? session.p1 : session.p2;
    const sealedVillage = String(fighter.character?.village ?? '').trim();
    const sealedClan = String(fighter.character?.clan ?? '').trim();
    if (session.worldAttacker?.village !== undefined
        && String(session.worldAttacker.village).trim() !== sealedVillage) return null;
    if (session.worldAttacker?.clan !== undefined
        && String(session.worldAttacker.clan).trim() !== sealedClan) return null;
    return { side, name, village: sealedVillage, clan: sealedClan };
}

/**
 * Ordinary PvP progression needs more than a sanctioned purpose-built duel.
 * Zero-base-reward spars and Kage duels may settle their own dedicated result,
 * but cannot be reused as bounty, mission, Legacy, or generic reward receipts.
 */
/**
 * Whether a finished world fight may SCORE a sector war. The same as
 * pvpSessionMayGrantProgress, except EVERY Cinderhold duel scores (Push 4):
 * one past the day's paid duels, and one an admin was playing (owner ruling
 * 2026-11-09: an admin-controlled NPC gives war points). A war is won by
 * fighting, and capping the fights would cap the war. What a duel PAYS is
 * unchanged: every reward, purse and Legacy path still reads
 * pvpSessionMayReward and the paid stamp.
 */
export function pvpSessionMayScoreWar(
    session: Parameters<typeof pvpSessionMayGrantProgress>[0] & Partial<Pick<PvpSession, 'p1' | 'p2' | 'npcDuel' | 'villageWarObjective' | 'firstPactRoad'>>,
): boolean {
    if (session.firstPactRoad) return false;
    if (pvpSessionMayGrantProgress(session)) return true;
    if (session.npcDuel?.version !== 1) return false;
    if (session.joined?.p1 !== true || session.joined?.p2 !== true) return false;
    // A village-war objective battle with a Cinderhold defender (Push 4b): the
    // campaign dispatcher's server challenge record sealed it, so it scores the
    // campaign exactly as the same battle between two players would.
    if (session.rewardAuthority === 'challenge' && session.villageWarObjective) return session.progressionAuthorityVersion === 1;
    return session.rewardAuthority === 'world'
        && (session.progressionAuthorityVersion === 1 || session.baseRewards === true);
}

/**
 * Whether a finished clan-war duel may SETTLE its campaign match. The same as
 * pvpSessionMayReward between two players. A duel with a Cinderhold clan's
 * shinobi (sealed by api/_npc-duel.ts, never paid) settles too once both seats
 * joined: it scores the war exactly as the same duel between two players would,
 * while every purse and progression path still reads pvpSessionMayReward.
 */
export function pvpSessionMayScoreClanWar(
    session: Pick<PvpSession, 'rewardAuthority' | 'joined'> & Partial<Pick<PvpSession, 'p1' | 'p2' | 'npcDuel'>>,
): boolean {
    if (session.rewardAuthority !== 'clan-war') return false;
    if (pvpSessionMayReward(session)) return true;
    return session.npcDuel?.version === 1 && session.joined?.p1 === true && session.joined?.p2 === true;
}

export function pvpSessionMayGrantProgress(
    session: Pick<
        PvpSession,
        'rewardAuthority' | 'joined' | 'baseRewards' | 'ranked' | 'rankedKind'
        | 'progressionAuthorityVersion'
        | 'playerRankedAuthorityVersion' | 'rankedMatchId' | 'rankedSeasonId' | 'rankedSeasonEpoch'
    >,
): boolean {
    return pvpSessionMayReward(session)
        && (session.progressionAuthorityVersion === 1
            || session.baseRewards === true
            || session.ranked === true
            || isPlayerRankedV2Session(session));
}
// A single floating-number event, already mapped to a concrete fighter slot.
export type HitFxTarget = { target: 'p1' | 'p2'; amount: number; kind: 'damage' | 'heal' };
export type CombatVfxKey =
    | 'fire'
    | 'fire60'
    | 'water'
    | 'water60'
    | 'wind'
    | 'wind60'
    | 'lightning'
    | 'lightning60'
    | 'earth'
    | 'earth60'
    | 'blood'
    | 'shadow'
    | 'poison'
    | 'magma'
    | 'metal'
    | 'slash'
    | 'impact'
    | 'pierce'
    | 'heal'
    | 'shield'
    | 'reflect'
    | 'absorb'
    | 'spark'
    | 'seal'
    | 'wound'
    | 'burn'
    | 'poisonCloud'
    | 'drain'
    | 'cleanse'
    | 'buff'
    | 'debuff'
    | 'throwable'
    | 'weapon'
    | 'namedWeapon'
    | 'heavy'
    | 'ko';
export type CombatVfxTarget = {
    target: 'p1' | 'p2';
    key: CombatVfxKey;
    anchor: 'caster' | 'target' | 'tile' | 'area';
    intensity: 'minor' | 'normal' | 'heavy' | 'finisher';
    durationMs: number;
    persistent?: boolean;
    maxParticles?: number;
    tiles?: number[];
};
export const PVP_MOVE_TOKEN_HISTORY = 20;

// Shorter TTL than the 60-min ceiling — most PvP matches finish in 5-15
// minutes, so a 15-min TTL covers the live fight plus a buffer for the
// claim flow. Each move/state action via `move.ts` refreshes the TTL via
// `writeSession`, so an actively-played match never expires; only
// abandoned sessions (a tab closed mid-fight) decay. Keeps KV usage
// proportional to actual live matches instead of accumulating an hour
// of stale rows per started fight.
const SESSION_TTL = 15 * 60;
// Cap the combat log at the last N lines. Without this the log grows
// unbounded over a long fight, and both clients re-download all of it every
// state poll. A busy round runs 15-20 lines, so 300 keeps about 15 rounds in
// the battle log while the wire payload stays bounded.
export const PVP_LOG_MAX_LINES = 300;
export function trimPvpLog(log: string[]): string[] {
    if (log.length <= PVP_LOG_MAX_LINES) return log;
    const dropped = log.length - PVP_LOG_MAX_LINES + 1;
    return [`… (${dropped} earlier lines trimmed)`, ...log.slice(-PVP_LOG_MAX_LINES + 1)];
}

// Legacy defaults retained for callers constructing fighters directly. New
// sessions seal a random mirrored formation instead.
export const P1_START = 62;
export const P2_START = 57;

// Death's Gate is the one sector whose base PvP purse is multiplied (1.25x, or
// 1.5x inside the Obsidian Stronghold; api/pvp/_valid-fight.ts checks
// `rewardSector === 99`). The sector is unverifiable from a session-create
// request, so a non-admin client cannot self-assign the bonus — see the
// base-reward stamp in the handler.
const DEATHS_GATE_SECTOR = 99;

// ─── Server-side sanitization of client-supplied combat data ─────────────────
// Even with auth, the player can hand-edit their localStorage / save blob, so
// the server clamps everything that matters for damage calculation to safe
// defensive bounds before the session is sealed.

function clampNumber(n: unknown, min: number, max: number, fallback: number): number {
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, v));
}

// Acceptable jutsu-tag names (canonical + aliases) come from the shared tag
// contract (api/pvp/_tags.ts), which the combat resolver in api/pvp/move.ts
// also imports — so the whitelist and the handler can't drift. Tags surviving
// the whitelist are canonicalized here, so the session is sealed with canonical
// names and combat never has to re-normalize aliases.

// A jutsu can only deal damage (and thus resolve post-damage tags like Wound /
// Siphon) when it pierces, or when it has positive effect power and isn't a
// zero-damage utility cast. Mirrors isZeroDamageFortyApJutsu in move.ts.
function jutsuCanDealDamage(out: Record<string, unknown>, canonicalTagNames: string[]): boolean {
    if (canonicalTagNames.includes('Pierce')) return true;
    const ep = Number(out.effectPower) || 0;
    if (ep <= 0) return false;
    if (out.isUtility === true) return false;
    if (out.isUtility === false) return true;
    const id = String(out.id ?? '');
    if (out.ap === 40 && id !== 'basic-attack' && !id.startsWith('item-')) return false;
    return true;
}

type SanitizeJutsuListOptions = {
    /**
     * IDs whose definitions came directly from the server-owned admin catalog.
     * Those definitions may intentionally repeat a stackable tag in one cast
     * (Overload is two independent IDG stacks). Untrusted/client-only payloads
     * keep the one-tag-per-name defense below.
     */
    trustedDuplicateTagJutsuIds?: ReadonlySet<string>;
};

export function sanitizeJutsuList(rawList: unknown, options: SanitizeJutsuListOptions = {}): unknown[] {
    if (!Array.isArray(rawList)) return [];
    // v4.3 Pierce rules: enforce ap=60 on any Pierce jutsu, and only ONE Pierce per loadout.
    let piercesSeen = 0;
    return rawList
        .filter((j): j is Record<string, unknown> => !!j && typeof j === 'object')
        .map((j) => {
            const out: Record<string, unknown> = { ...j };
            // `weaponSwing` is an internal resolver stamp set only on a
            // server-synthesized equipped-weapon action. Never let persisted or
            // client-authored jutsu opt into max-mastery weapon tag scaling.
            delete out.weaponSwing;
            delete out.namedWeaponSwing;
            delete out.catalogWeaponFlat;
            // Hard caps so a tampered jutsu can't supply an instant-kill effect.
            // Max LEGIT effectPower is 50 (player bloodline jutsu, save-clamped in
            // api/save/[name].ts; built-in catalog + starters are ≤36). Ceiling 60
            // keeps headroom above the legit max while killing the old 600 value,
            // which fed resolveBaseDamage ~12× the legit ceiling (an instant kill).
            out.effectPower = clampNumber(out.effectPower, 0, 60, 0);
            if (out.ap != null) out.ap = clampNumber(out.ap, 0, 200, 40);
            if (out.cooldown != null) out.cooldown = clampNumber(out.cooldown, 0, 50, 0);
            if (out.chakraCost != null) out.chakraCost = clampNumber(out.chakraCost, 0, 1000, 0);
            if (out.staminaCost != null) out.staminaCost = clampNumber(out.staminaCost, 0, 1000, 0);
            if (out.range != null) out.range = clampNumber(out.range, 0, 30, 1);
            // Filter, canonicalize, and cap the tag list — at most 10 known tags
            // per jutsu. Names are canonicalized HERE so the session is sealed
            // with canonical tags and the combat resolver never re-normalizes.
            const rawTags = Array.isArray(out.tags) ? out.tags : [];
            let cleanTags = (rawTags as unknown[])
                .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
                .filter((t) => typeof t.name === 'string' && KNOWN_TAG_NAMES.has(String(t.name)))
                .map((t) => ({ ...t, name: canonicalTagName(String(t.name)) }))
                .slice(0, 10);
            // Dedupe by canonical name within a single cast unless this exact
            // definition came from the trusted admin catalog and the effect is a
            // real stackable status. This preserves intentionally multi-pulse
            // authored jutsu such as Overload while a client-only payload still
            // cannot manufacture ten copies of the same amp tag.
            {
                const jutsuId = typeof out.id === 'string' ? out.id : '';
                const allowTrustedStacks = options.trustedDuplicateTagJutsuIds?.has(jutsuId) === true;
                const seenTagNames = new Set<string>();
                cleanTags = cleanTags.filter((t) => {
                    const n = String(t.name);
                    if (seenTagNames.has(n)) return allowTrustedStacks && STACKABLE_STATUS.has(n);
                    seenTagNames.add(n);
                    return true;
                });
            }
            // v4.3 Pierce: at most one Pierce per loadout; subsequent Pierces are stripped.
            // Pierce jutsu AP is forced to 60.
            const hasPierce = cleanTags.some(t => t.name === 'Pierce');
            if (hasPierce) {
                if (piercesSeen >= 1) {
                    cleanTags = cleanTags.filter(t => t.name !== 'Pierce');
                } else {
                    piercesSeen += 1;
                    out.ap = 60;
                }
            }
            // Semantic cleanup: post-damage-only tags (Wound, Siphon) can never
            // resolve on a cast that deals no damage, so strip them instead of
            // leaving a silent no-op on the loadout. A jutsu that can deal damage
            // (pierce, or positive-EP non-utility) keeps them.
            if (!jutsuCanDealDamage(out, cleanTags.map(t => String(t.name)))) {
                cleanTags = cleanTags.filter(t => !REQUIRES_DAMAGE_TAGS.has(String(t.name)));
            }
            out.tags = cleanTags;
            // Normalize away the legacy EP-100 "fixed effect" sentinel: a jutsu
            // carrying a binary control / displacement tag deals STANDARD 60-AP
            // damage, not effectPower-100 (~3200). Clamp before the value can ever
            // reach the combat formula (also fixes the AOE Move-strip path, since
            // the EP is already honest before Move is stripped). 40-AP fixed-effect
            // jutsu stay zero-damage via the utility rule regardless.
            if (jutsuHasFixedEffectPower(cleanTags) && Number(out.effectPower) > FIXED_EFFECT_STANDARD_EP) {
                out.effectPower = FIXED_EFFECT_STANDARD_EP;
            }
            // Bloodline weather affinity — keep only a valid weather token (a base
            // element, or "None" for no interaction). An invalid value is dropped
            // so weatherMultiplier falls back to the jutsu's own `element`; "None"
            // is kept so it never matches a weather element (no buff/debuff).
            if (out.weatherElement != null && !VALID_WEATHER_ELEMENTS.has(String(out.weatherElement))) {
                delete out.weatherElement;
            }
            const visualEffect = sanitizeJutsuVisualEffect(out.visualEffect, out.ap, out.target);
            if (visualEffect) out.visualEffect = visualEffect;
            else delete out.visualEffect;
            return out;
        });
}

// Acceptable bloodline weather elements: the five base elements plus the
// explicit "None" (flavor-only, no weather interaction). Mirrors the client's
// weather-element choices in the Bloodline Maker.
const VALID_WEATHER_ELEMENTS: ReadonlySet<string> = new Set([
    'Earth', 'Wind', 'Water', 'Lightning', 'Fire', 'None',
]);

// Acceptable weapon elements — must match VALID_ELEMENTS below so the weather
// multiplier in api/pvp/move.ts treats this field consistently. Unknown
// elements are dropped (no weather interaction) rather than blocking the item.
const VALID_WEAPON_ELEMENTS: ReadonlySet<string> = new Set([
    '', 'Earth', 'Wind', 'Water', 'Lightning', 'Fire', 'Yin', 'Yang',
]);

// 'both' is the only effect-target token the move handler treats specially
// (Smoke Bomb path). 'enemy' is accepted as a legacy alias of 'opponent' —
// the client GameItem type still allows "enemy" so the sanitizer must too,
// otherwise valid items would have their target field silently dropped.
// Anything outside this set is dropped so a tampered save can't activate an
// as-yet-unwritten code path by guessing future tokens.
const VALID_WEAPON_EFFECT_TARGETS: ReadonlySet<string> = new Set([
    'self', 'opponent', 'enemy', 'both',
]);

// Mirrors sanitizeJutsuList for equipped weapons / armor / consumables /
// throwables. A pvpItem is read by api/pvp/move.ts as an authoritative source
// of damage, range, AP cost, tags, and elemental affinity, so a tampered save
// could otherwise inject a 999999-EP free-cost ranged weapon or apply unknown
// tags. Clamps numerics, whitelists tag names + element, drops anything
// suspicious.
export function sanitizePvpItems(raw: unknown): unknown[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((i): i is Record<string, unknown> => !!i && typeof i === 'object')
        .map((item) => {
            const out: Record<string, unknown> = { ...item };
            // Numeric clamps — match the jutsu sanitizer's bounds so weapons
            // can't out-scale jutsus.
            if (out.weaponEp != null)          out.weaponEp = clampNumber(out.weaponEp, 0, 60, 0);
            if (out.weaponRange != null)       out.weaponRange = clampNumber(out.weaponRange, 0, 30, 1);
            // Cooldown (rounds) — enforced server-side in move.ts for thrown
            // weapons + combat items. Clamp so a tampered save can't seal a
            // negative/absurd value; 0 = no cooldown (the melee/legacy default).
            if (out.weaponCooldown != null)    out.weaponCooldown = clampNumber(out.weaponCooldown, 0, 30, 0);
            if (out.apCost != null)            out.apCost = clampNumber(out.apCost, 0, 200, 40);
            // Flat potion restore (chakra/stamina) — clamp to the same 5000 cap
            // the vitals merge uses so a tampered pvpItem can't over-restore.
            if (out.restoreChakra != null)     out.restoreChakra  = clampNumber(out.restoreChakra,  0, 5000, 0);
            if (out.restoreStamina != null)    out.restoreStamina = clampNumber(out.restoreStamina, 0, 5000, 0);
            if (out.weaponEffectValue != null) out.weaponEffectValue = clampNumber(out.weaponEffectValue, 0, weaponEffectValueCap(out.id, out.weaponEffect), 0);
            // Barrier is JUTSU-ONLY (owner ruling 2026-08-16): it drops a wall tile
            // on the board, a cast-time control mechanic rather than an item
            // payload. Both weapon and non-weapon item actions synthesize these
            // fields into applyJutsu, so strip it from every PvP item at the seal.
            if (String(out.weaponEffect) === 'Barrier') delete out.weaponEffect;
            if (Array.isArray(out.weaponTags)) {
                out.weaponTags = (out.weaponTags as unknown[]).filter(
                    (t) => !(t && typeof t === 'object' && String((t as Record<string, unknown>).name) === 'Barrier'),
                );
            }
            // Tag list — same whitelist + cap (10) as sanitizeJutsuList.
            if (out.weaponTags != null) {
                const rawTags = Array.isArray(out.weaponTags) ? out.weaponTags : [];
                out.weaponTags = (rawTags as unknown[])
                    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
                    .filter((t) => typeof t.name === 'string' && KNOWN_TAG_NAMES.has(String(t.name)))
                    .map((t) => {
                        // Canonicalize so the weapon-built jutsu carries canonical
                        // tags into applyJutsu, same as sanitizeJutsuList.
                        const tag: Record<string, unknown> = { name: canonicalTagName(String(t.name)) };
                        if (t.percent != null) tag.percent = clampNumber(t.percent, 0, 100, 0);
                        if (t.amount  != null) tag.amount  = clampNumber(t.amount, 0, 10000, 0);
                        return tag;
                    })
                    .slice(0, 10)
                    // Same per-cast name dedup as sanitizeJutsuList: a weapon can't
                    // carry the same amp tag twice and double-stack it in one hit.
                    .filter((() => {
                        const seen = new Set<string>();
                        return (tag: Record<string, unknown>) => {
                            const n = String(tag.name);
                            if (seen.has(n)) return false;
                            seen.add(n);
                            return true;
                        };
                    })());
            }
            // weaponEffect / weaponElement / weaponEffectTarget — drop if not
            // in their respective whitelists rather than blocking the whole
            // item, so a single bad field doesn't disarm the player. The effect
            // is canonicalized (it becomes a jutsu tag in move.ts).
            if (out.weaponEffect != null) {
                if (KNOWN_TAG_NAMES.has(String(out.weaponEffect))) {
                    out.weaponEffect = canonicalTagName(String(out.weaponEffect));
                } else {
                    delete out.weaponEffect;
                }
            }
            if (out.weaponElement != null && !VALID_WEAPON_ELEMENTS.has(String(out.weaponElement))) {
                delete out.weaponElement;
            }
            if (out.weaponEffectTarget != null && !VALID_WEAPON_EFFECT_TARGETS.has(String(out.weaponEffectTarget))) {
                delete out.weaponEffectTarget;
            }
            // String identity fields — equippedPvpItem matches on item.id and
            // item.name, so non-string values would break the lookup.
            if (out.id   != null && typeof out.id   !== 'string') delete out.id;
            if (out.name != null && typeof out.name !== 'string') delete out.name;
            if (out.slot != null && typeof out.slot !== 'string') delete out.slot;
            return out;
        });
}

// Validate the jutsu-mastery list shape before it's sealed. move.ts reads
// `character.jutsuMastery` for EP / Drain scaling; a non-array value (tampered
// KV row or NPC payload) would crash the move handler's `.find(...)` → 500 on
// every move. Levels are clamped to [0,50] here (and again at use in move.ts);
// entries without a string jutsuId are dropped. Only {jutsuId, level} survive —
// the session is a combat snapshot and never writes mastery back to the save.
function sanitizeMastery(raw: unknown): Array<{ jutsuId: string; level: number }> {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
        .filter((m) => typeof m.jutsuId === 'string')
        .map((m) => ({ jutsuId: String(m.jutsuId), level: clampNumber(m.level, 0, 50, 0) }))
        .slice(0, 1000);
}

// Fields STRIPPED from the character before it's sealed into the PvP
// session record. The session is then exposed via /api/pvp/session GET
// + /api/pvp/stream (both unauthenticated for spectator/EventSource
// compatibility), so anything not strictly needed for combat resolution
// is a leak surface. Combat needs: stats, jutsu, pvpItems, equipment,
// bloodlines/armor multipliers, specialty, name/level/village/avatar.
// It does NOT need: ryo / bankRyo / honorSeals / fateShards / boneCharms
// / mythicSeals / auraStones / auraDust, inventory, daily ledgers,
// mission journals, achievement state, creator content.
const SESSION_STRIP_CHAR_FIELDS = new Set<string>([
    // Public battles only need the equipped appearance, projected below.
    'playerModel', 'starterWorldModel', 'playerModelOwnerId', 'playerModelSlots',
    // Currencies
    'ryo', 'bankRyo', 'honorSeals', 'fateShards', 'boneCharms',
    'auraStones', 'mythicSeals', 'auraDust',
    // Non-combat inventory (pvpItems and equipment ARE used by combat)
    'inventory', 'itemStacks', 'tileCards', 'savedTileDeck',
    // Daily / weekly ledgers
    'dailyAiKills', 'dailyPetWins', 'dailyTilesExplored', 'dailyMissionsCompleted',
    'dailyFateSpins', 'lastDailyReset',
    'dailyHonorSealsEarned', 'dailyHonorSealsByTarget', 'vanguardDailyResetDate',
    'lastExpeditionClaimDate', 'expeditionsClaimedToday',
    'dailyDonatedSeals', 'dailyDonationDate',
    'claimedVillageAgendaDate', 'claimedMapControlDate',
    // Mission / quest journals
    'missions', 'missionLog', 'completedMissions', 'activeMissions',
    'questLog', 'bankLog',
    'totalMissionsCompleted', 'totalStatsTrained',
    // Lifetime counters (not needed mid-fight; UI reads them from save endpoint)
    'totalPvpKills', 'monthlyPvpKills', 'pvpKillMonth',
    'totalAiKills', 'totalVillageRaids',
    'totalPetWins', 'totalEndlessTowerWins', 'totalTilesExplored',
    'totalTournamentsCompleted', 'warsWon', 'warMvpCount', 'lifetimeWarDamage',
    'unlockedAchievements', 'achievementUnlockedAt',
    // Run state for solo modes
    'hollowGateRun', 'hollowGateWardenKills', 'hollowGateIntroSeen',
    'endlessTowerRun', 'endlessTowerBestWave',
    'battleTowerBestFloor', 'battleTowerRating', 'battleTowerClearedFloors',
    'battleTowerClaimedRewards', 'battleTowerAssistRewardsClaimed', 'battleTowerMilestones',
    'weeklyBossKills', 'claimedWarCrateIds',
    'villageWarMissionDate', 'villageWarRaidProgress', 'villageWarMissionsCompleted', 'villageWarMissionsLifetime',
    'clanBattleContrib', 'clanEventContrib', 'clanMissionContrib', 'clanContribMonth',
    'petEscortBonusReady', 'hunterRank',
    'lastBankInterestAt',
    'creatorAis', 'creatorEvents', 'creatorMissions', 'creatorRaids', 'creatorCards',
    'defeatedAiIds', 'elderFocus', 'examsPassed',
    'elderWinDays', 'elderRankedWinReceipts',
    'triggeredEvents',
    // Story-only persistence
    'storyTraits', 'storyTitle', 'storyProgress',
    // Pets are huge and not needed for a 1v1 PvP fight
    'pets', 'editablePets',
    // World and side-mode state. On a developed save, together with the
    // ledgers below, this was ~250 KB per fighter,
    // sealed into a record every turn re-reads and spectators can fetch.
    'sunscarCaravan', 'sunscarRally', 'resourceGathering', 'keeperPath',
    'storyChoices', 'wandererCooldowns', 'wandererMoves', 'aiKills',
    'battleTowerRecords', 'worldAiChainWins', 'cardClashDeck',
    'claimedAchievementRewards', 'echoesWitnessChoices', 'echoesStorySeen',
]);
// Idempotency ledgers, settlement receipts and histories, matched by name so a
// new one stays out without another edit here. Every reader of these takes them
// from the player's SAVE record, never from a sealed
// fighter, and a sealed fighter is never written back as a save.
const SESSION_STRIP_LEDGER_FIELD = /^(?:redeemed|settled)[A-Z]|(?:Receipts|Settlements|SettlementStamp|Ledger|History)$/;
// Exported so other PvP entry points that return an opponent character to the
// attacker (e.g. village-guard/challenge) can apply the SAME combat-safe
// projection instead of leaking the opponent's full private save (currencies,
// inventory, journals). Keeps stats/jutsu/equipment/bloodlines needed for the
// fight; strips everything economic / scouting-irrelevant.
export function stripNonCombatFields(character: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(character)) {
        if (SESSION_STRIP_CHAR_FIELDS.has(k) || SESSION_STRIP_LEDGER_FIELD.test(k)) continue;
        // Gathering tools ride in the loadout for fishing and mining only.
        out[k] = k === 'equipment' ? combatEquipment(v) : v;
    }
    if (isPlayerModel(character.playerModel)) {
        const { assetId, version } = character.playerModel;
        out.playerModel = { assetId, version };
        // A possessed Cinderhold account can save its portrait as a shared
        // image pointer. The authored model pin binds it to the bundled portrait.
        if (!out.avatarImage || (typeof out.avatarImage === 'string' && out.avatarImage.startsWith('/api/img?'))) {
            const portrait = cinderholdPortraitForModel({ assetId, version });
            if (portrait) out.avatarImage = portrait;
        }
    }
    const starter = readStarterWorldModel(character.starterWorldModel);
    if (starter) out.starterWorldModel = starter;
    return out;
}

// ─── Server-authoritative loadout resolution ────────────────────────────────
// Resolve a player's equipped loadout into real jutsu objects from the SERVER's
// own catalog (built-in starters + the four built-in bloodlines) plus the jutsu
// objects the save itself carries (the player's own bloodlines + creator jutsu).
//
// This is the fix for the "defender's jutsu don't load" bug. Previously the
// server had no way to turn an `equippedJutsuIds` list into jutsu objects, so it
// trusted whatever loadout the SESSION CREATOR's client sent — which, when you
// attack someone, is only their PUBLIC projection (jutsu stripped) → an empty
// loadout, leaving the defender unable to cast anything. Now the loadout is
// rebuilt from the defender's OWN save and never depends on who created the
// session.
//
// Built-in jutsu ALWAYS use the catalog values, so a tampered save can't inflate
// a starter's effectPower/tags past the real numbers. Player-owned bloodline +
// creator jutsu come from the save. For persisted players, old character.jutsu
// rows may contribute IDs for migration only; every definition is re-resolved
// from a server catalog or the player's normalized bloodline save.
//
// ADMIN-AUTHORED jutsu are the case the save cannot cover at all: `creatorJutsus`
// is a SERVER_LEDGER_TOPLEVEL_FIELD (api/save/[name].ts), so a regular player's
// record NEVER carries them — they live only on save:admin1/admin2. Without the
// authored catalog the authoritative branch always missed them and the loadout
// fell back to the CLIENT body (e.g. "Overload" / starter-universal-blitz); on the
// seal paths, which pass no client body, it was dropped outright. This is the jutsu
// twin of `adminItems` in resolveEquippedPvpItems below.
//
// DELIBERATE: authored jutsu still lose to JUTSU_CATALOG on a BUILT-IN id — the
// same precedence buildItemLookup gives ITEM_CATALOG. Do NOT flip it. hydrateImages
// (App.tsx) seeds full copies of starter jutsu into creatorJutsus just to carry
// their images and an admin autosave persists them to save:admin1, so that array
// holds snapshots of built-ins frozen at whatever the client bundle held when they
// were seeded; letting them win would silently revert later balance changes.
// Rebalance a built-in in shinobij.client/src/data/jutsu.ts and REGENERATE
// api/pvp/_jutsu-catalog.ts.
function jutsuObjectsById(target: Map<string, Record<string, unknown>>, arr: unknown): void {
    if (!Array.isArray(arr)) return;
    for (const j of arr) {
        if (j && typeof j === 'object' && typeof (j as Record<string, unknown>).id === 'string') {
            target.set(String((j as Record<string, unknown>).id), j as Record<string, unknown>);
        }
    }
}
export function resolveEquippedLoadout(
    saveCharacter: Record<string, unknown>,
    save: Record<string, unknown> | null,
    clientCharacter: Record<string, unknown>,
    admin: AdminCombatContent | null = null,
): unknown[] | null {
    const explicitIds = Array.isArray(saveCharacter.equippedJutsuIds)
        ? saveCharacter.equippedJutsuIds
        : [];
    // Legacy saves predate equippedJutsuIds and may still carry a character.jutsu
    // snapshot. Treat that snapshot as an ID preference only. Its combat values
    // are never trusted, and unknown IDs are dropped below.
    const legacySavedIds = save && explicitIds.length === 0 && Array.isArray(saveCharacter.jutsu)
        ? (saveCharacter.jutsu as unknown[]).map((entry) =>
            entry && typeof entry === 'object' ? (entry as Record<string, unknown>).id : undefined)
        : [];
    const rawIds = explicitIds.length > 0 ? explicitIds : legacySavedIds;
    if (rawIds.length === 0) return save ? [] : null;
    const requestedIds = [...new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.length > 0))];
    // A persisted slot preference is not a learning receipt. Both modern
    // equippedJutsuIds and the legacy character.jutsu migration path must be
    // backed by a server-owned mastery row. Level 0 is intentionally valid:
    // newly learned built-in/admin/custom techniques can be equipped before
    // their first mastery level, while a forged catalog id has no such row.
    const learnedJutsuIds = new Set(
        (Array.isArray(saveCharacter.jutsuMastery) ? saveCharacter.jutsuMastery : [])
            .filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
            .map((row) => String(row.jutsuId ?? '').trim().toLowerCase())
            .filter(Boolean),
    );
    // Bloodline Maker saves now receive mastery rows at ingress, but older
    // legitimately forged bloodlines may predate that migration. The equipped
    // saved bloodline itself is server-entitled content, so its normalized IDs
    // remain valid learning evidence. Stored-but-unequipped bloodlines do not.
    if (save && Array.isArray(save.savedBloodlines) && typeof saveCharacter.equippedBloodlineId === 'string') {
        const equippedBloodlineId = saveCharacter.equippedBloodlineId;
        const ownedBloodline = (save.savedBloodlines as unknown[]).find((entry) =>
            !!entry
            && typeof entry === 'object'
            && (entry as Record<string, unknown>).id === equippedBloodlineId,
        ) as Record<string, unknown> | undefined;
        if (ownedBloodline) {
            const rank = typeof ownedBloodline.rank === 'string' ? ownedBloodline.rank : null;
            for (const jutsu of normalizePlayerBloodlineJutsus(ownedBloodline.jutsus, rank)) {
                learnedJutsuIds.add(String(jutsu.id).trim().toLowerCase());
            }
        }
    }
    const unlearned = save
        ? requestedIds.filter((id) => !learnedJutsuIds.has(id.trim().toLowerCase()))
        : [];
    const uniqueIds = save
        ? requestedIds.filter((id) => learnedJutsuIds.has(id.trim().toLowerCase()))
        : requestedIds;
    if (unlearned.length > 0) {
        console.warn(
            '[pvp-loadout] unlearned equipped jutsu id(s) dropped',
            safeLogValue(saveCharacter.name),
            safeLogValue(unlearned.join(',')),
        );
    }
    // A stored save can still have 15 slot preferences immediately after a
    // supporter lapse. Resolve only the active 14/15 entitlement here without
    // mutating that input. Client hydration and the next save normalize to 14;
    // learned ownership survives, but after normalization renewal requires
    // re-equipping slot 15.
    // Real-player PvP keeps the active 14/15 account entitlement after
    // hydration; the separate Legacy signature slot is sealed later. PvE
    // callers retain the same entitlement behavior, while save-less NPC
    // callers keep their server-authored list unchanged.
    const equippedIds = save ? uniqueIds.slice(0, maxLoadout(saveCharacter)) : uniqueIds;
    if (equippedIds.length === 0) return save ? [] : null;
    // Non-catalog sources, lowest priority first so later sources overwrite:
    //   save-less NPC body (weakest) → admin-authored jutsu → save's bloodlines
    //   + creator jutsu (authoritative).
    const extra = new Map<string, Record<string, unknown>>();
    // Persisted players resolve from server catalogs and their normalized save.
    // A request-body definition is only a fallback for save-less NPC fixtures.
    if (!save) jutsuObjectsById(extra, clientCharacter.jutsu);
    if (admin?.jutsu) {
        for (const [id, jutsu] of admin.jutsu) {
            if (jutsu && typeof jutsu === 'object') extra.set(id, jutsu);
        }
    }
    if (save) {
        const bloodlines = save.savedBloodlines;
        if (Array.isArray(bloodlines)) {
            // Only the active bloodline contributes definitions. Stored kits and
            // the original starter are inactive while another line is equipped.
            const activeBloodlineId = carriedBloodlines(saveCharacter, save)[0]?.id;
            // Stamp each bloodline's rank onto its jutsu so combat reads the correct
            // per-rank Wound/amp caps (move.ts woundCapForJutsu / ampTagCapForRank).
            // The rank lives on the bloodline OBJECT, not the per-jutsu objects, and
            // is taken from the AUTHORITATIVE save (the client body is never trusted).
            // Without this, A/S bloodline jutsu fall through to the BASIC caps
            // (Wound 25 / amp 30) instead of their rank's (A 30/35, S 35/40).
            // The old BLOODLINE_RANK_CAPS rollout flag is RETIRED — the stamp is
            // always on (api/pvp/_rank-caps.test.ts pins this with the env var
            // cleared). The always-on save entitlement plus the paid, one-use
            // /bloodlines/forge path prevents forged ranks from claiming higher
            // caps than the player legitimately earned.
            const stampRank = true;
            const processedBloodlineIds = new Set<string>();
            for (const b of bloodlines) {
                if (!b || typeof b !== 'object') continue;
                const bl = b as Record<string, unknown>;
                const blId = typeof bl.id === 'string' ? bl.id : '';
                if (!blId) continue;
                if (blId !== activeBloodlineId) continue;
                // Old/corrupt saves can predate ingress deduplication. Never let
                // duplicate rows sharing one id each receive a separate schema
                // budget and then merge into the same carried combat kit.
                if (processedBloodlineIds.has(blId)) continue;
                processedBloodlineIds.add(blId);
                const blRank = typeof bl.rank === 'string' ? bl.rank : null;
                // The player schema also enforces the bloodline-wide point
                // budget, so legacy/forged saves are repaired before sealing.
                const jutsus = normalizePlayerBloodlineJutsus(bl.jutsus, blRank);
                if (stampRank && Array.isArray(jutsus) && blRank) {
                    jutsuObjectsById(extra, (jutsus as unknown[]).map((j) =>
                        j && typeof j === 'object'
                            ? { ...(j as Record<string, unknown>), bloodlineRank: blRank }
                            : j,
                    ));
                } else {
                    jutsuObjectsById(extra, jutsus);
                }
            }
        }
        jutsuObjectsById(extra, save.creatorJutsus);
    }
    const resolved: unknown[] = [];
    const denied: string[] = [];
    const unresolved: string[] = [];
    for (const id of equippedIds) {
        const fromCatalog = JUTSU_CATALOG[id];
        const jutsu = fromCatalog ? { ...fromCatalog } : extra.get(id);
        // Unknown id (not built-in, not in the save's content) → dropped, but no
        // longer silently (P0-3): this is the signature of a lost/renamed jutsu
        // definition and it used to leave no trace at all.
        if (!jutsu) { unresolved.push(id); continue; }
        // Bloodline access gate (api/pvp/_bloodline-gate.ts): a bloodline-only
        // jutsu is sealed into the fight ONLY when the save actually carries the
        // granting bloodline — the client-side canEquipElementJutsu check alone
        // let a tampered save field any built-in/authored bloodline kit. Skipped
        // for save-less callers (NPC loadouts are server-authored).
        if (save && !characterMayUseJutsu(saveCharacter, save, jutsu as { id?: unknown; element?: unknown })) {
            denied.push(id);
            continue;
        }
        resolved.push(jutsu);
    }
    if (denied.length > 0) {
        console.warn(
            '[pvp-loadout] bloodline-gated jutsu dropped',
            safeLogValue(saveCharacter.name),
            safeLogValue(denied.join(',')),
        );
    }
    if (unresolved.length > 0) {
        console.warn(
            '[pvp-loadout] unresolved equipped jutsu id(s)',
            safeLogValue(saveCharacter.name),
            safeLogValue(unresolved.join(',')),
        );
    }
    return resolved;
}

// Resolve a fighter's equipped items (weapons / throwables / consumables / armor)
// server-side from the authoritative save — mirroring resolveEquippedLoadout for
// jutsu. The client builds pvpItems via getPvpItemLoadout (equipment ids ∩ the
// item catalog), but pvpItems is NOT persisted, so the old
// `saveCharacter.pvpItems ?? clientCharacter.pvpItems` trusted the SESSION
// CREATOR's client — a defender whose creatorItems failed to sync would fight
// WITHOUT their named weapon. Resolving from the save's own equipment +
// creatorItems (∪ the built-in ITEM_CATALOG via buildItemLookup) fixes that and
// makes weapon stats authoritative. Returns null for save-less callers (NPCs)
// so the existing client fallback still applies.
//
// `adminItems` (api/_admin-item-catalog.ts, loaded by the caller) closes the last
// hole in that resolution: an ADMIN-authored item's definition lives on the admin
// save slots, and a player's `creatorItems` is only a client-written mirror of
// them — a stale POST can erase the entry while its id stays in `equipment`, and
// under the strict ledger (the code default) a new player's array never receives it at all.
// Without the admin catalog those pieces resolve to nothing and the fighter
// enters the match without their gear. (A forged `named-weapon-*` still lives
// ONLY in the player's own array — nothing else can supply it.)
function resolveEquippedPvpItems(
    saveCharacter: Record<string, unknown>,
    save: Record<string, unknown> | null,
    adminItems?: ReadonlyMap<string, Record<string, unknown>> | null,
): unknown[] | null {
    if (!save) return null;
    // A save-backed fighter with nothing in a gear slot fights unarmed, the way
    // resolveEquippedLoadout answers [] for an empty jutsu loadout. Returning
    // null here fell through to the REQUEST BODY's pvpItems (pvpItems is never
    // persisted), so a crafted create could arm either fighter with items the
    // save never held. pvpItems is not persisted, and the honest client already
    // sent [] for a fighter with nothing equipped.
    const equipment = saveCharacter.equipment;
    if (!equipment || typeof equipment !== 'object') return [];
    // A named piece outside the gear slots is never armed (shared/named-gear-rules.ts),
    // the same rule the stat sums in _multipliers.ts apply to a stored legacy save.
    const ids = [...new Set(
        Object.entries(equipment as Record<string, unknown>)
            // A quest item is never armed from a save, even one that predates the
            // equip refusal: only its own quest's fight seals it in, by hand.
            // The Scroll slot holds a clan scroll, which is not an item: the
            // PvE party starts read it themselves; 1v1 PvP never does.
            .filter(([slot, v]) => slot !== 'scroll' && typeof v === 'string' && namedGearFitsEquipSlot(slot, v) && !isQuestOnlyItem(v))
            .map(([, v]) => v as string),
    )];
    if (ids.length === 0) return [];
    const getItem = buildItemLookup(save.creatorItems, adminItems);
    // Elemental Core attunement overlay: api/weapon/apply-elemental-core.ts
    // stores the attuned element in character.weaponElements (weaponId →
    // element; server-owned — the save sanitizer forces the stored copy), but
    // catalog copies carry no weaponElement, so without this stamp the paid
    // attunement never reached server combat (move.ts / towers gate the
    // bloodline boost + weather on serverItem.weaponElement). An item whose own
    // definition already carries an authored weaponElement keeps it; the value
    // is whitelisted downstream by sanitizePvpItems (VALID_WEAPON_ELEMENTS).
    const attuned = saveCharacter.weaponElements && typeof saveCharacter.weaponElements === 'object' && !Array.isArray(saveCharacter.weaponElements)
        ? saveCharacter.weaponElements as Record<string, unknown>
        : null;
    const resolved: unknown[] = [];
    const unresolved: string[] = [];
    for (const id of ids) {
        const item = getItem(id);
        if (!item) { unresolved.push(id); continue; }
        const copy = { ...(item as Record<string, unknown>) };
        const attunedElement = attuned?.[id];
        if (copy.weaponElement == null && typeof attunedElement === 'string' && attunedElement) {
            copy.weaponElement = attunedElement;
        }
        resolved.push(copy);
    }
    // Log every unresolved id. Normal PvP creation checks the sealed loadout
    // below and refuses to publish if an equipped named piece is missing;
    // legacy/admin item behavior still follows this resolver's general path.
    if (unresolved.length > 0) {
        console.warn(
            '[pvp-items] unresolved equipped item id(s)',
            safeLogValue(saveCharacter.name),
            safeLogValue(unresolved.join(',')),
        );
    }
    return resolved;
}

/** A real fighter must not enter a normal PvP match without equipped named gear. */
function missingEquippedForgedItems(
    save: Record<string, unknown> | null,
    fighter: Record<string, unknown>,
): string[] {
    const character = save?.character as Record<string, unknown> | undefined;
    const equipment = character?.equipment;
    if (!equipment || typeof equipment !== 'object' || Array.isArray(equipment)) return [];
    const sealed = new Set((Array.isArray(fighter.pvpItems) ? fighter.pvpItems : [])
        .map((item: unknown) => item && typeof item === 'object'
            ? String((item as Record<string, unknown>).id ?? '').toLowerCase() : ''));
    return [...new Set(Object.values(equipment as Record<string, unknown>)
        .filter((id): id is string => typeof id === 'string' && FORGED_ITEM_ID.test(id)))]
        .filter((id) => !sealed.has(id.toLowerCase()));
}

// Hydrate a fighter character from the authoritative save. The client payload
// is only used as a fallback for fields the save lacks (e.g. computed
// bloodlineMult on NPCs without a save).
//
// Exported so OTHER server-authoritative combat modes (e.g. Battle Towers' fighter
// sealing in api/towers/_seal.ts) can produce a fighter character IDENTICAL to PvP's
// — same resolved equipped loadout, mastery, armor passives, stat/vital clamps, and
// non-combat strip — instead of hand-rolling a divergent snapshot. Pure read function;
// exporting it changes zero PvP behaviour.
//
// `admin` is the admin-authored jutsu + item content (api/_admin-content.ts,
// composing the two catalogs). It is I/O, so the CALLER loads it (the
// session-create path already fans out a Promise.all) and this stays synchronous.
// Omitting it resolves exactly as before — built-ins ∪ the save's own content for
// jutsu, built-ins ∪ the player's own creatorItems for gear.
export function hydrateCharacterFromSave(rawSaveCharacter: Record<string, unknown>, clientCharacter: Record<string, unknown>, save: Record<string, unknown> | null = null, admin: AdminCombatContent | null = null): Record<string, unknown> {
    // Gathering tools never enter a fight. Every read below (the sealed
    // pvpItems, the multiplier and gear-stat folds, the PvE bonuses and the
    // sealed equipment map) works from the combat loadout.
    const combatGear = combatEquipment(rawSaveCharacter.equipment);
    const saveCharacter = combatGear === rawSaveCharacter.equipment
        ? rawSaveCharacter
        : { ...rawSaveCharacter, equipment: combatGear };
    // Start with the save (server is authority for HP, level, stats, etc.).
    const merged: Record<string, unknown> = { ...saveCharacter };
    // Only the server's Ranked Format path may add this combat-only authority.
    delete merged.rankedFormatCombat;
    // NPC challenge authority is stamped after server encounter construction.
    // A save field must never grant it to a human or a village-war player copy.
    delete merged.pveWeaponPolicy;
    // This is a session-only stamp, added after field-war authority is checked.
    merged.elderWarDefensePct = 0;
    // For derived fields the client computes, fall back to the client value
    // only when the save doesn't have a usable value. All within safe bounds.
    const pickClamped = (saveVal: unknown, clientVal: unknown, min: number, max: number, fb: number) => {
        if (saveVal != null && Number.isFinite(Number(saveVal))) return clampNumber(saveVal, min, max, fb);
        return clampNumber(clientVal, min, max, fb);
    };
    // Combat multipliers (offense/defense layer). When we have the authoritative
    // save, DERIVE them server-side from the equipped bloodline rank + equipped
    // armor/items (see api/pvp/_multipliers.ts) so a tampered client can't
    // under/over-report them for EITHER fighter — this was the one place damage
    // inputs were still client-trusted. Honest fighters get identical numbers;
    // the clamps below stay as a final ceiling. Without a save (legacy/edge
    // callers — the real PvP + Battle Towers paths always pass one; NPCs use
    // hydrateNpcCharacter) fall back to the clamped client value as before.
    const numOr = (saveVal: unknown, clientVal: unknown) =>
        saveVal != null && Number.isFinite(Number(saveVal)) ? Number(saveVal) : Number(clientVal);
    const mult = save
        ? deriveCombatMultipliers(saveCharacter, save, admin?.items ?? null)
        : {
            bloodlineMult:    numOr(saveCharacter.bloodlineMult,    clientCharacter.bloodlineMult),
            armorFactor:      numOr(saveCharacter.armorFactor,      clientCharacter.armorFactor),
            armorRawDR:       numOr(saveCharacter.armorRawDR,       clientCharacter.armorRawDR),
            itemDamagePct:    numOr(saveCharacter.itemDamagePct,    clientCharacter.itemDamagePct),
            itemAbsorbPct:    numOr(saveCharacter.itemAbsorbPct,    clientCharacter.itemAbsorbPct),
            itemReflectPct:   numOr(saveCharacter.itemReflectPct,   clientCharacter.itemReflectPct),
            itemLifeStealPct: numOr(saveCharacter.itemLifeStealPct, clientCharacter.itemLifeStealPct),
            itemShield:       numOr(saveCharacter.itemShield,       clientCharacter.itemShield),
        };
    merged.bloodlineMult = clampNumber(mult.bloodlineMult, 1.0, 3.0, 1.0);
    merged.armorFactor   = clampNumber(mult.armorFactor,   0.25, 1.0, 1.0);
    merged.armorRawDR    = clampNumber(mult.armorRawDR,    0, 1.5, 0);
    merged.itemDamagePct = clampNumber(mult.itemDamagePct, 0, 200, 0);
    // Named-armor passives. Percentage values cap at 100 (no point allowing
    // 100%+ absorb/reflect/lifesteal). Shield is flat HP — capped at 5000
    // to prevent a degenerate equipment stack from making a fighter unkillable.
    merged.itemAbsorbPct    = clampNumber(mult.itemAbsorbPct,    0, 100, 0);
    merged.itemReflectPct   = clampNumber(mult.itemReflectPct,   0, 100, 0);
    merged.itemLifeStealPct = clampNumber(mult.itemLifeStealPct, 0, 100, 0);
    merged.itemShield       = clampNumber(mult.itemShield,       0, 5000, 0);
    // Per-stat defense-in-depth clamp. Save endpoint already gates stat-gain
    // rates (api/save/[name].ts), but a tampered KV row or NPC payload could
    // still ship 999999 on a single stat. Each stat clamps to [0, MAX_STAT].
    //
    // The damage formula's getOffense/getDefense (api/pvp/move.ts) pairs each
    // school's offense vs the SAME school's defense, plus its two general
    // stats — so these all matter symmetrically:
    //   Taijutsu  → taiOff/taiDef + strength + speed
    //   Bukijutsu → bukiOff/bukiDef + intelligence + strength
    //   Genjutsu  → genOff/genDef + intelligence + willpower
    //   Ninjutsu  → ninOff/ninDef + willpower + speed
    merged.stats = clampStatsObject(saveCharacter.stats ?? clientCharacter.stats);
    // Gear specialty-stat fold (owner ruling 2026-07-31): equipped items'
    // combat-stat bonuses (a named weapon's rolled offense, armor's stat
    // grants) apply in SERVER combat exactly like the client's
    // characterCombatStats build in Arena.tsx — added on top of the clamped
    // base stats, BEFORE each engine's at-use per-rank cap, same order as the
    // client. Save-backed fighters only (NPC stats are server-authored whole).
    if (save) {
        const gearStats = deriveEquipmentStatBonuses(saveCharacter, save, admin?.items ?? null);
        const stats = merged.stats as Record<string, number>;
        for (const [field, bonus] of Object.entries(gearStats)) {
            // Keys come from the fixed EQUIPMENT_STAT_BONUS_FIELDS whitelist.
            stats[field] = clampNumber((Number(stats[field]) || 0) + bonus, 0, SESSION_MAX_STAT, 0);
        }
        // PvE-ONLY gear power (relics). Sealed onto the fighter here so every
        // engine sees the same authoritative number, but READ ONLY by the PvE
        // engines — api/pvp/move.ts never touches these fields, so PvP is
        // unaffected by construction rather than by a flag. Capped well under the
        // damage-multiplier bounds so a stack of authored content can't run away.
        const pve = derivePveBonuses(saveCharacter, save, admin?.items ?? null);
        merged.pveDamagePct      = clampNumber(pve.pveDamagePct,      0, 100, 0);
        merged.pveDamageTakenPct = clampNumber(pve.pveDamageTakenPct, 0, 75, 0);
        merged.pveSpecialistBonuses = pve.pveSpecialistBonuses;
    }
    // Vitals defense-in-depth. A tampered save could ship a huge maxHp
    // (effectively unkillable) or maxChakra (Poison ticks scale off the victim's
    // maxChakra). Clamp to the game's hard caps — HP_CAP 10000, CHAKRA/STAMINA
    // 5000 — which no legitimate build exceeds (maxHpForLevel caps at HP_CAP).
    // NPC opponents use hydrateNpcCharacter (vitals left intact) so boss-tier HP
    // is preserved for PvP-vs-AI flows.
    merged.maxHp      = pickClamped(saveCharacter.maxHp,      clientCharacter.maxHp,      1, 10000, 100);
    // v2 raises the pool cap to CHAKRA/STAMINA_CAP_V2 (10000); legacy path stays 5000.
    merged.maxChakra  = pickClamped(saveCharacter.maxChakra,  clientCharacter.maxChakra,  0, COMBAT_RESOURCES_V2 ? CHAKRA_CAP_V2  : 5000, 50);
    merged.maxStamina = pickClamped(saveCharacter.maxStamina, clientCharacter.maxStamina, 0, COMBAT_RESOURCES_V2 ? STAMINA_CAP_V2 : 5000, 50);
    // Shape-validate the mastery list (see sanitizeMastery) — guards the move
    // handler against a non-array crash and clamps each level to [0,50].
    merged.jutsuMastery = sanitizeMastery(saveCharacter.jutsuMastery ?? clientCharacter.jutsuMastery);
    // Sanitize loadout fields (jutsu list, pvpItems) — these ARE persisted.
    // Resolve the equipped loadout server-side from the catalog + the save's own
    // content (see resolveEquippedLoadout). Falls back to the raw save/client
    // jutsu only for old saves with no equippedJutsuIds and for NPCs.
    const resolvedLoadout = resolveEquippedLoadout(saveCharacter, save, clientCharacter, admin);
    const trustedDuplicateTagJutsuIds = new Set<string>();
    if (resolvedLoadout && admin?.jutsu) {
        for (const candidate of resolvedLoadout) {
            if (!candidate || typeof candidate !== 'object') continue;
            const id = (candidate as Record<string, unknown>).id;
            // Identity is intentional: resolveEquippedLoadout keeps the admin
            // object itself, while a save-owned collision replaces it. Only the
            // former earns the duplicate-stack exception.
            if (typeof id === 'string' && admin.jutsu.get(id) === candidate) {
                trustedDuplicateTagJutsuIds.add(id);
            }
        }
    }
    merged.jutsu = sanitizeJutsuList(
        resolvedLoadout ?? saveCharacter.jutsu ?? clientCharacter.jutsu,
        { trustedDuplicateTagJutsuIds },
    );
    // ── Legacy signature slot (the dedicated 16th slot) ──────────────────────
    // A LEGACY-ONLY prestige slot. Only a Legacy's own signature jutsu can ever
    // occupy it — it is DERIVED here from the server-owned character.legacy, not
    // equipped by the player, so no regular jutsu (and no other Legacy's
    // signature) can be placed in it by any means. Written only by
    // api/legacy/sage.ts / trial.ts / admin; the save sanitizer discards client
    // legacy writes, so there is no equip field to spoof: reach Stage 2 (Awakened)
    // and the signature joins the sealed loadout; lose the Legacy and it's gone.
    // Resolved from the SEPARATE legacy catalog — these ids never resolve out of
    // equippedJutsuIds, so a tampered save can't put one inside the 15 or claim
    // another Legacy's signature. Mastery is the legacy stage ×10 (2→20, 3→30, 4→40,
    // 5→50): signatures deepen with the Legacy, never via the training grind.
    //
    // BALANCE (owner-documented, intentional): this is a strictly-additive slot
    // on top of the regular loadout — a Legacy player fields one more jutsu than
    // a no-Legacy player, with no offsetting loadout cost. Human PvP later seals
    // the regular portion to the active 14/15 entitlement while retaining this
    // earned signature. That is accepted
    // prestige power: it is EARNED (achievement floors + a 5-stage trial arc),
    // never bought or RNG'd, so it stays inside the skill-gated-power pillar. Its
    // only in-combat cost is AP contention (it shares the 100 AP/turn) and its
    // cd 10 (vs 7 for starters) throttles cycling. See docs/legacy-launch-checklist.md.
    //
    // ORDERING: this block MUST run AFTER sanitizeMastery/sanitizeJutsuList above —
    // it appends the stage-derived mastery and the stamped signature last so they
    // are not re-clamped or dropped by the generic sanitizer. Do not move a
    // mastery cap or re-run sanitizeMastery after this point. (Guarded by
    // api/pvp/_legacy-slot.test.ts.)
    if (legacyEnabled()) {
        const lg = saveCharacter.legacy as { legacyId?: unknown; stage?: unknown } | null | undefined;
        const stage = Number(lg?.stage);
        const jutsuId = typeof lg?.legacyId === 'string' ? LEGACY_JUTSU_ID_BY_LEGACY[lg.legacyId] : undefined;
        const entry = jutsuId ? LEGACY_JUTSU_CATALOG[jutsuId] : undefined;
        if (entry && legacySignatureMasteryLevel(stage) > 0) {
            // Legacy signatures intentionally bind non-style damage to the
            // owner's trained specialty. Player-authored "Any" casts remain
            // adaptive in the shared formula; this older prestige convention is
            // mirrored by stampLegacyJutsuType on the client — KEEP IN SYNC.
            const specialty = String(merged.specialty ?? '');
            const stamped = entry.type === 'Any' && entry.ap === 60
                ? { ...entry, type: ['Taijutsu', 'Bukijutsu', 'Genjutsu', 'Ninjutsu'].includes(specialty) ? specialty : 'Taijutsu' }
                : { ...entry };
            const withoutDupe = (merged.jutsu as unknown[]).filter((j) => (j as { id?: unknown } | null)?.id !== entry.id);
            merged.jutsu = [...withoutDupe, ...sanitizeJutsuList([stamped])];
            // Stage-scaled mastery, overriding any stray save-side entry for the id.
            const mastery = (merged.jutsuMastery as Array<{ jutsuId: string; level: number }>).filter((m) => m.jutsuId !== entry.id);
            mastery.push({ jutsuId: entry.id, level: legacySignatureMasteryLevel(stage) });
            merged.jutsuMastery = mastery;
        }
    }
    // Resolve equipped items from the authoritative save (see resolveEquippedPvpItems);
    // fall back to the persisted/client pvpItems for save-less (NPC) callers.
    const resolvedItems = resolveEquippedPvpItems(saveCharacter, save, admin?.items ?? null);
    merged.pvpItems = sanitizePvpItems(resolvedItems ?? saveCharacter.pvpItems ?? clientCharacter.pvpItems);
    merged.jutsu = sealV2JutsuCosts(merged.jutsu, Number(merged.level) || 1, String(merged.specialty ?? ''));
    // Strip everything that isn't combat-relevant. The session is read by
    // spectators (and by the unauth /api/pvp/stream endpoint) so anything
    // sensitive (ryo, currencies, inventory, journals) would leak otherwise.
    return stripNonCombatFields(merged);
}

/**
 * Seal a human fighter's regular techniques to their active account
 * entitlement. This is defense in depth for session hydration: the primary
 * resolver already applies the same cap, while this preserves the dedicated
 * Legacy signature slot outside it. Supporters therefore retain all 15 of
 * their equipped techniques in PvP instead of losing slot 15 at sealing.
 */
export function normalizeHumanPvpLoadout(character: Record<string, unknown>): Record<string, unknown> {
    if (!Array.isArray(character.jutsu)) return character;
    const regular: unknown[] = [];
    const legacy: unknown[] = [];
    for (const entry of character.jutsu) {
        const id = entry && typeof entry === 'object'
            ? String((entry as Record<string, unknown>).id ?? '')
            : '';
        if (id && Object.prototype.hasOwnProperty.call(LEGACY_JUTSU_CATALOG, id)) legacy.push(entry);
        else regular.push(entry);
    }
    const normalized = [...regular.slice(0, maxLoadout(character)), ...legacy.slice(0, 1)];
    if (normalized.length === character.jutsu.length) return character;
    return { ...character, jutsu: normalized };
}

// MAX_STAT = 2500 (matches api/pvp/move.ts and shinobij.client/src/App.tsx).
// If this ever needs to change, update all three sites.
const SESSION_MAX_STAT = 2500;
const CLAMPED_STAT_FIELDS = [
    // Per-school offense/defense pairs — used by getOffense/getDefense in
    // api/pvp/move.ts. Each school's offense reads against the same school's
    // defense, so the cap has to be symmetric (no one stat can outrun its
    // mirror).
    'taijutsuOffense', 'taijutsuDefense',
    'bukijutsuOffense', 'bukijutsuDefense',
    'ninjutsuOffense', 'ninjutsuDefense',
    'genjutsuOffense', 'genjutsuDefense',
    // General stats — each one feeds two schools (strength → tai+buki,
    // speed → tai+nin, intelligence → buki+gen, willpower → gen+nin).
    'strength', 'speed', 'intelligence', 'willpower',
] as const;
function clampStatsObject(raw: unknown): Record<string, number> {
    const out: Record<string, number> = {};
    const src = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
    for (const key of CLAMPED_STAT_FIELDS) {
        out[key] = clampNumber(src[key], 0, SESSION_MAX_STAT, 0);
    }
    // Pass through any non-combat stat fields untouched (e.g., display-only
    // labels). Only the formula-facing stats above are clamped.
    for (const [k, v] of Object.entries(src)) {
        if (CLAMPED_STAT_FIELDS.includes(k as typeof CLAMPED_STAT_FIELDS[number])) continue;
        if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[k] = v as number;
    }
    return out;
}

// For NPC opponents (no save key in KV), we still clamp the client payload
// rather than trusting it as-is — caller already restricted this path to
// arena PvP-vs-AI flows that don't persist.
function hydrateNpcCharacter(clientCharacter: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...clientCharacter };
    delete out.rankedFormatCombat;
    delete out.playerModel;
    delete out.starterWorldModel;
    out.elderWarDefensePct = 0;
    out.bloodlineMult = clampNumber(out.bloodlineMult, 1.0, 3.0, 1.0);
    out.armorFactor = clampNumber(out.armorFactor, 0.25, 1.0, 1.0);
    out.armorRawDR = clampNumber(out.armorRawDR, 0, 1.5, 0);
    out.itemDamagePct    = clampNumber(out.itemDamagePct,    0, 200, 0);
    out.itemAbsorbPct    = clampNumber(out.itemAbsorbPct,    0, 100, 0);
    out.itemReflectPct   = clampNumber(out.itemReflectPct,   0, 100, 0);
    out.itemLifeStealPct = clampNumber(out.itemLifeStealPct, 0, 100, 0);
    out.itemShield       = clampNumber(out.itemShield,       0, 5000, 0);
    out.stats = clampStatsObject(out.stats);
    // Shape-validate mastery (NPC payloads are client-supplied) so a malformed
    // value can't crash the move handler. NPC vitals are left intact on purpose
    // (boss-tier HP is legitimate for PvP-vs-AI).
    out.jutsuMastery = sanitizeMastery(out.jutsuMastery);
    out.jutsu = sanitizeJutsuList(out.jutsu);
    out.jutsu = sealV2JutsuCosts(out.jutsu, Number(out.level) || 1, String(out.specialty ?? ''));
    out.pvpItems = sanitizePvpItems(out.pvpItems);
    // Same strip as real characters — NPCs can have arbitrary client-
    // supplied fields and we don't want any of the sensitive ones to land
    // in the session record either.
    return stripNonCombatFields(out);
}

// How many of an item id a save character owns across both stores (counted
// itemStacks + legacy inventory[] copies). Mirrors the client lib/inventory
// countItem so the sealed PvP consumable budget matches what the player holds.
export function ownedItemCount(char: Record<string, unknown> | null | undefined, id: string): number {
    if (!char) return 0;
    let n = 0;
    const stacks = char.itemStacks;
    if (Array.isArray(stacks)) {
        for (const s of stacks as Array<Record<string, unknown>>) {
            if (s && s.itemId === id) n += Math.max(0, Math.floor(Number(s.count) || 0));
        }
    }
    const inv = char.inventory;
    if (Array.isArray(inv)) n += (inv as unknown[]).filter((x) => x === id).length;
    return n;
}

// Per-fight consumable cap for the Rejuvenation Potion (and any "potion" slot).
const POTION_USES_PER_BATTLE = 2;

// Seal the per-fight consumable budget from a fighter's equipped throwables,
// combat items, and potion. `equipChar` supplies the equipment slot→id map
// (equipment survives stripNonCombatFields); `invChar` is the RAW save (its
// inventory/itemStacks are stripped off the fighter snapshot, so owned counts
// must come from the save). For NPCs (no save) only the potion is sealed — at
// the cap — so the AI can't infinitely chug it; its other consumables stay
// unsealed (unlimited), preserving prior AI behaviour.
export function sealItemCharges(
    equipChar: Record<string, unknown>,
    invChar: Record<string, unknown> | null,
): Record<string, number> {
    const charges: Record<string, number> = {};
    const equip = (equipChar.equipment ?? {}) as Record<string, unknown>;
    // The three combat-item slots (item1/2/3) each hold one of Attack/Defense
    // Pill or Smoke Bomb; legacy 'item' covers a not-yet-migrated single-item
    // save. Throwable + combat items seal at the owned count; the potion is
    // capped per battle (handled below).
    for (const slot of ['thrown', 'item1', 'item2', 'item3', 'item', 'potion'] as const) {
        const id = equip[slot];
        if (typeof id !== 'string' || !id) continue;
        if (slot === 'potion') {
            const owned = invChar ? ownedItemCount(invChar, id) : POTION_USES_PER_BATTLE;
            charges[id] = Math.min(owned, POTION_USES_PER_BATTLE);
        } else if (invChar) {
            charges[id] = ownedItemCount(invChar, id);
        }
    }
    return charges;
}

export function makePvpFighter(
    char: Record<string, unknown>,
    pos: number,
    useCurrentVitals: boolean,
    humanPvp: boolean,
): PvpFighter {
    const maxHp = Number((char.maxHp as number) ?? 100);
    const maxChakra = Number((char.maxChakra as number) ?? 50);
    const maxStamina = Number((char.maxStamina as number) ?? 50);
    // Named-armor "Shield" passive: starting flat shield, already clamped
    // to [0, 5000] during character merge.
    const startingShield = Math.max(0, Math.min(5000, Number((char.itemShield as number) ?? 0)));
    // Spar / ranked PvP fights are fresh-start contests — full HP/chakra/
    // stamina. Sector attacks and the village defense/attack system are
    // continuous engagements where the fighter brings whatever vitals they
    // currently have (so a damaged player who keeps raiding stays damaged).
    // useCurrentVitals=true preserves char.hp/chakra/stamina; false resets.
    // Low-level durability scaling belongs to this ephemeral PvP projection,
    // never to the canonical character. Only a server-proven human-vs-human
    // match opts in, leaving PvP-engine AI encounters and all other PvE alone.
    const sessionHp = pvpSessionHp({
        level: char.level,
        currentHp: char.hp ?? maxHp,
        maxHp,
        useCurrentVitals,
        humanPvp,
    });
    const startChakra  = useCurrentVitals ? Math.min(Number((char.chakra  as number) ?? maxChakra),  maxChakra)  : maxChakra;
    const startStamina = useCurrentVitals ? Math.min(Number((char.stamina as number) ?? maxStamina), maxStamina) : maxStamina;
    return {
        name: (char.name as string) ?? 'Unknown',
        hp: sessionHp.hp,
        maxHp: sessionHp.maxHp,
        chakra: startChakra,
        maxChakra,
        stamina: startStamina,
        maxStamina,
        shield: startingShield,
        ...(startingShield > 0 ? { shieldExpiresAtRound: shieldExpiryForGrant(1) } : {}),
        statuses: [],
        character: char,
        pos,
    };
}

const VALID_BIOMES = new Set(['forest', 'snow', 'volcano', 'shadow', 'central']);
const VALID_ELEMENTS = new Set(['', 'Earth', 'Wind', 'Water', 'Lightning', 'Fire', 'Yin', 'Yang']);
function normalizeBiome(b: unknown): string {
    if (typeof b === 'string' && VALID_BIOMES.has(b)) return b;
    return 'central';
}

/**
 * The biome a session is sealed with — the ground the fight is actually fought on.
 *
 * The biome is not decoration: it decides terrainMultiplier's +10% to the
 * matching school, and it selects which rotation table the sky is drawn from
 * (shared/sector-weather). Taking it from the request body therefore let a
 * tampered client pick its own ground while standing on someone else's.
 *
 *  - RANKED is fought on neutral ground, always ('central'). A session creator
 *    could otherwise hold a ladder-long advantage.
 *  - A WILD SECTOR or Death's Gate has a server-known biome (shared/sector-geo, the same table
 *    the world map paints from), so it is derived, never read from the body. An
 *    honest client sends exactly this value, so real play is unaffected.
 *  - Anything else — arena, direct challenges, story backdrops — has no ground
 *    truth to appeal to and keeps the client-chosen environment, as before.
 */
export function sealedSessionBiome(rewardSector: unknown, bodyBiome: unknown, isRanked: boolean): string {
    if (isRanked) return 'central';
    const sector = Math.floor(Number(rewardSector));
    if (isWildSector(sector) || sector === 99) return normalizeBiome(sectorBiomeOf(sector));
    // The coast has its own table of ground, and it is just as server-known.
    const coastBiome = coastBiomeOf(sector);
    if (coastBiome) return normalizeBiome(coastBiome);
    return normalizeBiome(bodyBiome);
}
function normalizeElement(e: unknown): string {
    if (typeof e === 'string' && VALID_ELEMENTS.has(e)) return e;
    return '';
}

// The map from a holder's chosen offense stat to the jutsu TYPE that earns the
// +10% home-terrain buff is `terrainBuffStatToJutsuType`, imported from
// api/clan/territory/_assign-core.ts so the coast uses the same one.

// ── Town Defense guard mitigation (server-authoritative) ─────────────────────
// A Village Guard's "Town Defense" upgrade is meant to reduce the damage they
// take "while defending through the Village Guard queue". The AI-fallback path
// already folds it into the chosen AI's effective level client-side, but a
// REAL-player guard duel previously dropped it entirely. We recompute it here
// from the guard's OWN save (never the client body or the client-stamped queue
// entry) and seal it onto the defender so api/pvp/move.ts can apply it as a
// small, capped damage reduction. Mirrors getTownDefenseGuardBonus in the
// client's lib/village-upgrades.ts: townDefense level × 0.1% per level, capped
// at the upgrade max (50 levels → 5%).
const TOWN_DEFENSE_PER_LEVEL = 0.1;
const TOWN_DEFENSE_MAX_LEVEL = 50;
const GUARD_DEFENSE_MAX_PCT = TOWN_DEFENSE_PER_LEVEL * TOWN_DEFENSE_MAX_LEVEL; // 5
function townDefensePctFromSave(saveCharacter: Record<string, unknown> | null | undefined): number {
    const upgrades = (saveCharacter?.villageUpgrades ?? null) as Record<string, unknown> | null;
    const level = Math.floor(clampNumber(upgrades?.townDefense, 0, TOWN_DEFENSE_MAX_LEVEL, 0));
    return Math.max(0, Math.min(GUARD_DEFENSE_MAX_PCT, level * TOWN_DEFENSE_PER_LEVEL));
}

export function pvpSessionCreationAllowedDuringSettlement(isAdmin: boolean): boolean {
    void isAdmin;
    return true;
}

// Decide a session's sealed base-reward stamp (extracted from the handler so the
// security decision is unit-testable). Closes two client-trusted holes:
//   • baseRewards is honored ONLY when both fighters have authoritative saves
//     (real players), or the creator is admin — a fabricated no-save NPC
//     opponent cannot opt a session into base rewards.
//   • The Death's Gate (sector 99) 2× multiplier is NOT taken from the client
//     body. A claimed 99 is honored only when `deathsGateVerified` — the server
//     confirmed from presence that BOTH fighters are actually at sector 99 (see
//     the handler). An attacker controls only their OWN presence, so the
//     opponent being at 99 (which the attacker cannot fake) is what gates the
//     bonus, so it applies only to a genuine Death's Gate fight. Unverified 99
//     is neutralized to 0. Admins keep the raw value for test flows.
// `denied` marks the "requested, but opponent has no save" case so the handler
// logs it (fail-closed, not silent) instead of quietly dropping the reward.
export function sealBaseRewardStamp(opts: {
    baseRewards: boolean;
    rewardSector: unknown;
    isAdmin: boolean;
    p1HasSave: boolean;
    p2HasSave: boolean;
    deathsGateVerified: boolean;
    deathsGateStrongholdVerified?: boolean;
}): { stamp: Pick<PvpSession, 'baseRewards' | 'rewardSector' | 'rewardStronghold'>; denied: boolean } {
    if (!opts.baseRewards) return { stamp: {}, denied: false };
    const bothRealPlayers = opts.p1HasSave && opts.p2HasSave;
    if (!opts.isAdmin && !bothRealPlayers) return { stamp: {}, denied: true };
    const s = Number(opts.rewardSector);
    const rawSector = Number.isFinite(s) ? Math.floor(s) : 0;
    let sealedSector = rawSector;
    if (rawSector === DEATHS_GATE_SECTOR && !opts.isAdmin && !opts.deathsGateVerified) {
        // Client claimed Death's Gate but the server could not confirm both
        // fighters are there → drop the 2× (0 reads as "no sector bonus").
        sealedSector = 0;
    }
    return { stamp: { baseRewards: true, rewardSector: sealedSector,
        ...(sealedSector === DEATHS_GATE_SECTOR && bothRealPlayers && opts.deathsGateVerified && opts.deathsGateStrongholdVerified
            ? { rewardStronghold: 'deathsgate' as const } : {}),
    }, denied: false };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    if (req.method === 'GET') {
        // Poll endpoint — clients hit this every ~1s while the battle screen
        // is open. Players sharing a connection don't share one budget (see the
        // keys below), and nobody can spend another player's.
        if (String(req.query.pending ?? '') === '1') {
            // Keep recovery probes on the shared (KV) limiter because they may do
            // extra pointer and reward-publication work. Charged BEFORE auth so
            // failed-auth probes are capped too; keyed per player at their
            // address, so neighbours and name-spoofers can't spend it.
            // Its own bucket: sharing 'pvp-session-get' let recovery probes spend
            // the live-poll path's per-address backstop.
            if (!(await enforceRateLimitKv(req, res, 'pvp-session-pending', 360, 60_000, requestPlayerKey(req), { ipBackstopMultiplier: PUBLIC_READ_IP_BACKSTOP }))) return;
            const identity = await authedPlayerOrAdmin(req);
            if (!identity) return res.status(401).json({ error: 'Authentication required.' });
            const requestedPlayer = safeName(String(
                req.query.playerName ?? (identity.admin ? '' : identity.name),
            ));
            if (!requestedPlayer) return res.status(400).json({ error: 'Missing playerName.' });
            if (!identity.admin && identity.name !== requestedPlayer) {
                return res.status(403).json({ error: 'Can only restore your own PvP session.' });
            }
            res.setHeader('Cache-Control', 'no-store');
            try {
                const pointer = await loadPvpPendingSessionPointer(kv, requestedPlayer);
                if (!pointer) {
                    // Preserve the legacy 404 contract for cached clients during
                    // rolling deploys; the current client explicitly opts in.
                    if (String(req.query.recoveryProbeVersion ?? '') === '2') {
                        return res.status(204).end();
                    }
                    return res.status(404).json({ error: 'No pending PvP session.' });
                }
                const rawRow = await kv.get<unknown>(`pvp:${pointer.battleId}`);
                // A publication fence is not a session row. Read it as absence
                // so recovery keeps its snapshot / reservation-freshness path,
                // exactly as it behaved when rollback deleted the row.
                const liveRaw = pvpSessionPublicationTombstoneFor(rawRow, pointer.battleId) ? null : rawRow;
                if (parsePlayerRankedSessionCloseTombstone(liveRaw)?.battleId === pointer.battleId
                    || parsePlayerRankedSessionOrphanTombstone(liveRaw)?.battleId === pointer.battleId
                    || pvpSessionHasRankedCloseFence(liveRaw)) {
                    await clearPvpPendingSessionPointer(kv, requestedPlayer, pointer.battleId, pointer.createdAt, pointer.role);
                    return res.status(409).json({ error: 'This ranked match ended as a no-contest.', errorCode: PVP_RANKED_NO_CONTEST });
                }
                let session = liveRaw as PvpSession | null;
                if (session && isPvpSessionLapsed(session)) {
                    try {
                        const lapsed = await terminalizeLapsedPvpSession(pointer.battleId);
                        if (lapsed.ok && lapsed.session) session = lapsed.session;
                    } catch (error) {
                        console.error('[pvp/session] lapse terminalization failed', error);
                    }
                }
                // Reloading onto a duel the opponent never joined must not put
                // the waiting screen back up for a read to close a moment later.
                if (session && pvpJoinWindowLapsed(session)) {
                    try {
                        session = (await enforcePvpTurnDeadline(kv, pointer.battleId, session)).session;
                    } catch (error) {
                        console.error('[pvp/session] join window enforcement failed', error);
                    }
                }
                if (!session) session = await loadPvpRewardRecoverySnapshot(kv, pointer.battleId);
                if (!session && pvpPendingReservationIsFresh(pointer)) {
                    return res.status(503).json({ error: 'PvP session publication is still finalizing.' });
                }
                if (!session || !pendingPointerMatchesSession(pointer, session)) {
                    await clearPvpPendingSessionPointer(kv, requestedPlayer, pointer.battleId, pointer.createdAt, pointer.role);
                    return res.status(404).json({ error: 'Pending PvP session expired.' });
                }
                if (session.status === 'done') {
                    if (isCancelledUnstartedPvpDuel(session)) {
                        await ensurePvpTerminalRecoveryPublication(kv, pointer.battleId, session);
                        if (String(req.query.recoveryProbeVersion ?? '') === '2') return res.status(204).end();
                        return res.status(404).json({ error: 'Duel was cancelled before combat.' });
                    }
                    if (liveRaw) session = await ensurePvpTerminalRecoveryPublication(
                        kv,
                        pointer.battleId,
                        session,
                    );
                    if (!session.winner) {
                        await clearPvpPendingSessionPointer(kv, requestedPlayer, pointer.battleId, pointer.createdAt, pointer.role);
                        return res.status(404).json({ error: 'PvP session has no pending completion.' });
                    }
                    const outcome = session.winner === 'draw'
                        ? 'draw'
                        : session.winner === pointer.role ? 'win' : 'loss';
                    const receipt = await kv.get<unknown>(`pvp:rewarded:${requestedPlayer}:${pointer.battleId}`);
                    const completion = pvpRewardCompletionStatus(receipt);
                    if (completion === 'invalid') {
                        return res.status(503).json({ error: 'PvP completion receipt is unavailable.' });
                    }
                    if (completion === 'completed') {
                        await clearPvpPendingSessionPointer(kv, requestedPlayer, pointer.battleId, pointer.createdAt, pointer.role);
                        return res.status(404).json({ error: 'PvP completion already confirmed.' });
                    }
                    return res.status(200).json({
                        battleId: pointer.battleId,
                        role: pointer.role,
                        outcome,
                        session,
                    });
                }
                return res.status(200).json({
                    battleId: pointer.battleId,
                    role: pointer.role,
                    session,
                });
            } catch (error) {
                console.error('[pvp/session] pending recovery failed', error);
                return res.status(503).json({ error: 'Pending PvP recovery is temporarily unavailable.' });
            }
        }
        const battleId = String(req.query.id ?? '');
        if (!battleId) return res.status(400).json({ error: 'Missing id' });
        // The deployed game uses one API process. A local aligned window gives
        // this frequent session path the same cap without a database increment
        // before every first load, reconnect, and fallback poll. Session repair
        // and deadline enforcement below remain lock-protected and idempotent.
        if (!(await enforceRateLimitKv(req, res, 'pvp-session-get', 360, 60_000, requestPlayerKey(req), { local: true, ipBackstopMultiplier: PUBLIC_READ_IP_BACKSTOP }))) return;
        // Absence and close-fence responses participate in mount-time
        // reconciliation too. Never let a CDN/browser cache the first 404 and
        // hide a session that finishes publishing during the bounded retry.
        res.setHeader('Cache-Control', 'no-store');
        const sessionRaw = await kv.get<unknown>(`pvp:${battleId}`);
        if (!sessionRaw) {
            // A settled player-ranked terminal compacts back to the ordinary
            // session lease, so absence here is not proof the battle never
            // happened. The sealed snapshot answers for the rest of the claim
            // horizon. It exists only because the publication barrier already
            // ran, so — exactly as the pointer path above does when there is no
            // live row — it is returned without re-running that barrier.
            let recovered: PvpSession | null = null;
            try {
                recovered = await loadPvpRewardRecoverySnapshot(kv, battleId);
            } catch (error) {
                // A corrupt snapshot is not absence. Answering 404 would tell a
                // client its finished battle never existed; keep it retryable.
                console.error('[pvp/session] recovery snapshot unreadable', error);
                return res.status(503).json({
                    error: 'Battle recovery snapshot is unavailable. Retry this session.',
                });
            }
            if (!recovered) return res.status(404).json({ error: 'Session not found' });
            return res.status(200).json(recovered);
        }
        // A rolled-back publication reads as absence, never as a session body.
        if (pvpSessionPublicationTombstoneFor(sessionRaw, battleId)) {
            return res.status(404).json({ error: 'Session not found' });
        }
        if (parsePlayerRankedSessionCloseTombstone(sessionRaw)?.battleId === battleId
            || parsePlayerRankedSessionOrphanTombstone(sessionRaw)?.battleId === battleId
            || pvpSessionHasRankedCloseFence(sessionRaw)) {
            return res.status(409).json({ error: 'This ranked match ended as a no-contest.', errorCode: PVP_RANKED_NO_CONTEST });
        }
        let session = sessionRaw as PvpSession;
        try {
            session = await seatVerifiedPlayerRankedSession(battleId, session);
        } catch (error) {
            // A failed repair read must not turn a normally readable fight into
            // an outage; the next poll retries the CAS upgrade.
            console.error('[pvp/session] ranked seating repair failed', error);
        }
        // F08: a duel nobody touched for a whole session TTL is a double
        // walk-out. It is recorded as a draw from the row's own evidence and
        // its terminal effects replayed before anyone is shown a live fight.
        if (isPvpSessionLapsed(session)) {
            try {
                const lapsed = await terminalizeLapsedPvpSession(battleId);
                if (lapsed.ok && lapsed.session) session = lapsed.session;
            } catch (error) {
                console.error('[pvp/session] lapse terminalization failed', error);
            }
        }
        if (session.status === 'active') {
            // Server-authoritative turn expiry: a poll by EITHER player (or a
            // spectator) auto-waits a lapsed turn so a closed tab can never
            // freeze the match. Idempotent under the per-session move lock;
            // a failure here must never break the poll itself.
            try {
                session = (await enforcePvpTurnDeadline(kv, battleId, session)).session;
            } catch (error) {
                console.error('[pvp/session] turn deadline enforcement failed', error);
            }
        }
        if (session.status === 'done') {
            try {
                session = await ensurePvpTerminalRecoveryPublication(kv, battleId, session);
            } catch (error) {
                console.error('[pvp/session] terminal recovery publication pending', error);
                return res.status(503).json({
                    error: 'Battle recovery publication is still finalizing. Retry this session.',
                });
            }
        }
        return res.status(200).json(session);
    }

    if (req.method === 'POST') {
        // Require a logged-in player. The creator must be one of the two
        // fighters (or admin) — otherwise anyone could fabricate a PvP session
        // with arbitrary stats (e.g. 999999 HP god mode).
        const identity = await authedPlayerOrAdmin(req);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        // Cap session creation. A legit player starts a duel maybe every
        // 30s in heavy play; 6/min is comfortable headroom and stops
        // KV-fill attacks that spam-create sessions. Admins skip the cap
        // (testing scripts may legitimately create many sessions fast).
        const rlName = identity.admin ? undefined : identity.name;
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pvp-session-create', 6, 60_000, rlName))) return;
        try {
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
            const { p1Character, p2Character, biome, weatherPositiveElement, weatherNegativeElement, battleId: clientBattleId, challengeId, clanWarId, clanWarChallengeId, useCurrentVitals, requireWorldCoLocation, ranked, rankedKind, rankedMatchId, rankedSeasonId, rankedSeasonEpoch, baseRewards, rewardSector } = body as {
                p1Character?: Record<string, unknown>;
                p2Character?: Record<string, unknown>;
                biome?: string;
                weatherPositiveElement?: string;
                weatherNegativeElement?: string;
                battleId?: string;
                challengeId?: string;
                clanWarId?: string;
                clanWarChallengeId?: string;
                // Sector attacks + village defense/attack fights are continuous
                // engagements that bring whatever HP/chakra/stamina the fighter
                // currently has. Spar / ranked / arena default to a fresh-start
                // reset (full vitals). Pass true only from sector/guard flows.
                useCurrentVitals?: boolean;
                requireWorldCoLocation?: boolean;
                // Ranked-match markers (audit #7 / Stage 3). The client asserts
                // `ranked` + which ladder; the server snapshots BOTH fighters'
                // pre-match Elo from their saves below (never trusting a
                // client-supplied rating). Casual fights omit these.
                ranked?: boolean;
                rankedKind?: 'player' | 'pet';
                rankedMatchId?: string;
                rankedSeasonId?: number;
                rankedSeasonEpoch?: number;
                // Base PvP-win reward opt-in (audit #7 / Stage 3 Phase 3). When
                // the client sends baseRewards:true the server credits the
                // winner's base ryo + XP on claim-rewards; rewardSector feeds the
                // Death's Gate (99) 2× bonus. Omitted by pre-Phase-3 clients.
                baseRewards?: boolean;
                rewardSector?: number;
            };
            if (typeof challengeId === 'string' && (typeof clanWarId === 'string' || typeof clanWarChallengeId === 'string')) {
                return res.status(400).json({ error: 'Choose either a player challenge receipt or a Clan War receipt, not both.' });
            }
            if (!p1Character || !p2Character) return res.status(400).json({ error: 'Missing characters' });

            const p1Name = (p1Character.name as string) ?? 'Player 1';
            const p2Name = (p2Character.name as string) ?? 'Player 2';

            const p1Norm = safeName(String(p1Name));
            const p2Norm = safeName(String(p2Name));
            const creatorRole: 'p1' | 'p2' | null = identity.admin
                ? null
                : identity.name === p1Norm ? 'p1' : 'p2';

            const requestedBattleId = String(clientBattleId ?? '').trim().toLowerCase();
            const stableBattleIdRequested = /^pvp-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestedBattleId);
            let battleId = stableBattleIdRequested ? requestedBattleId : `pvp-${randomUUID()}`;
            const createRequestFingerprintFor = (candidateBattleId: string) => createHash('sha256').update(JSON.stringify({
                version: 1,
                battleId: candidateBattleId,
                creator: identity.admin ? 'admin' : identity.name,
                p1: p1Norm,
                p2: p2Norm,
                challengeId: typeof challengeId === 'string' ? challengeId : null,
                clanWarId: typeof clanWarId === 'string' ? clanWarId : null,
                clanWarChallengeId: typeof clanWarChallengeId === 'string' ? clanWarChallengeId : null,
                useCurrentVitals: useCurrentVitals === true,
                requireWorldCoLocation: requireWorldCoLocation === true,
                ...(body.firstPactRoad===true ? {firstPactRoad:true} : {}),
                ranked: ranked === true,
                rankedKind: rankedKind ?? null,
                rankedMatchId: rankedMatchId ?? null,
                rankedSeasonId: rankedSeasonId ?? null,
                rankedSeasonEpoch: rankedSeasonEpoch ?? null,
                baseRewards: baseRewards === true,
                rewardSector: Number.isFinite(Number(rewardSector)) ? Math.floor(Number(rewardSector)) : null,
                biome: typeof biome === 'string' ? biome : null,
                weatherPositiveElement: typeof weatherPositiveElement === 'string' ? weatherPositiveElement : null,
                weatherNegativeElement: typeof weatherNegativeElement === 'string' ? weatherNegativeElement : null,
            })).digest('hex');
            // The identity a rolled-back battle id stays reserved for. Same
            // inputs as the fingerprint above, kept as explicit fields so a
            // publication tombstone can be re-checked field by field instead of
            // on the digest alone. Null (a nameless or self-duelling creator)
            // simply means this request cannot fence a battle id.
            const publicationCapabilityFor = (
                candidateBattleId: string,
            ): PvpSessionPublicationCapability | null => {
                const capability = {
                    battleId: candidateBattleId,
                    creator: identity.admin ? PVP_PUBLICATION_ADMIN_CREATOR : identity.name,
                    p1: p1Norm,
                    p2: p2Norm,
                    createRequestFingerprint: createRequestFingerprintFor(candidateBattleId),
                };
                return isPvpSessionPublicationCapability(capability) ? capability : null;
            };

            let firstPactRoad=false;
            if (!identity.admin) {
                const me = identity.name;
                if (me !== p1Norm && me !== p2Norm) {
                    return res.status(403).json({ error: 'Can only create sessions you are a fighter in.' });
                }
                for (const participant of [p1Norm, p2Norm]) {
                    if (!participant) continue;
                    const worldBossBlock = await worldBossPvpProtectionBlock(participant);
                    if (worldBossBlock) return res.status(worldBossBlock.status).json({ error: worldBossBlock.error, errorCode: PVP_OPPONENT_UNAVAILABLE });
                }
                // Reject self-duels. With p1 and p2 resolving to the SAME
                // account, a player controls both sides — letting them farm a
                // guaranteed win on the ranked / vanguard / base-reward paths
                // (and the reward settlement would read+write one save as both
                // winner and loser). Admins keep the override (test fights).
                if (p1Norm && p2Norm && p1Norm === p2Norm) {
                    return res.status(400).json({ error: 'You cannot duel yourself.' });
                }
                if (stableBattleIdRequested) {
                    const existingRaw = await kv.get<unknown>(`pvp:${battleId}`);
                    // A publication tombstone is a fence, not a session. Only
                    // the capability that published the rolled-back generation
                    // may take the battle id back — for anyone else the id
                    // stays bound, exactly as if the row were still live.
                    const fence = pvpSessionPublicationTombstoneFor(existingRaw, battleId);
                    if (fence) {
                        const capability = publicationCapabilityFor(battleId);
                        if (!capability
                            || !pvpSessionPublicationTombstoneMatchesCapability(fence, capability)) {
                            return res.status(409).json({ error: 'That stable battle capability is already bound to another session.' });
                        }
                    }
                    const priorSession = fence ? null : existingRaw as PvpSession | null;
                    if (priorSession) {
                        const exactRetry = priorSession.battleId === battleId
                            && safeName(priorSession.p1?.name ?? '') === p1Norm
                            && safeName(priorSession.p2?.name ?? '') === p2Norm
                            && priorSession.createRequestFingerprint === createRequestFingerprintFor(battleId)
                            && (priorSession.status === 'active' || priorSession.status === 'done');
                        if (!exactRetry) {
                            return res.status(409).json({ error: 'That stable battle capability is already bound to another session.' });
                        }
                        const existing = await confirmRankedPublication(priorSession);
                        if (!existing) {
                            await clearPvpPendingSessionPointer(kv, identity.name, battleId, priorSession.createdAt, creatorRole!);
                            return res.status(409).json({ error: 'This ranked match ended as a no-contest.', errorCode: PVP_RANKED_NO_CONTEST });
                        }
                        if (existing.status === 'done') {
                            const completion = pvpRewardCompletionStatus(await kv.get<unknown>(
                                `pvp:rewarded:${identity.name}:${battleId}`,
                            ));
                            if (completion === 'invalid') {
                                return res.status(503).json({ error: 'The completed battle receipt is malformed.' });
                            }
                            if (completion === 'completed') {
                                return res.status(200).json({
                                    battleId,
                                    session: existing,
                                    rewardAuthorized: !!existing.rewardAuthority,
                                    resumed: true,
                                    completionConfirmed: true,
                                });
                            }
                        }
                        const admission = await withWorldBossPvpLock([p1Norm ?? '', p2Norm ?? ''], async () => {
                            const pointer = pendingPointerForSessionRole(existing, creatorRole!, 'active');
                            if (pointer) {
                                await publishPvpPendingSessionPointer(kv, pointer);
                                await activatePvpPendingSessionPointer(
                                    kv,
                                    pointer.playerName,
                                    pointer.battleId,
                                    pointer.createdAt,
                                    pointer.createRequestFingerprint,
                                );
                            }
                            return true;
                        });
                        if (!admission.ok) {
                            return res.status(admission.block.status).json({ error: admission.block.error, errorCode: PVP_OPPONENT_UNAVAILABLE });
                        }
                        return res.status(200).json({
                            battleId,
                            session: existing,
                            rewardAuthorized: !!existing.rewardAuthority,
                            resumed: true,
                        });
                    }
                }
                if (await findTowerBattleStartConflict([p1Norm, p2Norm])) {
                    return res.status(409).json(towerBattleActiveErrorBody());
                }

                // #4: enforce the anti-grief presence gate HERE, at session
                // creation — the real gate. The client creates the session
                // BEFORE /api/player/challenge (which skips its own gate once a
                // battleId exists) or /api/player/attack, so without this a
                // player could fight a traveling / already-in-battle / engaged
                // target by pre-creating the session. Only the opponent (the
                // fighter who is NOT the creator) is gated, only when they're a
                // real ONLINE player; offline targets stay optimistic/queued.
                const opponentNorm = me === p1Norm ? p2Norm : p1Norm;
                const creatorWorldBossBlock = await worldBossPvpProtectionBlock(me);
                if (creatorWorldBossBlock) return res.status(creatorWorldBossBlock.status).json({ error: creatorWorldBossBlock.error, errorCode: PVP_OPPONENT_UNAVAILABLE });
                if (opponentNorm) {
                    const worldBossBlock = await worldBossPvpProtectionBlock(opponentNorm);
                    if (worldBossBlock) return res.status(worldBossBlock.status).json({ error: worldBossBlock.error, errorCode: PVP_OPPONENT_UNAVAILABLE });
                    const opponentPresence = onlineStore.get(opponentNorm);
                    // The client retries a bare 409, which fits a write it may
                    // have lost. These refusals are final answers about where
                    // the two fighters stand, so they say so. Only the creator's
                    // own presence not being ready yet is worth another try.
                    if (requireWorldCoLocation === true) {
                        const actorPresence = onlineStore.get(me);
                        const road=journeyChallengeLocation(me,opponentNorm);
                        if(road&&road!=='allowed')return res.status(409).json({error:road,errorCode:PVP_OPPONENT_UNAVAILABLE});
                        if(body.firstPactRoad===true && road!=='allowed')return res.status(409).json({error:'Meet on the same First Pact road first.',errorCode:PVP_OPPONENT_UNAVAILABLE});
                        firstPactRoad=road==='allowed';
                        const locationBlock = road?null:worldInteractionBlock(actorPresence, opponentPresence);
                        if (locationBlock) {
                            return res.status(locationBlock.status).json({
                                error: locationBlock.error,
                                ...(actorPresence ? { errorCode: PVP_OPPONENT_UNAVAILABLE } : {}),
                            });
                        }
                    }
                    const block = sessionOpponentBlock(opponentPresence, me);
                    if (block && opponentPresence?.inBattle && (opponentPresence.travelingUntil ?? 0) <= Date.now()
                        && typeof clanWarId === 'string' && typeof clanWarChallengeId === 'string'
                        && !ranked && !requireWorldCoLocation && !body.firstPactRoad) {
                        // The first player to open the accepted duel is already
                        // fighting. The other participant can resume that exact
                        // board, but may not start a new fight against them.
                        const live = await readActiveClanWarDuel({
                            warId: clanWarId, challengeId: clanWarChallengeId, creator: me, p1: p1Norm, p2: p2Norm,
                        });
                        if (live) return res.status(200).json({
                            battleId: live.battleId, session: live, rewardAuthorized: true, canonicalResume: true,
                        });
                    }
                    if (block) return res.status(block.status).json({ error: block.error, errorCode: PVP_OPPONENT_UNAVAILABLE });
                }
            }

            // ── Hydrate both fighters from authoritative saves ───────────────
            // The creator only really supplies the names (and an NPC payload
            // for AI fights). We load each fighter's persisted save and pull
            // jutsu / pvpItems / armor / bloodlineMult / itemDamagePct from
            // there. The client's character body is only consulted as a
            // fallback for fighters who don't have a save record (NPCs).
            // The full admin keeps its override path (it acts as anyone for tests).
            let finalP1Character: Record<string, unknown>;
            let finalP2Character: Record<string, unknown>;

            // admin: the authoritative definitions for admin-authored jutsu AND gear
            // (60s-memoized read of both admin slots). Fetched alongside the saves
            // so an equipped custom item resolves even when the fighter's own
            // creatorItems mirror is stale/empty — see resolveEquippedPvpItems.
            const [p1SaveRaw, p2SaveRaw, battleLocks, admin] = await Promise.all([
                p1Norm ? kv.get<Record<string, unknown>>(`save:${p1Norm}`) : Promise.resolve(null),
                p2Norm ? kv.get<Record<string, unknown>>(`save:${p2Norm}`) : Promise.resolve(null),
                battleLockFlagsForPlayers([p1Norm ?? '', p2Norm ?? '']),
                loadAdminCombatContent(),
            ]);
            // A player challenge, ranked duel, or live world attack names two
            // real fighters. A missing opponent save must not turn that player
            // into a body-supplied NPC with missing named weapons or armor.
            const requiresTwoPlayerSaves = !identity.admin && (
                (typeof challengeId === 'string' && challengeId.trim().length > 0)
                || (typeof clanWarChallengeId === 'string' && clanWarChallengeId.trim().length > 0)
                || (ranked === true && rankedKind === 'player')
                || requireWorldCoLocation === true
            );
            if (requiresTwoPlayerSaves && (!p1SaveRaw?.character || !p2SaveRaw?.character)) {
                return res.status(422).json({
                    error: 'One fighter\'s save could not be loaded. Retry the battle.',
                    errorCode: 'pvp-player-save-unavailable',
                });
            }
            // Ranked Format replaces personal gear with its neutral kit, so it
            // does not need personal forged-item registry reads.
            const rankedFormatActive = ranked === true && rankedKind === 'player';
            // Keep conditional recovery reads sequential. They are rare, and
            // doubling registry pressure cannot improve gear correctness.
            const p1SaveSettled = p1SaveRaw
                ? settleSaveRecord(p1SaveRaw, { battleLocked: p1Norm ? battleLocks.get(p1Norm) === true : false }).record
                : p1SaveRaw;
            const p2SaveSettled = p2SaveRaw
                ? settleSaveRecord(p2SaveRaw, { battleLocked: p2Norm ? battleLocks.get(p2Norm) === true : false }).record
                : p2SaveRaw;
            const p1Save = rankedFormatActive ? p1SaveSettled : await augmentSaveWithForgedDefs(p1SaveSettled);
            const p2Save = rankedFormatActive ? p2SaveSettled : await augmentSaveWithForgedDefs(p2SaveSettled);

            if (p1Save?.character) {
                finalP1Character = hydrateCharacterFromSave(p1Save.character as Record<string, unknown>, p1Character, p1Save, admin);
            } else if (identity.admin) {
                finalP1Character = hydrateNpcCharacter(p1Character);
            } else if (identity.name === p1Norm) {
                return res.status(400).json({ error: 'Your character save was not found on the server.' });
            } else {
                // Opponent has no save → NPC. Clamp client payload defensively.
                finalP1Character = hydrateNpcCharacter(p1Character);
            }

            if (p2Save?.character) {
                finalP2Character = hydrateCharacterFromSave(p2Save.character as Record<string, unknown>, p2Character, p2Save, admin);
            } else if (identity.admin) {
                finalP2Character = hydrateNpcCharacter(p2Character);
            } else if (identity.name === p2Norm) {
                return res.status(400).json({ error: 'Your character save was not found on the server.' });
            } else {
                finalP2Character = hydrateNpcCharacter(p2Character);
            }

            // Ranked Format (audit: ranked-combat-format): both ranked 1v1 and
            // ranked 2v2 equalize stats/gear so combat outcomes come down to
            // weapon choice + bloodline/jutsu, not who ground more or owns
            // better gear (api/pvp/_ranked-format.ts). Re-hydrating from a
            // projected save character reuses the exact same derivation
            // (armor factor, bloodline multiplier, item passives, vitals) as
            // every other fighter, just fed neutral inputs. Speculative on the
            // client-claimed `ranked`/`rankedKind` here is fine: the request
            // still 409s later if the server-minted match proof doesn't check
            // out, and a mis-projected in-memory object is simply discarded.
            // Each fighter's OWN save supplies their OWN weapon choice — never
            // the opponent's or the request body's.
            if (rankedFormatActive && p1Save?.character) {
                const p1SaveCharacter = projectRankedFormatCharacter(
                    p1Save.character as Record<string, unknown>,
                    resolveRankedFormatWeaponId((p1Save.character as Record<string, unknown>).rankedFormatWeaponId),
                );
                finalP1Character = sealRankedFormatCombatCharacter(hydrateCharacterFromSave(p1SaveCharacter, p1Character, p1Save, admin));
            }
            if (rankedFormatActive && p2Save?.character) {
                const p2SaveCharacter = projectRankedFormatCharacter(
                    p2Save.character as Record<string, unknown>,
                    resolveRankedFormatWeaponId((p2Save.character as Record<string, unknown>).rankedFormatWeaponId),
                );
                finalP2Character = sealRankedFormatCombatCharacter(hydrateCharacterFromSave(p2SaveCharacter, p2Character, p2Save, admin));
            }

            if (!rankedFormatActive) {
                const missingP1 = missingEquippedForgedItems(p1Save, finalP1Character);
                const missingP2 = missingEquippedForgedItems(p2Save, finalP2Character);
                if (missingP1.length || missingP2.length) {
                    console.error('[pvp/session] refusing incomplete named gear loadout',
                        safeLogValue(p1Name), safeLogValue(missingP1.join(',')),
                        safeLogValue(p2Name), safeLogValue(missingP2.join(',')));
                    return res.status(422).json({
                        error: 'Equipped named gear could not be loaded. Retry the battle; if this continues, contact support.',
                        errorCode: 'pvp-named-gear-unavailable',
                    });
                }
            }

            // Ranked has its own level-11 floor; sector raids retain the general
            // attackable floor of level 10. Both use authoritative save levels.
            // Read from the AUTHORITATIVE save level (not the online store, which
            // can momentarily race to level 0), so a directly-POSTed / pre-created
            // session can't bypass the attack.ts / ranked-queue gates. Consensual
            // spars (useCurrentVitals=false & not ranked) stay open to everyone;
            // admin sector-raid test overrides retain their existing behavior.
            for (const [slug, fighter] of [[p1Norm, finalP1Character], [p2Norm, finalP2Character]] as const) {
                const sector = onlineStore.get(slug)?.sector;
                if (sector === undefined || !strongholdLocation(slug, sector)) continue;
                const objective = await villageCampaignStronghold(String(fighter.village ?? ''), sector);
                if (objective && objective.objective.mode !== 'combat') return res.status(409).json({ error: `This war stronghold allows ${objective.objective.mode} battles only.` });
            }
            if (useCurrentVitals === true || ranked === true) {
                const p1Level = Number((finalP1Character.level as number) ?? 0);
                const p2Level = Number((finalP2Character.level as number) ?? 0);
                if (ranked === true && (!rankedLevelEligible(finalP1Character.level) || !rankedLevelEligible(finalP2Character.level))) {
                    return res.status(403).json({ error: RANKED_LEVEL_WARNING, errorCode: 'ranked-level-locked' });
                }
                if (!identity.admin && useCurrentVitals === true && (isBelowAttackableFloor(p1Level) || isBelowAttackableFloor(p2Level))) {
                    return res.status(403).json({
                        error: `Shinobi below level ${ATTACKABLE_MIN_LEVEL} are under newcomer protection and can't take part in sector raids yet.`,
                    });
                }
            }

            // Sector / guard fights bring current vitals — refuse to start
            // one with a 0-HP fighter so a dead attacker can't be created
            // via direct API calls (the client UI should already gate this,
            // this is the server-side belt). Spar / ranked / arena reset to
            // max anyway so they're unaffected.
            if (useCurrentVitals === true) {
                const p1Hp = Number((finalP1Character.hp as number) ?? 0);
                const p2Hp = Number((finalP2Character.hp as number) ?? 0);
                if (p1Hp <= 0) {
                    return res.status(400).json({ error: `${p1Name} is unconscious and cannot enter this fight.` });
                }
                if (p2Hp <= 0) {
                    return res.status(400).json({ error: `${p2Name} is unconscious and cannot enter this fight.` });
                }
                // F5 Field Recovery, enforced HERE for the same reason the
                // presence gate is: this endpoint is the real gate. The client
                // creates the session BEFORE /api/player/challenge or
                // /api/player/attack, so a shield read only in attack.ts is
                // bypassed by pre-creating the session, and the protection
                // evaporates against exactly the client it was written for.
                //
                // Only the DEFENDER (the fighter who is not the creator) is
                // protected — the same asymmetry attack.ts uses, where a shield
                // stops you being raided but never stops you raiding. Same 409
                // and retryAfterMs shape so the client renders it identically.
                if (!identity.admin) {
                    const nowMs = Date.now();
                    const defending: 'p1' | 'p2' | null =
                        identity.name === p1Norm ? 'p2' : identity.name === p2Norm ? 'p1' : null;
                    if (defending) {
                        const defender = defending === 'p1' ? finalP1Character : finalP2Character;
                        const defenderName = defending === 'p1' ? p1Name : p2Name;
                        const shieldedUntil = Math.floor(Number(defender.pvpShieldUntil ?? 0)) || 0;
                        if (shieldedUntil > nowMs) {
                            return res.status(409).json({
                                error: `${defenderName} is recovering from a recent defeat.`,
                                errorCode: PVP_OPPONENT_UNAVAILABLE,
                                retryAfterMs: shieldedUntil - nowMs,
                            });
                        }
                    }
                }
            }

            // Always replace this field: neither a saved/client combat stamp nor
            // an arena invitation may manufacture a wartime council bonus.
            finalP1Character.elderWarDefensePct = 0;
            finalP2Character.elderWarDefensePct = 0;
            if (useCurrentVitals === true && p1Save?.character && p2Save?.character) {
                const { elderWarDefensePct } = await import('../village/_elder-defense.js');
                const first = p1Save.character as Record<string, unknown>;
                const second = p2Save.character as Record<string, unknown>;
                const [p1Defense, p2Defense] = await Promise.all([
                    elderWarDefensePct(first, second.village), elderWarDefensePct(second, first.village),
                ]);
                finalP1Character.elderWarDefensePct = p1Defense;
                finalP2Character.elderWarDefensePct = p2Defense;
            }

            // ── Seal the defending guard's Town Defense bonus ────────────────
            // Only for continuous (sector / guard) fights, only for the DEFENDER
            // (the fighter who is NOT the session creator / attacker), and only
            // while that defender is actually in the Village Guard rotation — so
            // an attacker can neither grant the bonus to themselves nor deny it
            // to the guard. The value is recomputed from the guard's OWN save;
            // the move resolver applies it as a ≤5% damage reduction.
            let guardDefenderRole: 'p1' | 'p2' | null = null;
            if (!identity.admin && useCurrentVitals === true && !firstPactRoad) {
                const defenderRole: 'p1' | 'p2' | null =
                    identity.name === p1Norm ? 'p2' : identity.name === p2Norm ? 'p1' : null;
                if (defenderRole) {
                    const defenderNorm = defenderRole === 'p1' ? p1Norm : p2Norm;
                    const defenderSave = defenderRole === 'p1' ? p1Save : p2Save;
                    const onGuardDuty = defenderNorm ? await kv.get(`guard:${defenderNorm}`) : null;
                    if (onGuardDuty) {
                        guardDefenderRole = defenderRole;
                        const pct = townDefensePctFromSave(defenderSave?.character as Record<string, unknown> | undefined);
                        if (pct > 0) {
                            if (defenderRole === 'p1') finalP1Character.guardDefensePct = pct;
                            else finalP2Character.guardDefensePct = pct;
                        }
                    }
                }
            }

            const clanWarRequested = typeof clanWarId === 'string' || typeof clanWarChallengeId === 'string';
            const clanWarReservation = !identity.admin && typeof clanWarId === 'string' && typeof clanWarChallengeId === 'string'
                ? await reserveClanWarPvpSession({
                    warId: clanWarId,
                    challengeId: clanWarChallengeId,
                    creator: identity.name,
                    p1: p1Norm,
                    p2: p2Norm,
                    battleId,
                })
                : null;
            if (clanWarRequested && !clanWarReservation) {
                return res.status(409).json({ error: 'That accepted clan-war challenge cannot authorize this PvP session.' });
            }
            if (clanWarReservation && !clanWarReservation.owned) {
                const existingRow = await kv.get<unknown>(`pvp:${clanWarReservation.battleId}`);
                // A rolled-back publication is not an inconsistent canonical
                // battle — it is no battle at all. Republish instead of 409ing.
                const existing = pvpSessionPublicationTombstoneFor(existingRow, clanWarReservation.battleId)
                    ? null
                    : existingRow as PvpSession | null;
                if (existing) {
                    if (!matchesClanWarPvpSession(existing, clanWarReservation)) {
                        return res.status(409).json({ error: 'The canonical Clan War battle authority is inconsistent.' });
                    }
                    return res.status(200).json({
                        battleId: existing.battleId,
                        session: existing,
                        rewardAuthorized: !!existing.rewardAuthority,
                        canonicalResume: true,
                    });
                }
                return res.status(409).json({ error: 'The clan-war battle is still being created. Retry in a moment.' });
            }

            // True 50/50 coin flip — going first is a meaningful turn-based
            // advantage and previously the attacker (always p1) won by default.
            // Now both sides have an equal shot at the opening move; the
            // prefight overlay's "X goes first!" reveal matches the server roll.
            // Use crypto.randomBytes for the coin flip — Math.random() is
            // V8-seeded and at session-creation rates could in principle be
            // biased/predicted via timing correlation.
            const firstActor: 'p1' | 'p2' = (randomBytes(1)[0] & 1) === 0 ? 'p1' : 'p2';
            const firstActorName = firstActor === 'p1' ? p1Name : p2Name;

            // ── Ranked snapshot (audit #7 / Stage 3; gated by audit #10) ──────
            // When the match is honored as ranked, record each fighter's
            // pre-match Elo read from their SAVE (authoritative), keyed to the
            // ladder. claim-rewards reads these back + the server winner to
            // compute and durably credit the rating change — the client can no
            // longer compute or self-apply the delta. NPC fighters (no save)
            // default to 1000, matching the client's `?? 1000`.
            //
            // #10: `ranked` from the body is only a client CLAIM. Require a
            // server-minted match token (from the ranked queue, sealed to THESE
            // two fighters on THIS ladder) and consume it single-use before
            // honoring it. No token → record the session as CASUAL (no stamp); the
            // battle still runs, and the RATINGS, WINNER and MAGNITUDE stay
            // server-authoritative regardless. Admins keep their override (test
            // fights never queue, so they'd have no token).
            let rankedStamp: Pick<PvpSession,
                'ranked' | 'rankedKind' | 'p1Rating' | 'p2Rating'
                | 'rankedMatchId' | 'rankedSeasonId' | 'rankedSeasonEpoch'> = {};
            let playerRankedAdmissionAuthority: PlayerRankedAdmission | null = null;
            let petRankedProofPending = false;
            if (ranked === true && (rankedKind === 'player' || rankedKind === 'pet')) {
                if (rankedKind === 'player') {
                    if (typeof rankedMatchId !== 'string'
                        || !Number.isSafeInteger(rankedSeasonId)
                        || Number(rankedSeasonId) <= 0
                        || !Number.isSafeInteger(rankedSeasonEpoch)
                        || Number(rankedSeasonEpoch) <= 0) {
                        return res.status(409).json({ error: 'A current server-ranked match proof is required.' });
                    }
                    const prior = await getPlayerRankedAdmission(kv, rankedMatchId);
                    const pair = [p1Norm, p2Norm].sort();
                    if (prior?.phase === 'active'
                        && prior.a === pair[0]
                        && prior.b === pair[1]
                        && prior.seasonId === rankedSeasonId
                        && prior.seasonEpoch === rankedSeasonEpoch
                        && prior.battleId) {
                        const existingRaw = await kv.get<unknown>(`pvp:${prior.battleId}`);
                        if (playerRankedOrphanTombstoneMatchesAdmission(existingRaw, prior)
                            || parsePlayerRankedSessionCloseTombstone(existingRaw)?.battleId === prior.battleId) {
                            throw new Error('player-ranked-session-cancelled');
                        }
                        const priorSession = existingRaw as PvpSession | null;
                        if (priorSession) {
                            if (!playerRankedSessionMatchesAdmission(priorSession, prior)) {
                                throw new Error('player-ranked-session-authority-conflict');
                            }
                            const existing = await confirmRankedPublication(priorSession);
                            if (!existing) {
                                if (!identity.admin) await clearPvpPendingSessionPointer(kv, identity.name, priorSession.battleId, priorSession.createdAt);
                                return res.status(409).json({ error: 'This ranked match ended as a no-contest.', errorCode: PVP_RANKED_NO_CONTEST });
                            }
                            if (!identity.admin) {
                                const pointer = await loadPvpPendingSessionPointer(kv, identity.name);
                                if (pointer?.phase === 'reserving' && pointer.battleId === existing.battleId
                                    && pointer.createdAt === existing.createdAt && pointer.createRequestFingerprint === existing.createRequestFingerprint) {
                                    await activatePvpPendingSessionPointer(kv, identity.name, existing.battleId, existing.createdAt, existing.createRequestFingerprint);
                                }
                            }
                            return res.status(200).json({
                                battleId: existing.battleId,
                                session: existing,
                                rewardAuthorized: !!existing.rewardAuthority,
                                resumed: true,
                            });
                        }
                        // Crash after admission activation but before session
                        // publication: rebuild the same battle capability. Do
                        // not heartbeat the gate before the session NX CAS;
                        // orphan cleanup must serialize on the session key
                        // first, otherwise a fresh active row can be stranded
                        // behind its own cancellation tombstone.
                        battleId = prior.battleId;
                        playerRankedAdmissionAuthority = prior;
                        rankedStamp = {
                            ranked: true,
                            rankedKind: 'player',
                            p1Rating: p1Norm === prior.a ? prior.aRating : prior.bRating,
                            p2Rating: p2Norm === prior.a ? prior.aRating : prior.bRating,
                            rankedMatchId: prior.matchId,
                            rankedSeasonId: prior.seasonId,
                            rankedSeasonEpoch: prior.seasonEpoch,
                        };
                    } else {
                        if (!playerRankedV2AdmissionsEnabled()) {
                            return res.status(503).json({ error: PLAYER_RANKED_V2_DISABLED_MESSAGE });
                        }
                        const proof = await provePlayerRankedMatchToken({
                            a: p1Norm,
                            b: p2Norm,
                            matchId: rankedMatchId,
                        });
                        if (!proof) {
                            return res.status(409).json({ error: 'That ranked proof is invalid, stale, or from another season.' });
                        }
                        if (proof.token.seasonId !== rankedSeasonId
                            || proof.token.seasonEpoch !== rankedSeasonEpoch) {
                            return res.status(409).json({ error: 'That ranked proof is invalid, stale, or from another season.' });
                        }
                        // A knockout may land between pairing and the first launch.
                        // Check saved health before activation, without blocking
                        // recovery of an already active session above.
                        if (isIncapacitated(p1SaveRaw?.character) || isIncapacitated(p2SaveRaw?.character)) {
                            return res.status(409).json({
                                error: 'Both fighters must recover before this ranked match can start.',
                                errorCode: PVP_OPPONENT_UNAVAILABLE,
                            });
                        }
                        const active = await activatePlayerRankedAdmission(kv, proof.token.matchId, battleId, Date.now());
                        playerRankedAdmissionAuthority = active;
                        rankedStamp = {
                            ranked: true,
                            rankedKind: 'player',
                            p1Rating: p1Norm === active.a ? active.aRating : active.bRating,
                            p2Rating: p2Norm === active.a ? active.aRating : active.bRating,
                            rankedMatchId: active.matchId,
                            rankedSeasonId: active.seasonId,
                            rankedSeasonEpoch: active.seasonEpoch,
                        };
                    }
                } else {
                    // The legacy pet-ranked route is retired and nothing mints its
                    // proof any more, so this always refuses with 409. That is the
                    // intended fail-closed state: do not remove this check without
                    // replacing it, or an unproven ranked start would run as ordinary PvP.
                    const proven = await proveRankedMatchTokenForBattle(
                        p1Norm,
                        p2Norm,
                        'pet',
                        battleId,
                    );
                    if (!proven) {
                        return res.status(409).json({ error: 'A current server-ranked match proof is required.' });
                    }
                    petRankedProofPending = true;
                    const ratingOf = (save: Record<string, unknown> | null): number => {
                        const c = (save?.character ?? null) as Record<string, unknown> | null;
                        const r = Number(c?.petRankedRating);
                        return Number.isFinite(r) ? r : 1000;
                    };
                    rankedStamp = {
                        ranked: true,
                        rankedKind: 'pet',
                        p1Rating: ratingOf(p1Save),
                        p2Rating: ratingOf(p2Save),
                    };
                }
            }

            // Bind a normal challenge exactly once. The responder creates the
            // session; the durable challenge record proves both identity and
            // consent. This reservation is also what later authorizes the
            // accepted notice sent back to the challenger.
            const challengeReservation = !identity.admin && typeof challengeId === 'string'
                ? await reserveChallengeForPvpSession({
                    challengeId,
                    creator: identity.name,
                    p1: p1Norm,
                    p2: p2Norm,
                    mode: undefined,
                    battleId,
                })
                : null;

            // A world attack gets authority only from live server presence:
            // both real fighters must be co-located in the claimed non-village
            // sector, and the continuous-vitals/co-location flags must be set.
            // Merely naming two real saves is never enough.
            const p1Presence = onlineStore.get(p1Norm);
            const p2Presence = onlineStore.get(p2Norm);
            const claimedRewardSector = Math.floor(Number(rewardSector));
            let sessionCreatedAt = Date.now();
            if (stableBattleIdRequested && creatorRole) {
                const priorPointer = await loadPvpPendingSessionPointer(kv, identity.admin ? '' : identity.name);
                const expectedFingerprint = createRequestFingerprintFor(battleId);
                if (priorPointer?.battleId === battleId
                    && priorPointer.role === creatorRole
                    && priorPointer.phase === 'reserving'
                    && pvpPendingReservationIsFresh(priorPointer)
                    && priorPointer.createRequestFingerprint === expectedFingerprint) {
                    const existingRow = await kv.get<unknown>(`pvp:${battleId}`);
                    if (existingRow === null) sessionCreatedAt = priorPointer.createdAt;
                }
            }
            const roadAttackVerified = firstPactRoad && useCurrentVitals === true && !!p1Save?.character && !!p2Save?.character
                && journeyChallengeLocation(p1Norm,p2Norm)==='allowed';
            if(firstPactRoad && !roadAttackVerified)return res.status(409).json({error:'Meet on the same First Pact road first.',errorCode:PVP_OPPONENT_UNAVAILABLE});
            let worldAttackVerified = !firstPactRoad &&
                useCurrentVitals === true
                && requireWorldCoLocation === true
                && !!p1Save?.character
                && !!p2Save?.character
                && Number.isFinite(claimedRewardSector)
                && claimedRewardSector > 0
                && p1Presence?.sector === claimedRewardSector
                && p2Presence?.sector === claimedRewardSector;
            let worldTerritoryEvidence: PvpSession['worldTerritoryEvidence'];
            if (worldAttackVerified) {
                try {
                    const worldActorName = identity.admin ? '' : identity.name;
                    const attackerSave = worldActorName === p1Norm ? p1Save : p2Save;
                    const attackerChar = attackerSave?.character as Record<string, unknown>;
                    const attackerClan = String(attackerChar?.clan ?? '').trim();
                    const attackerVillage = String(attackerChar?.village ?? '').trim();
                    const territory = await kv.get<Record<string, unknown>>(`world:territory:${claimedRewardSector}`);
                    const ownerClan = String(territory?.ownerClan ?? '').trim();
                    const ownerVillage = String(territory?.ownerVillage ?? '').trim();
                    const controls = (!!ownerClan && ownerClan === attackerClan)
                        || (!!ownerVillage && ownerVillage === attackerVillage);
                    const guards = Array.isArray(territory?.guards)
                        ? territory!.guards!.map((guard) => safeName(String(guard))).filter(Boolean).slice(0, 20)
                        : [];
                    let raidDamage = 0;
                    if (ownerClan && !controls) {
                        const hush = new Set((await readVillageHush(ownerVillage)).members.map(safeName));
                        const hushCount = guards.filter((guard) => hush.has(guard)).length;
                        raidDamage = hushCount > 0
                            ? Math.max(50, 250 - hushCount * 50)
                            : guards.length > 0 ? 150 : 250;
                    }
                    worldTerritoryEvidence = {
                        version: 1,
                        sector: claimedRewardSector,
                        ownerClan,
                        ownerVillage,
                        raidDamage,
                        observedAt: sessionCreatedAt,
                    };
                } catch (error) {
                    console.error('[pvp/session] world territory evidence unavailable', error);
                    worldAttackVerified = false;
                }
            }

            const rewardAuthority: PvpSession['rewardAuthority'] = identity.admin
                ? 'admin'
                : rankedStamp.ranked === true
                    ? 'ranked'
                    : clanWarReservation
                        ? 'clan-war'
                    : challengeReservation
                        ? 'challenge'
                        : roadAttackVerified ? 'road' : worldAttackVerified
                            ? 'world'
                            : undefined;
            const worldAttacker = rewardAuthority === 'world' && !identity.admin
                ? identity.name === p1Norm
                    ? {
                        side: 'p1' as const,
                        name: p1Norm,
                        village: String((p1Save?.character as Record<string, unknown>)?.village ?? '').trim(),
                        clan: String((p1Save?.character as Record<string, unknown>)?.clan ?? '').trim(),
                    }
                    : identity.name === p2Norm
                        ? {
                            side: 'p2' as const,
                            name: p2Norm,
                            village: String((p2Save?.character as Record<string, unknown>)?.village ?? '').trim(),
                            clan: String((p2Save?.character as Record<string, unknown>)?.clan ?? '').trim(),
                        }
                        : null
                : null;

            // ── Base-reward stamp (audit #7 / Stage 3 Phase 3; #1A hardening) ─
            // Opt this session into server crediting of the winner's base ryo +
            // XP. Two client-trusted holes are closed here:
            //
            //   1. baseRewards is honored ONLY when BOTH fighters resolve to
            //      authoritative SAVES (real players), or the creator is admin. A
            //      fabricated no-save NPC opponent — the "mint ryo vs a bot you
            //      invented" exploit — no longer opts a session into base rewards.
            //      Every legitimate base-reward flow is player-vs-real-player
            //      (challenge accept, sector raid vs a real defender); save-less
            //      AI guards take a separate (raidAi) client path that never sets
            //      baseRewards here. claim-rewards re-checks the loser's save at
            //      settlement, so this is not the only enforcement point.
            //   2. rewardSector's only reward effect is the Death's Gate (sector
            //      99) 2× multiplier, and the sector is unverifiable from the
            //      request — so a non-admin client CANNOT self-assign 99 for the
            //      2×: a claimed 99 is neutralized to 0 for reward purposes. (The
            //      home-terrain buff above reads the RAW body sector and is
            //      separately gated on server-verified territory ownership, so it
            //      is unaffected.) Admins keep the full value for test fights.
            //
            // Fail-closed and NOT silent: a base-reward request whose opponent
            // has no save runs the fight but grants no base rewards, and logs a
            // clear marker. See docs/auth-and-anti-cheat-patterns.md.
            // Death's Gate (sector 99) 2× is verified from PRESENCE, not the
            // client body: BOTH fighters must be reported at sector 99. The
            // attacker controls only their own presence, so the OPPONENT being
            // at 99 (which they cannot fake) is what actually gates the bonus —
            // it applies only when the opponent is genuinely at Death's Gate.
            const deathsGateVerified =
                onlineStore.get(p1Norm)?.sector === DEATHS_GATE_SECTOR
                && onlineStore.get(p2Norm)?.sector === DEATHS_GATE_SECTOR;
            // Consent to a standard player challenge proves the duel is real,
            // but it is still a no-reward spar. Generic progression is enabled
            // only by a purpose-built server receipt (ranked/world/Clan War) or
            // an explicit admin test session.
            const progressionAuthority = identity.admin
                || !!challengeReservation?.villageWarObjective
                || rankedStamp.ranked === true
                || !!clanWarReservation
                || worldAttackVerified || roadAttackVerified;
            const { stamp: baseRewardStamp, denied: baseRewardDeniedBySave } = sealBaseRewardStamp({
                baseRewards: baseRewards === true && progressionAuthority,
                rewardSector: roadAttackVerified ? 0 : rewardSector,
                isAdmin: identity.admin,
                p1HasSave: !!p1Save?.character,
                p2HasSave: !!p2Save?.character,
                deathsGateVerified,
                deathsGateStrongholdVerified: worldAttackVerified
                    && !!strongholdLocation(p1Norm, DEATHS_GATE_SECTOR)
                    && !!strongholdLocation(p2Norm, DEATHS_GATE_SECTOR),
            });
            const baseRewardDenied = baseRewards === true && (!progressionAuthority || baseRewardDeniedBySave);
            if (baseRewardDenied) {
                const creatorName = identity.admin ? 'admin' : identity.name;
                console.warn(
                    `[pvp/session] base-reward request denied — no progression authority or authoritative opponent save `
                    + `(creator=${creatorName}, p1=${p1Norm || '∅'}, p2=${p2Norm || '∅'}). `
                    + `Fight runs WITHOUT base rewards.`,
                );
            }

            // Ranked fights are fought on NEUTRAL ground. A session creator could
            // otherwise seal a biome/weather that boosts their own school/element
            // (+10% terrain dmg per matching cast, plus a weather edge) for the whole
            // ranked match — a persistent ladder advantage that bypasses the
            // element-of-the-day fairness goal. Mirror the client's ranked-neutral
            // rule (shinobij.client/src/lib/pvp-session.ts) on the server so a
            // tampered client holding a valid match token can't pick favorable
            // terrain. Casual fights keep the client-chosen environment.
            const isRankedSession = rankedStamp.ranked === true;
            // On a WILD SECTOR the biome is a fact the server already holds
            // (shared/sector-geo, the same table the world map paints from), so it
            // is derived here rather than read from the body. The body's biome
            // decides two damage terms — terrainMultiplier's +10% to the matching
            // school, and which rotation table the sky is drawn from — so trusting
            // it let a tampered client pick its own ground while fighting on
            // someone else's. An honest client sends this exact value, so nothing
            // changes for real play; only the lie is refused.
            //
            // Non-sector casual fights (no wild rewardSector — arena, challenges,
            // story backdrops) have no ground truth to appeal to and deliberately
            // keep the client-chosen environment, as before. Ranked stays neutral.
            const rewardSectorNum = roadAttackVerified ? 0 : Math.floor(Number(rewardSector));
            const sealedBiome = sealedSessionBiome(rewardSectorNum, biome, isRankedSession);
            let sealedWeatherPos = isRankedSession ? '' : normalizeElement(weatherPositiveElement);
            let sealedWeatherNeg = isRankedSession ? '' : normalizeElement(weatherNegativeElement);

            // Home-terrain buff (PvE↔PvP parity). On a CASUAL sector fight, members
            // of the clan that OWNS the reward sector get +10% to the leader-chosen
            // offense type. Derived server-side from the authoritative territory
            // record + each fighter's SAVED clan (never the client body) and sealed
            // onto the fighter as `homeTerrainType` so move.ts can apply it. Ranked
            // stays neutral. Mirrors the client PvE territoryDamageMultiplier.
            let p1HomeTerrain = '';
            let p2HomeTerrain = '';
            if (!isRankedSession) {
                const secNum = rewardSectorNum;
                if (Number.isFinite(secNum) && secNum > 0) {
                    let territory: Record<string, unknown> | null = null;
                    try {
                        territory = await kv.get<Record<string, unknown>>(`world:territory:${secNum}`);
                    } catch { territory = null; /* read failed — schedule still applies, no home buff */ }
                    // World-sector weather is SERVER-derived rather than taken from
                    // the body: the same shared function the client renders from
                    // (shared/sector-weather: biome + sector + weather window, clan
                    // override first), fed the server's own clock. The SECTOR and the
                    // WINDOW are therefore beyond a tampered client's reach, so it
                    // cannot wait for or claim a favourable forecast.
                    //
                    // The biome is not open to it either: on a wild sector or Death's Gate
                    // `sealedBiome` is sectorBiomeOf(rewardSector), not the body (see
                    // where it is derived above), so the rotation table this draw
                    // comes from is the real ground's table.
                    //
                    // The sky is sealed HERE, at session creation, and does not follow
                    // the schedule mid-fight — a window turning under a live fight must
                    // not move the damage terms both sides agreed to. Non-sector casual
                    // fights (no sector reward) keep the client-chosen environment.
                    if (isWildSector(secNum) || secNum === 99) {
                        const weather = resolveSectorWeather(sealedBiome, secNum, Date.now(), territory);
                        const elements = sectorWeatherElements(weather);
                        sealedWeatherPos = normalizeElement(elements.positiveElement);
                        sealedWeatherNeg = normalizeElement(elements.negativeElement);
                    } else if (coastBiomeOf(secNum)) {
                        // The coast has the same weather, drawn from the same schedule with its own
                        // ground. The sky a holding clan has FIXED over its sector is a modifier that
                        // clan picked for its own element, so it is sealed only for a world fight the
                        // server has proved is on that sector; a fight that only names the sector gets
                        // the scheduled sky everyone there has (api/_sector-weather-seal.ts).
                        const sky = await sealedSectorWeather(secNum, Date.now(), { stamped: worldAttackVerified && claimedRewardSector === secNum });
                        sealedWeatherPos = normalizeElement(sky.weatherPositiveElement);
                        sealedWeatherNeg = normalizeElement(sky.weatherNegativeElement);
                    }
                    try {
                        const ownerClan = String(territory?.ownerClan ?? '').trim();
                        const buffType = ownerClan ? terrainBuffStatToJutsuType(territory?.terrainBuffStat) : '';
                        if (ownerClan && buffType && !territoryRewardsSuspended(territory ?? {}, Date.now())) {
                            const clanOf = (save: Record<string, unknown> | null) =>
                                String(((save?.character ?? null) as Record<string, unknown> | null)?.clan ?? '').trim();
                            if (clanOf(p1Save) === ownerClan) p1HomeTerrain = buffType;
                            if (clanOf(p2Save) === ownerClan) p2HomeTerrain = buffType;
                        }
                    } catch { /* territory read failed — grant no buff (fail-safe; never blocks the fight) */ }
                    // Clans hold land on the Unmapped Coast now (api/_home-clan-territory.ts), so the
                    // same buff is read from the coast claim there: the school the holding clan's
                    // officers chose, for members of that clan, on that sector. Null for any other
                    // sector, for unheld ground, and for a holder that has chosen no school.
                    //
                    // `secNum` is the request's own word for where the fight is. That is not enough
                    // here: a member could name their clan's sector from anywhere, in a clan-war
                    // duel or an accepted challenge, and be handed +10%. So the coast school is
                    // sealed only for a world fight the server has proved: both fighters' live
                    // presence in that sector (worldAttackVerified, above).
                    try {
                        const coast = worldAttackVerified && claimedRewardSector === secNum ? await coastHomeSchool(secNum) : null;
                        if (coast) {
                            const clanSlugOf = (save: Record<string, unknown> | null) =>
                                clanBareSlug(String(((save?.character ?? null) as Record<string, unknown> | null)?.clan ?? ''));
                            if (clanSlugOf(p1Save) === coast.clanSlug) p1HomeTerrain = coast.school;
                            if (clanSlugOf(p2Save) === coast.clanSlug) p2HomeTerrain = coast.school;
                        }
                    } catch { /* claim read failed: no buff, and the fight still starts */ }
                }
            }

            const playerRankedV2 = rankedStamp.rankedKind === 'player'
                && typeof rankedStamp.rankedMatchId === 'string';
            const realFighters = { p1: !!p1Save?.character, p2: !!p2Save?.character };
            const humanPvp = realFighters.p1 && realFighters.p2;
            if (humanPvp) {
                finalP1Character = normalizeHumanPvpLoadout(finalP1Character);
                finalP2Character = normalizeHumanPvpLoadout(finalP2Character);
            }
            let warRoleEvidence: SealedWarRoleEvidence | undefined;
            if (rewardAuthority && !roadAttackVerified && realFighters.p1 && realFighters.p2) {
                const p1Village = String((p1Save?.character as Record<string, unknown>)?.village ?? '').trim();
                const p2Village = String((p2Save?.character as Record<string, unknown>)?.village ?? '').trim();
                if (p1Village && p2Village) {
                    const [p1Role, p2Role] = await Promise.all([
                        sectorWarRoleOf(p1Norm, p1Village),
                        sectorWarRoleOf(p2Norm, p2Village),
                    ]);
                    warRoleEvidence = {
                        version: 1,
                        sealedAt: sessionCreatedAt,
                        p1: { village: p1Village, role: { ...p1Role } },
                        p2: { village: p2Village, role: { ...p2Role } },
                    };
                }
            }
            const p1SealedCharges = sealItemCharges(
                finalP1Character,
                (p1Save?.character as Record<string, unknown>) ?? null,
            );
            const p2SealedCharges = sealItemCharges(
                finalP2Character,
                (p2Save?.character as Record<string, unknown>) ?? null,
            );
            const spawns = combatSpawnPositions(randomUUID(), { mirrored: true });
            const session: PvpSession = {
                ...(rewardAuthority==='road' ? {firstPactRoad:true} : {}),
                ...(rewardAuthority === 'world' ? { villageWarEspionage: (await Promise.all([
                    sealEspionageBattleEvidence(safeName(p1Name), String(finalP2Character.village ?? ''), safeName(p2Name)),
                    sealEspionageBattleEvidence(safeName(p2Name), String(finalP1Character.village ?? ''), safeName(p1Name)),
                ])).filter((e): e is EspionageBattleEvidence => !!e) } : {}),
                battleId,
                createRequestFingerprint: createRequestFingerprintFor(battleId),
                stateRevision: INITIAL_PVP_STATE_REVISION,
                p1: makePvpFighter(p1HomeTerrain ? { ...finalP1Character, homeTerrainType: p1HomeTerrain } : finalP1Character, spawns.allies[0]!, useCurrentVitals === true, humanPvp),
                p2: makePvpFighter(p2HomeTerrain ? { ...finalP2Character, homeTerrainType: p2HomeTerrain } : finalP2Character, spawns.enemies[0]!, useCurrentVitals === true, humanPvp),
                round: 1,
                activePlayer: firstActor,
                roundOpener: firstActor,
                ap: { p1: 100, p2: 100 },
                actionsThisTurn: 0,
                cooldowns: { p1: {}, p2: {} },
                log: [`⚔️ ${p1Name} vs ${p2Name}. Battle begins! 🪙 ${firstActorName} wins the coin flip and goes first.`],
                status: 'active',
                winner: null,
                // The same decision makePvpFighter just used to hydrate both
                // fighters, sealed so terminal settlement can write the vitals
                // back without re-deriving it from a request that is long gone.
                continuousVitals: useCurrentVitals === true,
                ...(rewardAuthority ? { rewardAuthority } : {}),
                ...(progressionAuthority ? { progressionAuthorityVersion: 1 as const } : {}),
                ...(worldAttacker ? { worldAttacker } : {}),
                ...(rewardAuthority === 'world' && worldTerritoryEvidence ? { worldTerritoryEvidence } : {}),
                ...(warRoleEvidence ? { warRoleEvidence } : {}),
                ...(challengeReservation ? { challengeId: challengeReservation.id } : {}),
                ...(challengeReservation?.villageWarObjective ? { villageWarObjective: challengeReservation.villageWarObjective } : {}),
                ...(challengeReservation?.kageDuelAuthority
                    ? { kageDuelAuthority: challengeReservation.kageDuelAuthority }
                    : {}),
                ...(clanWarReservation ? {
                    clanWarId: clanWarReservation.warId,
                    clanWarChallengeId: clanWarReservation.challengeId,
                } : {}),
                // A player-ranked admission is proof that both named players
                // opted into this exact queue match. Unlike a challenge, it
                // needs no second browser-side accept/join round trip before
                // combat can start. Seating both sides here keeps a matched
                // pair from being frozen if one client's recovery handshake is
                // delayed while it changes screens.
                joined: playerRankedV2 || !!challengeReservation?.villageWarObjective
                    ? { p1: true, p2: true }
                    : {
                        p1: identity.admin || identity.name === p1Norm,
                        p2: identity.admin || identity.name === p2Norm,
                    },
                createdAt: sessionCreatedAt,
                lastMoveAt: sessionCreatedAt,
                ...(playerRankedV2 ? {
                    // Match the second-seat path in move.ts: the client shows
                    // the opening coin-flip countdown, then the active player
                    // receives the full server-authoritative turn window.
                    turnStartedAt: sessionCreatedAt + PVP_PREFIGHT_COUNTDOWN_MS,
                } : {}),
                // Snapshot environment so /api/pvp/move can't be tricked into
                // applying a different biome / weather mid-fight.
                biome: sealedBiome,
                weatherPositiveElement: sealedWeatherPos,
                weatherNegativeElement: sealedWeatherNeg,
                // Casual PvP (v2): a real fighter's consumables and throwables
                // are sealed from their save at create, the same as an NPC's,
                // and deducted at settlement. Inventory is still mutable outside
                // the battle, so settlement forgives a shortfall instead of
                // holding the claim hostage — the worst case is one un-charged
                // consumable, never a wedged victory. Player-ranked V2 below
                // re-pins both budgets to zero.
                itemCharges: { p1: p1SealedCharges, p2: p2SealedCharges },
                itemsUsed: { p1: {}, p2: {} },
                pvpConsumableAuthorityVersion: 2,
                pvpCompletionAuthorityVersion: 1,
                vanguardRewardAuthorityVersion: 2,
                // Which sides are real players (see the type). Sealed here so
                // claim-rewards can settle BOTH fighters' consumables from either
                // claim without ever touching a same-named NPC's "save".
                realFighters,
                ...rankedStamp,
                ...baseRewardStamp,
                duelGround:await withDuelWitnesses(sealDuelGround(rewardAuthority==='world'&&worldAttackVerified,claimedRewardSector,p1Presence,p2Presence,sessionCreatedAt),Date.now()),
                ...(playerRankedV2 ? {
                    // Do not restore either legacy payout bit. A d76a claim
                    // worker sees a verified but non-paying session; upgraded
                    // journal recovery remains the only Elo authority.
                    ranked: false,
                    baseRewards: false,
                    playerRankedAuthorityVersion: PLAYER_RANKED_SESSION_AUTHORITY_VERSION,
                    rankedFormatVersion: 1,
                    // Ranked Format's neutral kunai/pill/smoke-bomb/potion kit
                    // is sealed at a FIXED per-battle charge count, never from
                    // either player's real owned inventory — so there is
                    // nothing here to double-spend, unlike the old real-gear
                    // ranked loadout this replaced (which had to pin charges
                    // to zero for exactly that reason).
                    itemCharges: {
                        p1: sealRankedFormatItemCharges(),
                        p2: sealRankedFormatItemCharges(),
                    },
                    itemsUsed: { p1: {}, p2: {} },
                } : {}),
            };

            // Reserve only the authenticated creator's recovery slot before the
            // session row becomes visible. A non-ranked opponent is not indexed
            // by an unsolicited create; their own authenticated join reserves
            // their slot. A ranked queue opponent is already seated by the
            // admission, but still activates that recovery pointer on landing.
            const creatorPointer = creatorRole
                ? pendingPointerForSessionRole(session, creatorRole, 'reserving')
                : null;
            let creatorPointerCreated = false;
            let creatorReservation = creatorPointer;
            if (creatorPointer) {
                try {
                    const admission = await withWorldBossPvpLock([p1Norm ?? '', p2Norm ?? ''], () =>
                        publishPvpPendingSessionPointer(kv, creatorPointer));
                    if (!admission.ok) {
                        if (challengeReservation) await releaseChallengePvpReservation(challengeReservation.id, battleId).catch(() => undefined);
                        if (clanWarReservation) await releaseClanWarPvpReservation(clanWarReservation);
                        return res.status(admission.block.status).json({ error: admission.block.error, errorCode: PVP_OPPONENT_UNAVAILABLE });
                    }
                    const reservation = admission.value;
                    creatorPointerCreated = reservation.created;
                    creatorReservation = reservation.pointer;
                } catch (error) {
                    if (!(error instanceof Error) || !error.message.startsWith('pvp-pending-session-conflict:')) {
                        throw error;
                    }
                    const current = await loadPvpPendingSessionPointer(kv, creatorPointer.playerName);
                    const currentRaw = current
                        ? await kv.get<unknown>(`pvp:${current.battleId}`)
                        : null;
                    const currentSession = current && currentRaw && !pvpSessionHasRankedCloseFence(currentRaw)
                        ? currentRaw as PvpSession
                        : current
                            ? await loadPvpRewardRecoverySnapshot(kv, current.battleId)
                            : null;
                    let stale = !current;
                    if (current && !currentSession) stale = !pvpPendingReservationIsFresh(current);
                    if (current && currentSession) stale = !pendingPointerMatchesSession(current, currentSession);
                    if (!stale && currentSession?.status === 'done') {
                        if (isCancelledUnstartedPvpDuel(currentSession)) {
                            await ensurePvpTerminalRecoveryPublication(kv, currentSession.battleId, currentSession);
                            stale = true;
                        } else if (!currentSession.winner) {
                            stale = true;
                        } else {
                            const receipt = await kv.get<unknown>(
                                `pvp:rewarded:${current!.playerName}:${current!.battleId}`,
                            );
                            stale = pvpRewardCompletionStatus(receipt) === 'completed';
                        }
                    }
                    if (stale && current) {
                        await clearPvpPendingSessionPointer(
                            kv,
                            current.playerName,
                            current.battleId,
                            current.createdAt,
                            current.role,
                        );
                        const reservation = await publishPvpPendingSessionPointer(kv, creatorPointer);
                        creatorPointerCreated = reservation.created;
                        creatorReservation = reservation.pointer;
                    } else {
                        if (challengeReservation) {
                            await releaseChallengePvpReservation(challengeReservation.id, battleId).catch(() => undefined);
                        }
                        if (clanWarReservation) {
                            await releaseClanWarPvpReservation(clanWarReservation);
                        }
                        return res.status(409).json({
                            error: 'Finish the pending PvP battle settlement before starting another battle.',
                            ...(current ? { battleId: current.battleId, role: current.role } : {}),
                        });
                    }
                }
            }

            // Reserve the recovery slot before consuming the one-shot pet
            // admission. Consumption is bound to this stable battle id, so an
            // ambiguous response retries instead of burning a fresh proof.
            if (petRankedProofPending) {
                const consumed = await consumeRankedMatchTokenForBattle(
                    p1Norm,
                    p2Norm,
                    'pet',
                    battleId,
                );
                if (!consumed) {
                    if (creatorPointer) {
                        await clearPvpPendingSessionPointer(
                            kv,
                            creatorPointer.playerName,
                            creatorPointer.battleId,
                            creatorPointer.createdAt,
                            creatorPointer.role,
                        );
                    }
                    if (challengeReservation) {
                        await releaseChallengePvpReservation(challengeReservation.id, battleId).catch(() => undefined);
                    }
                    if (clanWarReservation) {
                        await releaseClanWarPvpReservation(clanWarReservation);
                    }
                    return res.status(409).json({ error: 'That pet-ranked proof was already bound to another battle.' });
                }
            }

            // A Cinderhold NPC in either seat (Push 2): seal whether the server
            // plays it and whether this fight pays, as the last step before the
            // row is visible, so every refusal above costs the player nothing.
            // Sealing spends a paid slot and registers the duel for the driver
            // (api/_npc-duel.ts); a retry of this battle gets the same answer.
            let npcDuel: NpcDuelStamp | null = null;
            try {
                npcDuel = await sealNpcDuel(session, { sessionsEnabled: playerSessionsEnabled() });
            } catch (error) {
                // Refused before the row exists: release what this create holds,
                // as the refusals above do, so the player can attack again.
                if (creatorPointerCreated && creatorPointer) {
                    await clearPvpPendingSessionPointer(kv, creatorPointer.playerName, creatorPointer.battleId,
                        creatorPointer.createdAt, creatorPointer.role).catch(() => undefined);
                }
                if (challengeReservation) {
                    await releaseChallengePvpReservation(challengeReservation.id, battleId).catch(() => undefined);
                }
                if (clanWarReservation) await releaseClanWarPvpReservation(clanWarReservation).catch(() => undefined);
                if ((error as Error)?.message === 'npc-duel-open-world-only') {
                    return res.status(409).json({ error: "You can't challenge or follow NPCs.", errorCode: PVP_OPPONENT_UNAVAILABLE });
                }
                if ((error as Error)?.message === 'npc-duel-busy') {
                    return res.status(409).json({ error: `${String((npcSeatOfSession(session) === 'p1' ? session.p1 : session.p2).name)} is already in a fight.`, errorCode: PVP_OPPONENT_UNAVAILABLE });
                }
                return res.status(503).json({ error: 'Cinderhold shinobi cannot fight on this server right now.' });
            }
            if (npcDuel) session.npcDuel = npcDuel;

            let publishedSession = session;
            // Fence the battle id on rollback for every publication EXCEPT the
            // player-ranked branch below. There the admission gate owns the id:
            // its quarantine writer and the season-close cancellation both CAS
            // against the exact session row, its own orphan tombstone, or
            // absence, and a foreign row makes them throw
            // (player-ranked-active-cancellation-unfenced) instead of cancelling
            // — poisoning the match rather than fencing it. Keyed on the same
            // condition that selects the ranked publication path, not on a
            // re-derivation from the session shape.
            const publicationCapability = rankedStamp.rankedKind === 'player' && rankedStamp.rankedMatchId
                ? null
                : publicationCapabilityFor(battleId);
            try {
                await withKvLock(`pvp:session-publication:${battleId}`, async () => {
                const sessionKey = `pvp:${battleId}`;
                if (creatorReservation) {
                    await requirePvpPendingSessionOwnership(kv, creatorReservation);
                }
                if (clanWarReservation?.owned) {
                    await requireClanWarPvpReservation(clanWarReservation);
                }
                // Guard evidence and the session share the battle-id publication
                // lease. A competing creator must see the winning session before
                // it can touch that session's roles; rollback retries may replace
                // only their own exact tombstone. Keep the existing private proof
                // shape, and never depend on the later map notification.
                if (legacyEnabled() && rewardAuthority === 'world') {
                    const existing = await kv.get<unknown>(sessionKey);
                    if (existing === null || (publicationCapability
                        && pvpSessionPublicationTombstoneMatchesCapability(existing, publicationCapability))) {
                        const guardKey = `legacy:guard-defense:${battleId}`;
                        if (guardDefenderRole) {
                            const proof = {
                                defender: guardDefenderRole === 'p1' ? p1Name : p2Name,
                                attacker: guardDefenderRole === 'p1' ? p2Name : p1Name,
                            };
                            if (await kv.set(guardKey, proof, { nx: true, ex: LEGACY_PVP_RECEIPT_TTL_SECONDS }) !== 'OK') {
                                const recorded = await kv.get<unknown>(guardKey);
                                if (!recorded) throw new Error('legacy-guard-proof-publication-pending');
                                if (!isDeepStrictEqual(recorded, proof)) throw new Error('pvp-session-capability-conflict');
                            }
                        } else {
                            // An orphan witness belongs to the request that made
                            // it. A fresh non-guard create may not inherit it or
                            // erase another publisher's evidence after lease expiry.
                            if (await kv.get(guardKey) && existing === null) throw new Error('pvp-session-capability-conflict');
                        }
                    }
                }
                if (rankedStamp.rankedKind === 'player' && rankedStamp.rankedMatchId) {
                    const placed = await kv.set(sessionKey, session, { nx: true, ex: PVP_ACTIVE_ROW_TTL } as never);
                    if (!placed) {
                        const rawExisting = await kv.get<unknown>(sessionKey);
                        const admission = await getPlayerRankedAdmission(kv, rankedStamp.rankedMatchId);
                        if (admission && playerRankedOrphanTombstoneMatchesAdmission(rawExisting, admission)) {
                            throw new Error('player-ranked-session-cancelled');
                        }
                        const existing = rawExisting as PvpSession | null;
                        if (!existing || !admission || !playerRankedSessionMatchesAdmission(existing, admission)) {
                            throw new Error('player-ranked-session-immutable-conflict');
                        }
                        publishedSession = existing;
                    }
                } else {
                    let placed = await kv.set(sessionKey, session, { nx: true, ex: PVP_ACTIVE_ROW_TTL } as never);
                    if (!placed) {
                        let existing = await kv.get<unknown>(sessionKey);
                        // A fence left by an earlier rollback of THIS exact
                        // create capability is the one row this publication may
                        // overwrite — that is the whole 503-retry contract. The
                        // swap is a CAS on the exact tombstone, so a foreign
                        // writer that got there first still wins the conflict.
                        if (publicationCapability
                            && pvpSessionPublicationTombstoneMatchesCapability(existing, publicationCapability)) {
                            placed = await kv.compareSet(sessionKey, existing, session, {
                                ex: PVP_ACTIVE_ROW_TTL,
                            }) ? 'OK' : null;
                            if (!placed) existing = await kv.get<unknown>(sessionKey);
                        }
                        if (!placed) {
                            if (!pvpSessionMatchesCreateRetry(existing, session)) {
                                throw new Error('pvp-session-capability-conflict');
                            }
                            publishedSession = existing;
                        }
                    }
                }
                }, { failClosed: true });
            } catch (writeError) {
                const recovered = await kv.get<PvpSession>(`pvp:${battleId}`).catch(() => null);
                const admission = rankedStamp.rankedKind === 'player' && rankedStamp.rankedMatchId
                    ? await getPlayerRankedAdmission(kv, rankedStamp.rankedMatchId).catch(() => null)
                    : null;
                if (recovered && (
                    (admission && playerRankedSessionMatchesAdmission(recovered, admission))
                    || (!admission && storedValueEquals(recovered, session))
                )) {
                    publishedSession = recovered;
                } else {
                    if (challengeReservation) {
                        await releaseChallengePvpReservation(challengeReservation.id, battleId).catch(() => undefined);
                    }
                    if (clanWarReservation) {
                        await releaseClanWarPvpReservation(clanWarReservation);
                    }
                    if (creatorPointerCreated && creatorPointer) {
                        await clearPvpPendingSessionPointer(
                            kv,
                            creatorPointer.playerName,
                            creatorPointer.battleId,
                            creatorPointer.createdAt,
                            creatorPointer.role,
                        );
                    }
                    throw writeError;
                }
            }
            if (clanWarReservation?.owned) {
                try {
                    await requireClanWarPvpReservation(clanWarReservation);
                } catch (error) {
                    if (storedValueEquals(publishedSession, session)) {
                        await rollbackExactUnownedPvpSession(session, publicationCapability);
                    }
                    if (creatorPointer) {
                        await clearPvpPendingSessionPointer(
                            kv,
                            creatorPointer.playerName,
                            creatorPointer.battleId,
                            creatorPointer.createdAt,
                            creatorPointer.role,
                        );
                    }
                    console.error('[pvp/session] Clan War reservation lost during publication', error);
                    return res.status(503).json({
                        error: 'The Clan War battle reservation changed before publication. Retry the challenge.',
                    });
                }
            }
            if (rankedStamp.rankedKind === 'player' && rankedStamp.rankedMatchId) {
                if (!playerRankedAdmissionAuthority) throw new Error('player-ranked-session-authority-missing');
                const confirmed = await confirmRankedPublication(publishedSession, playerRankedAdmissionAuthority);
                if (!confirmed) {
                    if (creatorPointerCreated && creatorPointer) {
                        await clearPvpPendingSessionPointer(
                            kv,
                            creatorPointer.playerName,
                            creatorPointer.battleId,
                            creatorPointer.createdAt,
                            creatorPointer.role,
                        );
                    }
                    return res.status(409).json({ error: 'The season closed before this ranked session became authoritative.', errorCode: PVP_RANKED_NO_CONTEST });
                }
                publishedSession = confirmed;
            }
            if (creatorPointer) {
                try {
                    if (creatorReservation) {
                        await requirePvpPendingSessionOwnership(kv, creatorReservation);
                    }
                    await activatePvpPendingSessionPointer(
                        kv,
                        creatorPointer.playerName,
                        creatorPointer.battleId,
                        creatorPointer.createdAt,
                        creatorPointer.createRequestFingerprint,
                    );
                } catch (error) {
                    const recoveredPointer = await loadPvpPendingSessionPointer(
                        kv,
                        creatorPointer.playerName,
                    );
                    const exactPointer = recoveredPointer
                        && recoveredPointer.battleId === creatorPointer.battleId
                        && recoveredPointer.role === creatorPointer.role
                        && recoveredPointer.createdAt === creatorPointer.createdAt
                        && recoveredPointer.createRequestFingerprint === creatorPointer.createRequestFingerprint
                        ? recoveredPointer
                        : null;
                    // A lost activation acknowledgement is successful only when
                    // the exact body transition is readable. Otherwise remove
                    // the exact unpublished generation and its still-reserving
                    // pointer so the same stable request can retry immediately.
                    if (exactPointer?.phase === 'active') {
                        // Exact readback proves activation; continue to success.
                    } else {
                        if (storedValueEquals(publishedSession, session)) {
                            await rollbackExactUnownedPvpSession(session, publicationCapability);
                        }
                        if (exactPointer?.phase === 'reserving') {
                            await clearPvpPendingSessionPointer(
                                kv,
                                exactPointer.playerName,
                                exactPointer.battleId,
                                exactPointer.createdAt,
                                exactPointer.role,
                            );
                        }
                        console.error('[pvp/session] pending-session activation failed', error);
                        return res.status(503).json({
                            error: 'The battle is published but its recovery pointer is still finalizing. Retry the same request.',
                            battleId,
                        });
                    }
                }
            }
            // Return the full session alongside the id so the client can seed
            // PvpBattleScreen's state on mount and skip the redundant GET
            // round trip that immediately follows a POST. Same data the GET
            // endpoint returns (and GET is unauthenticated for spectator-by-id
            // / EventSource compat), so no new exposure here — POST itself is
            // already gated to a fighter or admin via authedPlayerOrAdmin.
            if (publishedSession.npcDuel?.version === 1) {
                // The duel exists now, so a paid one spends its daily slot here
                // (a create refused earlier cost the player nothing). Then the
                // server takes the NPC's seat: remember the duel, then join and
                // play it through the real move route (api/_npc-duel-driver.ts).
                void import('../_npc-duel-driver.js').then((driver) => driver.kickNpcDuel(battleId))
                    .catch((error) => console.error('[pvp/session] npc duel driver', String(error)));
            }
            return res.status(200).json({
                battleId,
                session: publishedSession,
                rewardAuthorized: !!publishedSession.rewardAuthority,
                ...(publishedSession === session ? {} : { resumed: true }),
            });
        } catch (err) {
            console.error('[pvp/session]', err);
            if (err instanceof Error && err.message === 'legacy-guard-proof-publication-pending') {
                return res.status(503).json({ error: 'Guard defense proof is still being confirmed. Retry the same battle request.' });
            }
            if (err instanceof Error && (
                err.message.startsWith('player-ranked-')
                || err.message.includes('activation-')
            )) {
                if (err.message.includes('session-cancelled')) {
                    return res.status(409).json({ error: 'This ranked match was cancelled before its session became authoritative.', errorCode: PVP_RANKED_NO_CONTEST });
                }
                return res.status(503).json({ error: 'Could not confirm the ranked session. Retry the same match proof.' });
            }
            return res.status(500).json({ error: 'Internal server error.' });
        }
    }

    return res.status(405).end();
}
