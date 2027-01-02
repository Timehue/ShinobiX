import { advanceWeeklySignature } from '../_weekly-boss-phase.js';
import { petSignatureMastery } from '../../shared/pet-ability-mastery.js';
import { damageCombatHealth } from '../combat-core/health.js';
import { pveSpecialistDamagePercent } from '../../shared/relics.js';
import { COMBAT_RESOURCES_V2, v2ResourceRegen } from '../_combat-resources.js';
import { applyHuntCombatAction } from './_hunt-combat.js';
import { guardBossFormLethal, soloPveBossFormMultiplier, soloPveBossTurnEnd, soloPveBossTurnStart, syncSoloPveBossForms } from './_boss-forms.js';
import { bossHoldRaised, breakBossHold, guardBossHoldLethal, isBossHoldBreaker } from './_boss-hold.js';
import { appendSoloPveCombatEvent } from './_legacy-totals.js';
import { hollowGateSessionDirective, sealHollowGateTelegraph } from '../../shared/hollow-gate-telegraph.js';
import { HOLLOW_GATE_SHINOBI_ROUND_LIMIT, hollowGateShinobiRoundLimit } from '../../shared/hollow-gate-round-limit.js';
import {
    pveAiCompetence,
    pveEasyBandAllowsLethal,
    pveEasyBandHoldsBurst,
    pveGuardedEnemyHit,
    weeklyBossDamageMultiplier,
    weeklyBossGuardedHit,
} from '../_pve-difficulty.js';
import { pveMeaningfulBuffCount } from '../_pve-ai-tactics.js';
import { MAX_ACTIONS, MAX_ROUNDS, GRID_H, GRID_W, SPIRAL_RADIUS } from '../combat-core/constants.js';
import { sealedPetSummonApCost } from '../../shared/pet-summon.js';
import {
    COMPANION_FIELD_ROUNDS,
    COMPANION_MAX_DAMAGE_FRAC,
    COMPANION_RANGE,
    companionGearDamageMult,
    companionHealOnSummonPct,
    companionConsumableHealPct,
    companionMoveDamage,
    companionMoveAp,
    isCompanionSupportMove,
    companionIncomingDamage,
    companionObeys,
    companionOwnerLifestealPct,
    companionReviveHp,
    pickCompanionMove,
    companionCooldownKey,
    type CompanionMove,
} from '../combat-core/companion.js';
import { tickCombatCooldowns } from '../combat-core/cooldowns.js';
import { expireShield, shieldExpiryForGrant } from '../combat-core/shields.js';
import { isZeroDamageFortyApJutsu, weatherMultiplier } from '../combat-core/formulas.js';
import { aiGapCloserLandingTile, aiApproachLandingTile, aiRangedAttackReach, isDamagingAiGapCloser, isDistantAiGapCloser, prefersAiGapClosingMovement, aiJustFlickered, isAiFlicker } from '../combat-core/ai-mobility.js';
import { pveAiFillerItems } from '../combat-core/ai-items.js';
import { hexDistance, hexNeighbors } from '../combat-core/grid.js';
import { BASIC_CLEAR_RANGE } from '../../shared/combat-basic-actions.js';
import { adjustedApCost } from '../combat-core/resources.js';
import { castHeaderLine } from '../combat-core/cast-flavor.js';
import { activeCombatStatuses, addCombatStatus, groundStatusRemovalNote, isGroundCombatStatus, removeActiveCombatStatusesByKind, removeActiveCombatStatusesByName, removeCombatStatusesByKind } from '../combat-core/statuses.js';
import { validateServerAiRules, type ServerAiRule } from '../combat-core/ai-authoring.js';
import {
    projectAuthoritativeCombatEvent,
    type AuthoritativeCombatEvent,
    type CombatResolutionFacts,
} from '../combat-core/events.js';
import type { ResolveJutsuMetadata } from '../combat-core/resolveJutsu.js';
import type { CombatFxEvent } from '../combat-core/types.js';
import { MAX_COMBAT_VFX_TILES, semanticJutsuVfx } from '../combat-core/jutsu-vfx.js';
import { filledDiskTiles } from '../combat-core/aoe.js';
import { canonicalTagName, OPPONENT_AFFECTING_TAGS, REQUIRES_DAMAGE_TAGS, STACKABLE_STATUS } from '../pvp/_tags.js';
import {
    createCanonicalGroundEffect,
    groundFieldOpeningHit,
    isOccupantGroundJutsu,
    resolveJutsuActionPlan,
    type JutsuActionPlan,
} from '../combat-core/resolve-jutsu-action.js';
import {
    applyDoTs,
    applyGroundEffectToFighter,
    applyOccupantGroundEffect,
    buffTileBlockedLines,
    applyJutsu,
    catalogWeaponFlatTags,
    poisonSpendDamage,
    reconcileGroundStatuses,
    settleOccupantGroundStatuses,
    tickGroundEffects,
    tickStatuses,
} from '../pvp/move.js';
import { characterOwnsElement } from '../pvp/_elements.js';
import { isForgedNamedWeaponId } from '../save/_forged-items.js';
import { trimPvpLog, type PvpFighter, type PvpGroundEffect, type PvpStatus } from '../pvp/session.js';
import {
    hollowGateHazardDamage,
    type HollowGateCombatDirective,
} from '../../shared/hollow-gate-combat-director.js';
import {
    CATALOG_CHALLENGE_WEAPON_POLICY,
    enemyActionKey,
    enemyTurnPolicyForEncounter,
    enemyTurnValue,
    enemyStatusValue,
    standardPvePlannerApplies,
    weeklyBossPlannerApplies,
    shrinePlannerApplies,
    type EnemyTurnPolicy,
    type EnemyTurnSnapshot,
} from './_ai-turn-policy.js';
import {
    type SoloPveAction,
    type SoloPveActionResult,
    type SoloPveCombatEvent,
    type SoloPveCompanion,
    type SoloPveEventSnapshot,
    type SoloPveItem,
    type SoloPveJutsu,
    type SoloPveRejectionEvent,
    type SoloPveSession,
    type SoloPveSide,
    type SoloPveVfxEvent,
} from './_session.js';

const MOVE_AP = 30;
const BASIC_ATTACK_AP = 40;
const BASIC_ATTACK_STAMINA = 10;
const BASIC_HEAL_AP = 60;
const BASIC_HEAL_CHAKRA = 10;
const CLEAR_AP = 60;
const CLEANSE_AP = 60;

export type SoloPveEngineOptions = {
    /** Server-owned escape decision. Never derive this from request data. */
    escapeSucceeds?: () => boolean;
};

function cloneSession(session: SoloPveSession): SoloPveSession {
    const clone = structuredClone(session);
    // Upgrade in-progress weekly attempts without resetting their earned damage.
    if (clone.encounter.kind === 'weekly-boss' && clone.status === 'active' && !clone.enemy.unlimitedHealth) {
        clone.enemy.finiteHpAtScoreAttackCutover = clone.enemy.hp;
        clone.enemy.damageReceived = 0;
        clone.enemy.unlimitedHealth = true;
        clone.enemy.hp = clone.enemy.maxHp;
    }
    clone.events ??= [];
    clone.eventSeq ??= 0;
    return clone;
}

function fighter(session: SoloPveSession, side: SoloPveSide): PvpFighter {
    return side === 'player' ? session.player : session.enemy;
}

function setFighter(session: SoloPveSession, side: SoloPveSide, value: PvpFighter): void {
    // Leaving a zone drops its statuses; standing on a buff tile grants its buff.
    const settled = settleOccupantGroundStatuses(
        reconcileGroundStatuses(value, session.groundEffects, side === 'player' ? 'p1' : 'p2'),
        session.groundEffects,
        session.round,
    );
    session.log.push(...settled.lines);
    if (side === 'player') session.player = settled.fighter;
    else session.enemy = settled.fighter;
}

function syncCompanionGroundStatuses(session: SoloPveSession, owner: SoloPveSide = 'player'): void {
    const companion = owner === 'player' ? session.companion : session.enemyCompanion;
    if (!companion) return;
    const settled = settleOccupantGroundStatuses(
        reconcileGroundStatuses(companion, session.groundEffects, owner==='player'?'p1':'p2'),
        session.groundEffects,
        session.round,
    );
    companion.statuses = settled.fighter.statuses;
    session.log.push(...settled.lines);
}

function otherSide(side: SoloPveSide): SoloPveSide {
    return side === 'player' ? 'enemy' : 'player';
}

function hollowGateDirective(session: SoloPveSession): HollowGateCombatDirective | null {
    return hollowGateSessionDirective(session);
}

/**
 * PvE-only relic power. Solo-PvE is player-vs-AI by definition (the enemy is
 * always encounter-authored, never a second human), so it applies unconditionally
 * here — the mode IS the gate. The equivalent in the towers engine has to check
 * the counterparty, because tower PvP seats a human team on side 'enemy'.
 *
 * Sealed by hydrateCharacterFromSave (clamped 0-100 / 0-75) and read only by the
 * PvE engines; api/pvp/move.ts never sees these fields.
 */
function pvePct(value: PvpFighter, field: 'pveDamagePct' | 'pveDamageTakenPct'): number {
    return Math.max(0, Number(value.character?.[field]) || 0);
}

/** Exported for tests only (api/solo-pve/_dungeon-ward.test.ts). */
export function soloPveDamageMultiplier(session: SoloPveSession, side: SoloPveSide, attack?: { type?: unknown; element?: unknown }): number {
    const directive = hollowGateDirective(session);
    const hollowGate = directive
        ? side === 'player' ? directive.outgoingDamageMultiplier : directive.incomingDamageMultiplier
        : 1;
    const weeklyBossGuardActive = Boolean(
        session.weeklyBossGuard && session.weeklyBossGuard.mechanicsEnabled !== false,
    );
    const weeklyBoss = side === 'player' && weeklyBossGuardActive
        ? weeklyBossDamageMultiplier(session.round)
        : 1;
    // The player's relic: boosts what they deal, and blunts what the AI deals to
    // them (the enemy's cast is always aimed at the player in a 1v1 solo fight).
    const player = session.player;
    const relic = side === 'player'
        ? 1 + (pvePct(player, 'pveDamagePct') + pveSpecialistDamagePercent(player.character?.pveSpecialistBonuses, attack)) / 100
        : Math.max(0.25, 1 - pvePct(player, 'pveDamageTakenPct') / 100);
    // A Relic Dungeon ward: less damage taken from the boss's own element.
    const ward = side === 'enemy' && session.dungeonWard && attack?.element === session.dungeonWard.element
        ? 1 - Math.min(50, Math.max(0, session.dungeonWard.damageTakenPct)) / 100
        : 1;
    // A transformed boss: its form's outgoing power, or its stance/stagger on what it takes.
    return hollowGate * weeklyBoss * relic * ward * soloPveBossFormMultiplier(session, side, attack);
}

function fighterEventState(value: PvpFighter) {
    return {
        hp: value.hp,
        ...(value.unlimitedHealth ? { unlimitedHealth: true, damageReceived: value.damageReceived ?? 0 } : {}),
        maxHp: value.maxHp,
        chakra: value.chakra,
        stamina: value.stamina,
        shield: value.shield,
        pos: value.pos,
        statuses: structuredClone(value.statuses),
    };
}

function companionEventState(companion: SoloPveCompanion) {
    return {
        ...fighterEventState(companion),
        roundsLeft: companion.roundsLeft,
        cooldowns: { ...companion.cooldowns },
        ...(companion.signatureReadyAfter !== undefined ? { signatureActionsRemaining: Math.max(0,
            companion.signatureReadyAfter - (companion.ordinaryActions ?? 0)) } : {}),
    };
}

function eventSnapshot(session: SoloPveSession): SoloPveEventSnapshot {
    return {
        player: fighterEventState(session.player),
        enemy: fighterEventState(session.enemy),
        ...(session.companion ? { companion: companionEventState(session.companion) } : {}),
        ...(session.enemyCompanion ? { enemyCompanion: companionEventState(session.enemyCompanion) } : {}),
        ap: { ...session.ap },
        cooldowns: structuredClone(session.cooldowns),
        groundEffects: structuredClone(session.groundEffects),
        itemCharges: { ...session.itemCharges },
        itemsUsed: { ...session.itemsUsed },
    };
}

function projectSoloCombatEvent(params: {
    session: SoloPveSession;
    before: SoloPveEventSnapshot;
    after: SoloPveEventSnapshot;
    sequence: number | null;
    roundBefore: number;
    actor: SoloPveCombatEvent['actor'];
    target: SoloPveCombatEvent['target'];
    actionType: string;
    actionId?: string;
    tile?: number;
    applied: boolean;
    rejectionReason?: string;
    resolution?: CombatResolutionFacts;
}): AuthoritativeCombatEvent {
    return projectAuthoritativeCombatEvent({
        runtime: params.session.runtime,
        mode: params.session.encounter.kind,
        sessionId: params.session.sessionId,
        sequence: params.sequence,
        roundBefore: params.roundBefore,
        roundAfter: params.session.round,
        actor: params.actor,
        target: params.target,
        actionType: params.actionType,
        ...(params.actionId ? { actionId: params.actionId } : {}),
        ...(params.tile === undefined ? {} : { tile: params.tile }),
        applied: params.applied,
        ...(params.rejectionReason ? { rejectionReason: params.rejectionReason } : {}),
        ...(params.resolution ? { resolution: params.resolution } : {}),
        before: params.before,
        after: params.after,
        status: params.session.status,
        winner: params.session.winner,
        outcome: params.session.outcome,
    });
}

function actionIdentity(session: SoloPveSession, side: SoloPveSide, action: SoloPveAction): { actionId?: string; actionName?: string } {
    if(action.type==='basicAttack'&&action.target)return {actionId:'basic-attack',actionName:'Basic Attack'};
    if (action.type === 'jutsu') {
        const jutsu = jutsuList(fighter(session, side)).find((entry) => entry.id === action.jutsuId);
        return { actionId: action.jutsuId, actionName: jutsu?.name };
    }
    if (action.type === 'weapon' || action.type === 'item') {
        const item = equippedItem(fighter(session, side), action.itemId);
        return { actionId: action.itemId, actionName: item?.name };
    }
    if (action.type === 'summon') {
        const sealed = side === 'player' ? session.pendingCompanion : session.pendingEnemyCompanion;
        return { actionId: sealed?.petId, actionName: sealed?.name };
    }
    return { actionId: action.type, actionName: action.type };
}

function eventTarget(session: SoloPveSession, side: SoloPveSide, action: SoloPveAction): SoloPveCombatEvent['target'] {
    if(action.type==='basicAttack'&&action.target)return action.target;
    if (action.type === 'move') return 'tile';
    if (action.type === 'jutsu') {
        const jutsu = jutsuList(fighter(session, side)).find((entry) => entry.id === action.jutsuId);
        if (jutsu && (jutsu.target === 'EMPTY_GROUND' || hasMoveTag(jutsu))) return 'tile';
        if (jutsu?.target === 'SELF') return side;
        return otherSide(side);
    }
    if (action.type === 'basicHeal' || action.type === 'cleanse' || action.type === 'item' || action.type === 'summon' || action.type === 'flee' || action.type === 'abandon') return side;
    if (action.type === 'wait') return null;
    return otherSide(side);
}

function tagNames(jutsu: SoloPveJutsu): string[] {
    return (jutsu.tags ?? []).map((tag) => canonicalTagName(String(tag.name ?? '')));
}

function hasMoveTag(jutsu: SoloPveJutsu): boolean {
    return tagNames(jutsu).includes('Move');
}

function normalizedMethod(jutsu: SoloPveJutsu): string {
    return jutsu.method === 'AOE_LINE' ? 'INSTANT_EFFECT' : (jutsu.method ?? 'SINGLE');
}

function jutsuVfx(session: SoloPveSession, side: SoloPveSide, action: SoloPveAction, ko = false): SoloPveVfxEvent[] {
    if (action.type === 'move') return [{ key: 'move', target: 'tile', anchor: 'tile', tiles: [action.tile] }];
    if (action.type === 'basicAttack') return [{ key: 'impact', target: action.target??otherSide(side), anchor: 'target' }];
    if (action.type === 'basicHeal') return [{ key: 'heal', target: side, anchor: 'caster' }];
    if (action.type === 'clear' || action.type === 'cleanse') return [{ key: 'cleanse', target: action.type === 'cleanse' ? side : otherSide(side), anchor: 'target' }];
    if (action.type === 'weapon') {
        const item = equippedItem(fighter(session, side), action.itemId);
        const key = normalizeSlot(item?.slot) === 'thrown' ? 'throwable'
            : isForgedNamedWeaponId(item?.id) ? 'namedWeapon' : 'weapon';
        return [{ key, target: otherSide(side), anchor: 'target' }];
    }
    if (action.type === 'item') return [{ key: 'item', target: side, anchor: 'caster' }];
    if (action.type === 'summon') return [{ key: 'summon', target: side, anchor: 'caster' }];
    if (action.type !== 'jutsu') return [];
    const jutsu = jutsuList(fighter(session, side)).find((entry) => entry.id === action.jutsuId);
    if (!jutsu) return [];
    const names = tagNames(jutsu);
    const pureMove = names.includes('Move') && names.every((name) => name === 'Move');
    if (pureMove) return [];
    const method = normalizedMethod(jutsu);
    const area = method === 'AOE_CIRCLE' || method === 'AOE_SPIRAL';
    const persistent = (method === 'INSTANT_EFFECT' && jutsu.target === 'EMPTY_GROUND')
        || (method === 'AOE_SPIRAL' && (jutsu.target === 'EMPTY_GROUND' || names.includes('Move')));
    const semantic = semanticJutsuVfx(jutsu, {
        ...(persistent || method === 'AOE_SPIRAL' ? { ground: true } : {}),
        ...(area ? { area: true } : {}),
        ...(ko ? { ko: true } : {}),
    });
    const tiles = action.tile === undefined
        ? undefined
        : method === 'AOE_SPIRAL'
            ? filledDiskTiles(action.tile, SPIRAL_RADIUS, GRID_W, GRID_H)
            : method === 'INSTANT_EFFECT' && jutsu.target === 'EMPTY_GROUND'
                ? filledDiskTiles(fighter(session, side).pos, Math.max(1, Number(jutsu.range) || 4), GRID_W, GRID_H)
            : method === 'AOE_CIRCLE' || method === 'INSTANT_EFFECT'
                ? [action.tile, ...hexNeighbors(action.tile)]
                : [action.tile];
    return [{
        key: semantic.key,
        target: semantic.anchor === 'area' ? 'area'
            : semantic.anchor === 'tile' ? 'tile'
                : semantic.anchor === 'caster' ? side : otherSide(side),
        anchor: semantic.anchor,
        ...(tiles ? { tiles: tiles.slice(0, MAX_COMBAT_VFX_TILES) } : {}),
        ...(persistent ? { persistent: true } : {}),
    }];
}

function activeStatuses(value: PvpFighter, round: number) {
    return activeCombatStatuses(value.statuses, round);
}

function barrierTiles(session: SoloPveSession): number[] {
    return [session.player, session.enemy].flatMap((value) => activeStatuses(value, session.round)
        .filter((status) => status.name === 'Barrier' && typeof status.amount === 'number')
        .map((status) => status.amount!));
}

function tileBlocked(session: SoloPveSession, tile: number): boolean {
    return session.environment.blockedTiles.includes(tile)
        || barrierTiles(session).includes(tile)
        || session.companion?.pos === tile || session.enemyCompanion?.pos === tile;
}

function validOpenTile(session: SoloPveSession, side: SoloPveSide, tile: number, range: number, allowCurrent = false): boolean {
    const self = fighter(session, side);
    const opponent = fighter(session, otherSide(side));
    return Number.isInteger(tile)
        && tile >= 0
        && tile < GRID_W * GRID_H
        && hexDistance(self.pos, tile) <= range
        && (allowCurrent || tile !== self.pos)
        && tile !== opponent.pos
        && !tileBlocked(session, tile);
}

function jutsuActionPlan(
    session: SoloPveSession,
    side: SoloPveSide,
    jutsu: SoloPveJutsu,
    tile?: number,
) {
    const self = fighter(session, side);
    const opponent = fighter(session, otherSide(side));
    return resolveJutsuActionPlan({
        jutsu,
        casterPos: self.pos,
        opponentPos: opponent.pos,
        casterChakra: self.chakra,
        casterStamina: self.stamina,
        casterStatuses: self.statuses,
        round: session.round,
        availableAp: session.ap[side],
        actionsThisTurn: session.actionsThisTurn,
        cooldownRemaining: session.cooldowns[side][jutsu.id] ?? 0,
        ...(tile === undefined ? {} : { tile }),
        board: {
            width: GRID_W,
            height: GRID_H,
            unavailableTiles: new Set([
                ...session.environment.blockedTiles,
                ...barrierTiles(session),
                opponent.pos,
                ...(session.companion ? [session.companion.pos] : []),
            ]),
        },
    });
}

// Lag / Overclock are flat ±TEMPO_AP_SWING (combat-core/resources.ts): only
// PRESENCE matters, and a second stack cannot deepen the swing.
function hasTempoStatus(value: PvpFighter, name: string, round: number): boolean {
    return activeStatuses(value, round).some((status) => status.name === name);
}

function actionCost(session: SoloPveSession, side: SoloPveSide, base: number): number {
    const value = fighter(session, side);
    return adjustedApCost(base, {
        lagged: hasTempoStatus(value, 'Lag', session.round),
        overclocked: hasTempoStatus(value, 'Overclock', session.round),
    });
}

function canAct(session: SoloPveSession, side: SoloPveSide, baseCost: number): boolean {
    return session.activeSide === side
        && session.status === 'active'
        && session.actionsThisTurn < MAX_ACTIONS
        && session.ap[side] >= actionCost(session, side, baseCost);
}

function spendAction(session: SoloPveSession, side: SoloPveSide, baseCost: number): void {
    session.ap[side] = Math.max(0, session.ap[side] - actionCost(session, side, baseCost));
    session.actionsThisTurn += 1;
}

/**
 * Whether the human fighter has any non-wait action the authoritative runtime
 * would accept right now. This intentionally mirrors resolveDirectAction's AP,
 * action-count, cooldown, resource, range, charge, and target-space gates.
 *
 * The retired local Arena advanced the turn after an action spent the last
 * usable AP. Solo PvE originally omitted that transition, leaving every mission
 * fight parked on a dead turn until the player clicked Wait or the timer fired.
 * Keeping the decision here makes missions, story fights, hunts, Hollow Gate,
 * and every other Solo PvE host behave identically without trusting a client.
 */
function playerHasLegalAction(session: SoloPveSession): boolean {
    if (session.status !== 'active' || session.activeSide !== 'player') return false;
    const self = session.player;
    const opponent = session.enemy;

    // The once-per-fight summon does not consume an action slot. Only a sealed
    // max-rank Pet Tamer discount keeps it available at zero AP.
    if (session.pendingCompanion && session.ap.player >= sealedPetSummonApCost(session.pendingCompanion, self.character)
        && hexNeighbors(self.pos).some((tile) => tile !== opponent.pos && !tileBlocked(session, tile))) {
        return true;
    }
    if (session.actionsThisTurn >= MAX_ACTIONS) return false;

    if (canAct(session, 'player', MOVE_AP)
        && hexNeighbors(self.pos).some((tile) => tile !== opponent.pos && !tileBlocked(session, tile))) return true;
    if (!basicAttackBlock(session, 'player', opponent.pos)) return true;
    const pet = session.enemyCompanion;
    if (pet && pet.hp > 0 && !basicAttackBlock(session, 'player', pet.pos)) return true;
    if (canAct(session, 'player', BASIC_HEAL_AP)
        && (session.cooldowns.player.basicHeal ?? 0) <= 0
        && self.chakra >= BASIC_HEAL_CHAKRA) return true;
    if (canAct(session, 'player', CLEAR_AP) && (session.cooldowns.player.clear ?? 0) <= 0
        && hexDistance(self.pos, opponent.pos) <= BASIC_CLEAR_RANGE) return true;
    if (canAct(session, 'player', CLEANSE_AP) && (session.cooldowns.player.cleanse ?? 0) <= 0) return true;

    for (const jutsu of jutsuList(self)) {
        const names = tagNames(jutsu);
        const moveTag = names.includes('Move');
        const groundTarget = jutsu.target === 'EMPTY_GROUND';
        if (moveTag || groundTarget) {
            let hasOpenTarget = false;
            for (let tile = 0; tile < GRID_W * GRID_H; tile += 1) {
                if (jutsuActionPlan(session, 'player', jutsu, tile).accepted) { hasOpenTarget = true; break; }
            }
            if (!hasOpenTarget) continue;
        } else {
            if (!jutsuActionPlan(session, 'player', jutsu).accepted) continue;
        }
        return true;
    }

    const items = Array.isArray(self.character.pvpItems) ? self.character.pvpItems as SoloPveItem[] : [];
    const equipment = self.character.equipment && typeof self.character.equipment === 'object'
        ? self.character.equipment as Record<string, unknown>
        : {};
    const equippedIds = new Set(Object.values(equipment).map(String));
    for (const item of items) {
        if (!item.id || !equippedIds.has(item.id)) continue;
        const slot = normalizeSlot(item.slot);
        if (!['hand', 'thrown', 'item', 'item1', 'item2', 'item3', 'potion'].includes(slot)) continue;
        const cost = Math.max(1, Number(item.apCost ?? (slot === 'hand' || slot === 'thrown' ? 40 : 35)));
        // Namespaced 'weapon:'/'item:' to match the real commit keys below (and
        // api/pvp/move.ts) — must stay in lockstep or this readiness probe would
        // see a cooling-down item as available again.
        const cooldownCategory = slot === 'hand' || slot === 'thrown' ? 'weapon' : 'item';
        const cooldownKey = `${cooldownCategory}:${item.id ?? item.name ?? cooldownCategory}`;
        if (!canAct(session, 'player', cost) || (session.cooldowns.player[cooldownKey] ?? 0) > 0) continue;
        if ((slot === 'thrown' || !['hand', 'thrown'].includes(slot)) && (session.itemCharges[item.id] ?? Infinity) <= 0) continue;
        if ((slot === 'hand' || slot === 'thrown')
            && hexDistance(self.pos, opponent.pos) > Math.max(1, Number(item.weaponRange ?? (slot === 'thrown' ? 4 : 1)))) continue;
        return true;
    }

    return false;
}

function appendFx(session: SoloPveSession, side: SoloPveSide, events: CombatFxEvent[]): void {
    if (!events.length) return;
    const opponent = otherSide(side);
    session.fx = events.map((event) => ({
        target: event.who === 'self' ? side : opponent,
        amount: event.amount,
        kind: event.kind,
    }));
    session.fxSeq = (session.fxSeq ?? 0) + 1;
}

function checkWinner(session: SoloPveSession): void {
    if (session.status === 'done') return;
    guardBossFormLethal(session);
    guardBossHoldLethal(session);
    if (session.player.hp <= 0 && session.enemy.hp <= 0) {
        session.terminalReason = 'knockout';
        session.status = 'done';
        session.winner = 'draw';
        session.outcome = 'draw';
        session.log.push('Both fighters fall. The encounter ends in a draw.');
    } else if (session.enemy.hp <= 0) {
        session.terminalReason = 'knockout';
        session.status = 'done';
        session.winner = 'player';
        session.outcome = 'win';
        session.log.push(`${session.player.name} wins.`);
    } else if (session.player.hp <= 0) {
        session.terminalReason = 'knockout';
        session.status = 'done';
        session.winner = 'enemy';
        session.outcome = 'loss';
        session.log.push(`${session.enemy.name} wins.`);
    }
}

/** A party knockout is a system event. It spends no action, grants no
 * personal damage credit and can never break a seal or skip a form. */
export function applyPartyKnockout(session: SoloPveSession, finisher: string): void {
    const before = eventSnapshot(session);
    const logStart = session.log.length;
    session.enemy.hp = 0;
    session.log.push(finisher + ' landed the finishing blow for the party.');
    checkWinner(session);
    if (session.winner !== 'player' || session.outcome !== 'win') throw new Error('Party knockout blocked by boss phase');
    const after = eventSnapshot(session), sequence = session.eventSeq + 1;
    appendSoloPveCombatEvent(session, {
        kind: 'system', seq: sequence, round: session.round, actor: 'player', target: 'enemy',
        action: 'roundEnd', actionName: 'Party victory', before, after,
        log: session.log.slice(logStart), vfx: [], status: session.status,
        winner: session.winner, outcome: session.outcome, terminalReason: session.terminalReason,
        combat: projectSoloCombatEvent({ session, before, after, sequence, roundBefore: session.round,
            actor: 'player', target: 'enemy', actionType: 'roundEnd', applied: true }),
    });
}

function applyGroundEffects(session: SoloPveSession, side: SoloPveSide): void {
    const owner = side === 'player' ? 'p2' : 'p1';
    let value = fighter(session, side);
    for (const effect of session.groundEffects) {
        // Buff tiles are settled by occupancy (setFighter), not by a turn-start pulse.
        if (effect.kind === 'occupant') continue;
        if (effect.owner !== owner || !effect.tiles.includes(value.pos)) continue;
        const applied = applyGroundEffectToFighter(value, effect, session.round);
        value = applied.fighter;
        session.log.push(...applied.lines);
    }
    setFighter(session, side, value);
}

function startTurn(session: SoloPveSession, side: SoloPveSide): void {
    let value = fighter(session, side);
    applyGroundEffects(session, side);
    value = fighter(session, side);
    if (COMBAT_RESOURCES_V2) {
        const level = Math.max(1, Number(value.character.level) || 1);
        const regen = v2ResourceRegen(level);
        value = {
            ...value,
            chakra: Math.min(value.maxChakra, value.chakra + regen),
            stamina: Math.min(value.maxStamina, value.stamina + regen),
        };
    }
    const stunned = activeStatuses(value, session.round).some((status) => status.name === 'Stun' || status.name === 'Stunned');
    if (stunned) {
        const consumed = removeActiveCombatStatusesByName(value.statuses, ['Stun', 'Stunned'], session.round);
        value = { ...value, statuses: consumed.statuses };
    }
    setFighter(session, side, value);
    session.activeSide = side;
    session.ap[side] = stunned ? 60 : 100;
    session.actionsThisTurn = 0;
    if (side === 'enemy' && session.difficultyGuard) {
        session.difficultyGuard.playerHpTurnStart = session.player.hp;
        session.difficultyGuard.dealtThisTurn = 0;
    }
    if (side === 'enemy' && session.weeklyBossGuard) {
        advanceWeeklySignature(session.enemy.character.jutsu, session.round, session.log);
        session.weeklyBossGuard.playerHpTurnStart = session.player.hp;
        session.weeklyBossGuard.dealtThisTurn = 0;
    }
    checkWinner(session);
    if (session.bossForms && session.status === 'active') {
        // Turn-end damage (DoTs, a limiter burn) can cross a threshold too.
        syncSoloPveBossForms(session);
        if (side === 'enemy') {
            soloPveBossTurnStart(session);
            checkWinner(session);
        }
    }
    if (side === 'player' && session.status === 'active') sealHollowGateTelegraph(session);
}

function companionRoll(session: SoloPveSession, companion = session.companion): number {
    let hash = 2166136261;
    const input = `${session.sessionId}:${session.round}:${session.eventSeq}:${companion?.petId ?? ''}`;
    for (let index = 0; index < input.length; index++) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) / 0x1_0000_0000;
}

function addCompanionStatus(value: PvpFighter, status: PvpFighter['statuses'][number]): void {
    value.statuses = addCombatStatus(value.statuses, status, { isStackable: (name) => STACKABLE_STATUS.has(name) });
}

function appendCompanionEvent(
    session: SoloPveSession,
    before: SoloPveEventSnapshot,
    logStart: number,
    action: 'companionMove' | 'companionWait',
    actionName: string,
    target: SoloPveCombatEvent['target'],
    tile?: number,
    resolution?: CombatResolutionFacts,
    actor: 'companion'|'enemyCompanion' = 'companion',
): void {
    const after = eventSnapshot(session);
    const sequence = session.eventSeq + 1;
    const event: SoloPveCombatEvent = {
        kind: 'action',
        seq: sequence,
        round: session.round,
        actor,
        target,
        action,
        actionId: actionName,
        actionName,
        ...(tile === undefined ? {} : { tile }),
        before,
        after,
        log: session.log.slice(logStart),
        vfx: [{
            key: target === actor ? 'buff' : target === 'tile' ? 'move' : 'impact',
            target: target ?? actor,
            anchor: target === 'tile' ? 'tile' : target === actor ? 'caster' : 'target',
            ...(tile === undefined ? {} : { tiles: [tile] }),
        }],
        status: session.status,
        winner: session.winner,
        outcome: session.outcome,
        ...(session.terminalReason ? { terminalReason: session.terminalReason } : {}),
        combat: projectSoloCombatEvent({
            session, before, after, sequence, roundBefore: session.round,
            actor, target, actionType: action, actionId: actionName,
            ...(tile === undefined ? {} : { tile }), applied: true,
            ...(resolution ? { resolution } : {}),
        }),
    };
    appendSoloPveCombatEvent(session, event);
}

function companionDealDamage(session: SoloPveSession, companion: SoloPveCompanion, move: CompanionMove | null, owner: SoloPveSide): CombatResolutionFacts & { dealt: number } {
    const target = otherSide(owner);
    // Companion strikes have their own flat-damage path, so honor the field
    // smoke and the target's pill before applying HP loss.
    if ([session[owner], session[target]].some(combatant => activeStatuses(combatant, session.round)
        .some(status => status.source === 'item-smoke-bomb'))) {
        return { dealt: 0, rawDamage: 0, resolvedDamage: 0 };
    }
    const inc = activeStatuses(companion, session.round)
        .filter((status) => status.name === 'Increase Damage Given')
        .reduce((sum, status) => sum + Number(status.percent ?? 0), 0);
    const enemyHpPct = session[target].hp / Math.max(1, session[target].maxHp) * 100;
    const ownerHpPct = session[owner].hp / Math.max(1, session[owner].maxHp) * 100;
    const raw = companionMoveDamage(companion.baseDamage, move)
        * (1 + Math.min(60, inc) / 100)
        * companionGearDamageMult(companion.pveGearId, enemyHpPct, ownerHpPct);
    if (raw <= 0) return { dealt: 0, rawDamage: 0, resolvedDamage: 0 };
    const cap = Math.max(1, Math.floor(session[target].maxHp * COMPANION_MAX_DAMAGE_FRAC));
    const uncapped = Math.max(0, Math.floor(raw * soloPveDamageMultiplier(session, owner)));
    const blockedByDefensePill = activeStatuses(session[target], session.round)
        .some(status => status.source === 'item-defense-pill');
    const dealt = Math.floor(Math.min(uncapped, cap) * (blockedByDefensePill ? 0.85 : 1));
    session[target] = damageCombatHealth(session[target], dealt);
    const lifestealPct = companionOwnerLifestealPct(companion.pveGearId);
    if (dealt > 0 && lifestealPct > 0 && session[owner].hp > 0) {
        const heal = Math.max(1, Math.floor(dealt * lifestealPct / 100));
        const restored = Math.min(heal, Math.max(0, session[owner].maxHp - session[owner].hp));
        session[owner].hp = Math.min(session[owner].maxHp, session[owner].hp + heal);
        session.log.push(`${session[owner].name} restores ${restored} HP through ${companion.name}'s Lifesteal.`);
    }
    return { dealt, rawDamage: uncapped, resolvedDamage: dealt };
}

function companionCast(session: SoloPveSession, companion: SoloPveCompanion, move: CompanionMove | null, owner: SoloPveSide): CombatResolutionFacts | undefined {
    const target = otherSide(owner);
    const progression = companion.signatureReadyAfter !== undefined;
    const mastery = petSignatureMastery(move, progression && move?.signature === true);
    if (move) companion.cooldowns[companionCooldownKey(move)] = Math.max(1, move.cooldown);
    const rounds = move?.rounds ?? 2;
    const kind = move?.kind ?? 'damage';
    const label = move ? ` uses ${move.name}` : ' strikes';
    if (kind === 'cleanse') {
        companion.statuses = removeCombatStatusesByKind(companion.statuses, 'negative').statuses;
        if (mastery.mastered) addCompanionStatus(companion, { name: 'Stun Prevent', rounds: mastery.cleanseResistRounds, kind: 'positive' });
        session.log.push(`${companion.name}${label} and clears harmful conditions.${groundStatusRemovalNote(companion.statuses, 'negative')}`);
        return undefined;
    }
    if (kind === 'heal') {
        const heal = progression ? Math.max(1, Math.floor(companion.maxHp * mastery.healPct))
            : Math.max(1, Math.floor(companion.maxHp * 0.25 + Number(move?.power ?? 0) * 0.5));
        const restored = Math.min(heal, Math.max(0, companion.maxHp - companion.hp));
        companion.hp = Math.min(companion.maxHp, companion.hp + heal);
        session.log.push(`${companion.name}${label} and restores ${restored} HP.`);
        return { healing: heal };
    }
    if (kind === 'shield' || kind === 'barrier') {
        const amount = Math.max(1, Math.floor(companion.maxHp * (progression ? mastery.shieldPct : .2)));
        companion.shield = progression ? Math.max(companion.shield, amount) : companion.shield + amount;
        companion.shieldExpiresAtRound = shieldExpiryForGrant(session.round);
        session.log.push(`${companion.name}${label} and raises a ${amount} HP shield.`);
        return { shielding: amount };
    }
    if (kind === 'buff' || kind === 'haste' || kind === 'absorb' || kind === 'taunt') {
        const status = kind === 'absorb' ? 'Absorb' : kind === 'taunt' ? 'Decrease Damage Taken' : 'Increase Damage Given';
        addCompanionStatus(companion, { name: status, rounds: kind === 'taunt' && mastery.mastered ? rounds + 1 : rounds,
            percent: kind === 'absorb' ? mastery.mastered ? 35 : 30 : mastery.mastered ? 30 : 25, kind: 'positive' });
        const duration = kind === 'taunt' && mastery.mastered ? rounds + 1 : rounds;
        session.log.push(`${companion.name}${label} and ${kind === 'absorb' ? 'gains Absorb to restore HP after taking damage' : kind === 'taunt' ? 'takes less damage' : 'deals more damage'} for ${duration} rounds.`);
        return undefined;
    }
    const resolution = companionDealDamage(session, companion, move, owner);
    const dealt = resolution.dealt;
    session.log.push(`${companion.name}${label}, dealing ${dealt} damage to ${session[target].name}.`);
    // The companion acts after the enemy's turn has already started (its AP is set). A
    // Stun or Wound therefore starts next round, like any jutsu status; applied at once,
    // the Stun was aged away at the end of this same enemy turn without ever costing AP.
    switch (kind) {
        case 'stun': case 'freeze': case 'movelock':
            if (progression && Number(session[target].character.companionControlImmuneUntil ?? 0) > session.round) {
                session.log.push(session[target].name + ' resists repeated companion control.'); break;
            }
            if (progression) session[target].character.companionControlImmuneUntil = session.round + 3;
            addCompanionStatus(session[target], { name: 'Stun', rounds: 1, kind: 'negative', activeRound: session.round + 1 }); break;
        case 'wound':
            addCompanionStatus(session[target], { name: 'Wound', rounds, amount: Math.max(1, Math.floor(dealt * 0.4)), kind: 'negative', activeRound: session.round + 1 }); break;
        case 'dot': case 'burn':
            addCompanionStatus(session[target], { name: 'Poison', rounds: progression ? Math.min(2, rounds) : rounds, percent: progression ? 4 : 8, kind: 'negative' });
            if (kind === 'burn') addCompanionStatus(session[target], { name: 'Decrease Damage Given', rounds, percent: 15, kind: 'negative' });
            break;
        case 'crush': case 'confuse': case 'debuff': case 'slow':
            addCompanionStatus(session[target], { name: 'Decrease Damage Given', rounds, percent: kind === 'confuse' ? 40 : 25, kind: 'negative' }); break;
        case 'mark':
            addCompanionStatus(session[target], { name: 'Increase Damage Taken', rounds, percent: 20, kind: 'negative' }); break;
        case 'lifesteal':
            if (dealt > 0) companion.hp = Math.min(companion.maxHp, companion.hp + Math.max(1, Math.floor(dealt * (progression ? .25 : .5))));
            break;
        case 'push': {
            const choices = hexNeighbors(session[target].pos)
                .filter((tile) => tile !== companion.pos && tile !== session[owner].pos && !tileBlocked(session, tile))
                .sort((a, b) => hexDistance(b, companion.pos) - hexDistance(a, companion.pos) || a - b);
            if (choices[0] !== undefined) {
                session[target].pos = choices[0];
                setFighter(session, target, session[target]);
            }
            break;
        }
        case 'pull': {
            const choices = hexNeighbors(session[target].pos)
                .filter((tile) => tile !== companion.pos && tile !== session[owner].pos && !tileBlocked(session, tile))
                .sort((a, b) => hexDistance(a, companion.pos) - hexDistance(b, companion.pos) || a - b);
            if (choices[0] !== undefined && hexDistance(choices[0], companion.pos) < hexDistance(session[target].pos, companion.pos)) {
                session[target].pos = choices[0];
                setFighter(session, target, session[target]);
            }
            break;
        }
        default: break;
    }
    checkWinner(session);
    return resolution;
}

function reviveSoloCompanion(session: SoloPveSession, companion: SoloPveCompanion): void {
    if (companion.hp > 0 || !companion.reviveAvailable || companion.roundsLeft <= 0) return;
    companion.reviveAvailable = false;
    companion.hp = companionReviveHp(companion.maxHp);
    session.log.push(`${companion.name} revives through Alpha Bond with ${companion.hp} HP.`);
}

function runSoloPveCompanionPhase(session: SoloPveSession, owner: SoloPveSide = 'player'): void {
    const actor=owner==='player'?'companion':'enemyCompanion';
    const target=otherSide(owner);
    const companion=session[actor];
    if (!companion || companion.hp <= 0 || session.status !== 'active') return;
    const effectsBefore = eventSnapshot(session);
    const effectsLogStart = session.log.length;
    for (const effect of session.groundEffects) {
        if (effect.kind === 'occupant') continue;
        if (effect.owner !== (owner==='player'?'p2':'p1') || !effect.tiles.includes(companion.pos)) continue;
        const applied = applyGroundEffectToFighter(companion, effect, session.round);
        session[actor] = Object.assign(companion, applied.fighter);
        session.log.push(...applied.lines);
    }
    const dots = applyDoTs(companion, session.round);
    session[actor] = Object.assign(companion, dots.fighter);
    session.log.push(...dots.lines);
    reviveSoloCompanion(session, companion);
    if (session.log.length > effectsLogStart || companion.hp <= 0) {
        if (companion.hp <= 0) session.log.push(`${companion.name} is knocked out. The fight continues.`);
        appendCompanionEvent(session, effectsBefore, effectsLogStart, 'companionWait', 'Ongoing Effects', actor, undefined, undefined, actor);
        if (companion.hp <= 0) {
            session[actor] = undefined;
            return;
        }
    }
    if (!companionObeys(companion.happiness, companion.loyal, companionRoll(session, companion))) {
        const before = eventSnapshot(session);
        const logStart = session.log.length;
        session.log.push(`${companion.name} ignores your command and holds its position.`);
        appendCompanionEvent(session, before, logStart, 'companionWait', 'Disobey', null, undefined, undefined, actor);
    } else {
        let ap = 100;
        let actions = 0;
        const moveAp = companionMoveAp(companion.speed, MOVE_AP);
        while (ap >= moveAp && actions < MAX_ACTIONS && session.status === 'active' && companion.hp > 0 && !bossHoldRaised(session)) {
            const move = pickCompanionMove(companion.moves, companion.cooldowns, companion.hp / Math.max(1, companion.maxHp),
                companion.statuses.some(status => status.kind === 'negative' && !isGroundCombatStatus(status)),
                companion.signatureReadyAfter === undefined ? undefined : { ordinaryActions: companion.ordinaryActions ?? 0, requiredActions: companion.signatureReadyAfter });
            const selfCast = isCompanionSupportMove(move);
            if (!selfCast && hexDistance(companion.pos, session[target].pos) > COMPANION_RANGE) {
                const candidates = hexNeighbors(companion.pos)
                    .filter((tile) => tile !== session[owner].pos && tile !== session[target].pos && !tileBlocked(session, tile))
                    .sort((a, b) => hexDistance(a, session[target].pos) - hexDistance(b, session[target].pos) || a - b);
                const tile = candidates.find((candidate) => hexDistance(candidate, session[target].pos) < hexDistance(companion.pos, session[target].pos));
                if (tile === undefined) break;
                const before = eventSnapshot(session);
                const logStart = session.log.length;
                companion.pos = tile;
                syncCompanionGroundStatuses(session,owner);
                session.log.push(`${companion.name} closes in on ${session[target].name}.`);
                ap -= moveAp;
                actions += 1;
                appendCompanionEvent(session, before, logStart, 'companionMove', 'Move', 'tile', tile, undefined, actor);
                continue;
            }
            if (ap < BASIC_ATTACK_AP) break;
            const before = eventSnapshot(session);
            const logStart = session.log.length;
            const resolution = companionCast(session, companion, move, owner);
            if (!move?.signature && companion.signatureReadyAfter !== undefined) companion.ordinaryActions = (companion.ordinaryActions ?? 0) + 1;
            ap -= BASIC_ATTACK_AP;
            actions += 1;
            appendCompanionEvent(
                session,
                before,
                logStart,
                'companionMove',
                move?.name ?? 'Basic Strike',
                isCompanionSupportMove(move) ? actor : target,
                undefined,
                resolution, actor,
            );
        }
    }
    const phaseEndBefore = eventSnapshot(session);
    const phaseEndLogStart = session.log.length;
    companion.statuses = tickStatuses(companion, session.round).statuses;
    companion.cooldowns = tickCombatCooldowns(companion.cooldowns);
    companion.roundsLeft -= 1;
    if (companion.roundsLeft <= 0 || companion.hp <= 0) {
        session.log.push(`${companion.name} returns to its scroll.`);
        session[actor] = undefined;
    }
    appendCompanionEvent(session, phaseEndBefore, phaseEndLogStart, 'companionWait', 'Phase End', actor, undefined, undefined, actor);
}

export function endSoloPveTurn(session: SoloPveSession): void {
    if (session.status !== 'active' || (session.activeSide === 'enemy' && bossHoldRaised(session))) return;
    if (session.encounter.kind === 'hollow-gate') session.hollowGateRoundLimit = HOLLOW_GATE_SHINOBI_ROUND_LIMIT;
    const current = session.activeSide;
    const before = session.encounter.kind === 'hollow-gate' ? eventSnapshot(session) : null;
    const logStart = session.log.length, eventRound = session.round;
    try {
        resolveSoloPveTurnEnd(session);
    } finally {
        if (before) {
            const after = eventSnapshot(session), sequence = session.eventSeq + 1;
            appendSoloPveCombatEvent(session, {
                kind: 'system', seq: sequence, round: eventRound, actor: current, target: null,
                action: 'roundEnd', actionName: 'Arena Resolution', before, after,
                log: session.log.slice(logStart), vfx: [], status: session.status,
                winner: session.winner, outcome: session.outcome,
                ...(session.terminalReason ? { terminalReason: session.terminalReason } : {}),
                combat: projectSoloCombatEvent({ session, before, after, sequence, roundBefore: eventRound,
                    actor: current, target: null, actionType: 'roundEnd', applied: true }),
            });
        }
    }
}

function resolveSoloPveTurnEnd(session: SoloPveSession): void {
    const current = session.activeSide;
    if (current === 'enemy') soloPveBossTurnEnd(session);
    // Wound and Drain tick on the fighter whose turn is ending, after they have had
    // the whole turn to Cleanse them (owner ruling 2026-10-05; the same rule as PvP's
    // endTurn in api/pvp/move.ts). They used to tick at the start of the holder's
    // turn, before the holder could act.
    const dots = applyDoTs(fighter(session, current), session.round);
    setFighter(session, current, dots.fighter);
    session.log.push(...dots.lines);
    appendFx(session, current, dots.fx);
    checkWinner(session);
    if (session.status !== 'active') return;
    if (current === 'enemy') {
        const directive = hollowGateDirective(session);
        const hazard = directive ? hollowGateHazardDamage(directive, session.player.pos, session.player.maxHp) : 0;
        if (hazard > 0) {
            session.player = { ...session.player, hp: Math.max(0, session.player.hp - hazard) };
            session.log.push(`${directive!.signature} tears through the marked seal for ${hazard} damage.`);
            checkWinner(session);
            if (session.status !== 'active') return;
        }
    }
    // Statuses age once per round, for both sides together, after the enemy (the
    // round's closer) acts — the same rule as PvP (api/pvp/move.ts endTurn). This
    // used to tick only the fighter whose turn had just ended, so a Reflect,
    // Decrease Damage Taken or Prevent the player cast "for 2 rounds" was gone
    // before the enemy's second turn. Only the combat items had been exempted.
    if (current === 'enemy') {
        setFighter(session, 'enemy', tickStatuses(fighter(session, 'enemy'), session.round));
        setFighter(session, 'player', tickStatuses(fighter(session, 'player'), session.round));
    }
    session.cooldowns[current] = tickCombatCooldowns(session.cooldowns[current]);
    if (current === 'enemy') {
        session.groundEffects = tickGroundEffects(session.groundEffects, session.round);
        setFighter(session, 'player', session.player);
        setFighter(session, 'enemy', session.enemy);
        if (session.companion) {
            syncCompanionGroundStatuses(session);
        }
        if (session.weeklyBossGuard && session.round >= session.weeklyBossGuard.roundBudget) {
            session.terminalReason = 'survived';
            session.status = 'done';
            session.winner = 'player';
            session.outcome = 'win';
            session.log.push(`${session.player.name} outlasts the Weekly Boss assault.`);
            return;
        }
        const roundLimit = hollowGateShinobiRoundLimit(session) ?? MAX_ROUNDS;
        session.round += 1;
        if (session.round <= roundLimit) session.log.push(`--- Round ${session.round} ---`);
        for (const side of ['player', 'enemy'] as const) {
            const currentShield = fighter(session, side);
            const aged = expireShield(currentShield, session.round);
            if (aged !== currentShield) {
                setFighter(session, side, aged);
                session.log.push(`${currentShield.name}'s shield expires.`);
            }
        }
        if (session.companion) {
            const aged = expireShield(session.companion, session.round);
            if (aged !== session.companion) {
                session.companion = aged;
                session.log.push(`${aged.name}'s shield expires.`);
            }
        }
        if (session.round > roundLimit) {
            session.terminalReason = 'round-limit';
            session.status = 'done';
            session.winner = 'enemy';
            session.outcome = 'loss';
            session.log.push('Round limit reached. The encounter is lost.');
            return;
        }
    }
    startTurn(session, otherSide(current));
}

function weatherMult(session: SoloPveSession, jutsu: SoloPveJutsu): number {
    return weatherMultiplier(
        jutsu.weatherElement ?? jutsu.element,
        session.environment.weatherPositiveElement ?? '',
        session.environment.weatherNegativeElement ?? '',
    );
}

function guardedDamageCap(session: SoloPveSession, side: SoloPveSide): number | undefined {
    if (side !== 'enemy') return undefined;
    if (session.weeklyBossGuard && session.weeklyBossGuard.mechanicsEnabled !== false) {
        return weeklyBossGuardedHit(
            Number.MAX_SAFE_INTEGER,
            session.player.maxHp,
            session.weeklyBossGuard.dealtThisTurn,
        );
    }
    if (!session.difficultyGuard) return undefined;
    return pveGuardedEnemyHit(Number.MAX_SAFE_INTEGER, {
        enemyLevel: session.difficultyGuard.enemyLevel,
        playerMaxHp: session.player.maxHp,
        playerHpTurnStart: session.difficultyGuard.playerHpTurnStart,
        dealtThisTurn: session.difficultyGuard.dealtThisTurn,
        playerBody: session.difficultyGuard.playerBody === true,
    });
}

function applyCast(session: SoloPveSession, side: SoloPveSide, jutsu: SoloPveJutsu, damageCap?: number): ResolveJutsuMetadata {
    const self = fighter(session, side);
    const opponent = fighter(session, otherSide(side));
    const guardCap = guardedDamageCap(session, side);
    const effectiveDamageCap = damageCap === undefined
        ? guardCap
        : guardCap === undefined ? damageCap : Math.min(damageCap, guardCap);
    const result = applyJutsu(
        self,
        opponent,
        jutsu as Parameters<typeof applyJutsu>[2],
        weatherMult(session, jutsu) * soloPveDamageMultiplier(session, side, jutsu),
        session.environment.biome,
        session.round,
        effectiveDamageCap,
    );
    setFighter(session, side, result.self);
    setFighter(session, otherSide(side), result.opponent);
    session.log.push(...result.lines);
    appendFx(session, side, result.fx);
    if (side === 'enemy' && session.difficultyGuard) {
        session.difficultyGuard.dealtThisTurn += Math.max(0, Math.floor(result.metadata.damage ?? 0));
    }
    if (side === 'enemy' && session.weeklyBossGuard) {
        session.weeklyBossGuard.dealtThisTurn += Math.max(0, Math.floor(result.metadata.damage ?? 0));
    }
    checkWinner(session);
    return result.metadata;
}

function spendPoison(session: SoloPveSession, side: SoloPveSide, chakra: number, stamina: number): void {
    const value = fighter(session, side);
    const damage = poisonSpendDamage(value, chakra + stamina, session.round);
    if (damage <= 0) return;
    setFighter(session, side, damageCombatHealth(value, damage));
    session.log.push(`${value.name} loses ${damage} HP to Poison for spending resources on jutsu.`);
    checkWinner(session);
}

function jutsuList(value: PvpFighter): SoloPveJutsu[] {
    return Array.isArray(value.character.jutsu) ? value.character.jutsu as SoloPveJutsu[] : [];
}

function equippedItem(value: PvpFighter, itemId: string): SoloPveItem | null {
    const items = Array.isArray(value.character.pvpItems) ? value.character.pvpItems as SoloPveItem[] : [];
    const equipment = value.character.equipment && typeof value.character.equipment === 'object'
        ? value.character.equipment as Record<string, unknown>
        : {};
    const equipped = new Set(Object.values(equipment).map(String));
    return items.find((item) => item.id === itemId && equipped.has(itemId)) ?? null;
}

/** NPC weapons exist only when a host explicitly seals both the hand slot and
 * its resolved item definition. Never infer an item from a profile identity. */
function enemyHandWeapon(session: SoloPveSession): SoloPveItem | null {
    if (session.encounter.kind === 'village-war-garrison'
        || session.enemy.character.pveWeaponPolicy !== CATALOG_CHALLENGE_WEAPON_POLICY) return null;
    const equipment = session.enemy.character.equipment as Record<string, unknown> | undefined;
    const itemId = equipment?.hand;
    if (typeof itemId !== 'string') return null;
    const item = equippedItem(session.enemy, itemId);
    return item && normalizeSlot(item.slot) === 'hand' ? item : null;
}

function normalizeSlot(slot: string | undefined): string {
    if (slot === 'weapon') return 'hand';
    if (slot === 'armor') return 'body';
    if (slot === 'accessory') return 'aura';
    return slot ?? '';
}

function spendItemCharge(session: SoloPveSession, itemId: string, side: SoloPveSide): boolean {
    if (side === 'enemy') {
        const inventory = Array.isArray(session.enemy.character.inventory) ? [...session.enemy.character.inventory] : [];
        const index = inventory.indexOf(itemId);
        if (index < 0) return false;
        inventory.splice(index, 1);
        session.enemy.character.inventory = inventory;
        return true;
    }
    // An item with no sealed charge count is unlimited, which is how unsealed
    // test and legacy sessions behave. A Hold's tool is never that: it must
    // have been sealed with the charges the player really holds, or it cannot
    // be used at all.
    if (session.itemCharges[itemId] === undefined) return !isBossHoldBreaker(session, itemId);
    if (session.itemCharges[itemId] <= 0) return false;
    session.itemCharges[itemId] -= 1;
    session.itemsUsed[itemId] = (session.itemsUsed[itemId] ?? 0) + 1;
    return true;
}

// Zone timing is PvP's (api/pvp/move.ts): the zone recurs from next round at the start of
// each of the victim's turns, for two of their turns. The player always opens the round,
// so a player zone also bites the enemy right away (the enemy has not acted yet) and that
// pulse counts as the first of the two. An enemy zone has no such pulse, because the
// player has already acted this round. The old version pulsed every cast at once and aged
// every zone at each round end, so an enemy zone reached the player for one turn only.
function addGroundEffect(session: SoloPveSession, side: SoloPveSide, jutsu: SoloPveJutsu, plan: JutsuActionPlan): void {
    if (plan.groundKind === 'occupant') {
        addOccupantTile(session, side, jutsu, plan);
        return;
    }
    const opponent = fighter(session, 'enemy');
    const effect: PvpGroundEffect = {
        ...createCanonicalGroundEffect({
            id: `${session.sessionId}:${session.eventSeq + 1}:${side}:${jutsu.id}`,
            owner: side === 'player' ? 'p1' : 'p2',
            name: jutsu.name,
            plan,
            bloodlineRank: jutsu.bloodlineRank,
        }),
        activeRound: session.round + 1,
        castPulseConsumed: side === 'player' && plan.footprint.includes(opponent.pos),
    };
    // Registered before the pulse: setFighter reconciles zone statuses against the
    // live zones and would strip a pulse from a zone it cannot find.
    session.groundEffects.push(effect);
    session.log.push(`${jutsu.name} creates a ground effect across ${effect.tiles.length} hexes for 2 rounds.`);
    if (side === 'player') {
        const applied = applyGroundEffectToFighter(opponent, effect, session.round, true);
        setFighter(session, 'enemy', applied.fighter);
        session.log.push(...applied.lines);
    }
}

// A 40-AP buff tile on one hex: whoever stands on it holds its buff, at once.
// Its lifetime matches a hostile zone's (activeRound + tickGroundEffects).
function addOccupantTile(session: SoloPveSession, side: SoloPveSide, jutsu: SoloPveJutsu, plan: JutsuActionPlan): void {
    const effect: PvpGroundEffect = {
        ...createCanonicalGroundEffect({
            id: `${session.sessionId}:${session.eventSeq + 1}:${side}:${jutsu.id}`,
            owner: side === 'player' ? 'p1' : 'p2',
            name: jutsu.name,
            plan,
            bloodlineRank: jutsu.bloodlineRank,
        }),
        activeRound: session.round + 1,
    };
    session.groundEffects.push(effect);
    session.log.push(`${jutsu.name} turns hex ${effect.tiles[0]} into a buff tile for 2 rounds.`,
        ...buffTileBlockedLines([session.player, session.enemy, ...(session.companion ? [session.companion] : [])], effect, session.round));
    setFighter(session, 'player', session.player);
    setFighter(session, 'enemy', session.enemy);
    syncCompanionGroundStatuses(session);
}

// A damaging field hits once on cast, on either side's turn, then lays the zone.
// addGroundEffect reads the post-hit enemy, because Push can leave the zone.
function castGroundField(session: SoloPveSession, side: SoloPveSide, jutsu: SoloPveJutsu, plan: JutsuActionPlan): CombatResolutionFacts | undefined {
    // Poison-on-spend can already have ended the fight before the hit resolves.
    const hit = plan.hitsOpponent && session.status === 'active' ? groundFieldOpeningHit(jutsu) : null;
    let resolution: CombatResolutionFacts | undefined;
    if (hit) {
        session.log.push(`${jutsu.name} catches ${fighter(session, otherSide(side)).name}!`);
        resolution = resolutionFacts(applyCast(session, side, hit));
    }
    if (session.status !== 'done') addGroundEffect(session, side, jutsu, plan);
    return resolution;
}

function payJutsuResources(session: SoloPveSession, side: SoloPveSide, chakra: number, stamina: number): void {
    const updated = fighter(session, side);
    setFighter(session, side, {
        ...updated,
        chakra: Math.max(0, updated.chakra - chakra),
        stamina: Math.max(0, updated.stamina - stamina),
    });
    spendPoison(session, side, chakra, stamina);
}

type DirectActionResult = { applied: boolean; reason?: string; resolution?: CombatResolutionFacts };

// The target changes how damage resolves, but both sides use the same command.
function basicAttackBlock(session: SoloPveSession, side: SoloPveSide, targetPos: number): string | undefined {
    if (!canAct(session, side, BASIC_ATTACK_AP)) return 'cannot-act';
    const actor = fighter(session, side);
    if (hexDistance(actor.pos, targetPos) > 1) return 'out-of-range';
    if (actor.stamina < BASIC_ATTACK_STAMINA) return 'no-stamina';
}

function finishBasicAttack(session: SoloPveSession, side: SoloPveSide, resolution: CombatResolutionFacts): DirectActionResult {
    const updated = fighter(session, side);
    setFighter(session, side, { ...updated, stamina: Math.max(0, updated.stamina - BASIC_ATTACK_STAMINA) });
    spendAction(session, side, BASIC_ATTACK_AP);
    return { applied: true, resolution };
}

function resolutionFacts(metadata: ResolveJutsuMetadata): CombatResolutionFacts {
    return {
        rawDamage: metadata.rawDamage,
        resolvedDamage: metadata.damage,
        baseDamage: metadata.baseDamage,
        effectiveDR: metadata.effectiveDR,
        healing: metadata.healing,
        shielding: metadata.shieldGain,
    };
}

function applyJutsuAction(session: SoloPveSession, side: SoloPveSide, action: Extract<SoloPveAction, { type: 'jutsu' }>): DirectActionResult {
    const self = fighter(session, side);
    const opponent = fighter(session, otherSide(side));
    const jutsu = jutsuList(self).find((entry) => entry.id === action.jutsuId);
    if (!jutsu) return { applied: false, reason: 'no-jutsu' };
    const tile = action.tile === undefined ? undefined : Math.floor(action.tile);
    const plan = jutsuActionPlan(session, side, jutsu, tile);
    if (!plan.accepted) return { applied: false, reason: plan.rejection };

    // castHeaderLine owns the %user/%target substitution so a SELF cast
    // resolves %target to its CASTER, not the enemy.
    session.log.push(castHeaderLine(jutsu, self.name, opponent.name, self.character));
    let resolution: CombatResolutionFacts | undefined;

    // PvP pays a tile-target cast before movement/impact resolution. Preserve
    // that ordering so Poison-on-spend and any self heal/shield on the same cast
    // observe the same fighter state in both runtimes.
    if (plan.move || plan.groundTarget) payJutsuResources(session, side, plan.chakraCost, plan.staminaCost);

    if (plan.move) {
        setFighter(session, side, { ...fighter(session, side), pos: plan.targetTile! });
        // The grid labels tiles from 1 ("Tile 56"); the log names the same tile, not the 0-based index.
        session.log.push(`${self.name} dashes to Tile ${plan.targetTile! + 1}.`);
        if (plan.createsGroundEffect && plan.groundKind === 'occupant') {
            addOccupantTile(session, side, jutsu, plan);
        } else if (plan.createsGroundEffect) {
            resolution = castGroundField(session, side, jutsu, plan);
        } else if (plan.method === 'AOE_CIRCLE') {
            if (plan.hitsOpponent) {
                session.log.push(`Ring impact catches ${opponent.name}!`);
                resolution = resolutionFacts(applyCast(session, side, { ...jutsu, tags: (jutsu.tags ?? []).filter((tag) => canonicalTagName(tag.name) !== 'Move') }));
            } else {
                session.log.push(`${opponent.name} is outside the impact area.`);
            }
        } else {
            const secondaryTags = (jutsu.tags ?? []).filter((tag) => {
                const tagName = canonicalTagName(tag.name);
                return tagName !== 'Move'
                    && tagName !== 'Pierce'
                    && !REQUIRES_DAMAGE_TAGS.has(tagName);
            });
            if (secondaryTags.length > 0) {
                // SINGLE movement owns relocation, but authored secondary tags
                // still resolve. Keep direct damage at zero so a remote target
                // cannot be hit by a dash with no impact footprint. This mirrors
                // the authoritative PvP movement branch.
                resolution = resolutionFacts(applyCast(session, side, {
                    ...jutsu,
                    effectPower: 0,
                    tags: secondaryTags,
                }, 0));
            }
        }
    } else if (plan.groundTarget) {
        if (plan.createsGroundEffect) {
            resolution = castGroundField(session, side, jutsu, plan);
        } else {
            if (plan.method === 'AOE_CIRCLE' && plan.hitsOpponent) {
                session.log.push(`Area burst catches ${opponent.name}!`);
                resolution = resolutionFacts(applyCast(session, side, jutsu));
            } else {
                session.log.push(`${opponent.name} is outside the impact area.`);
            }
        }
    } else {
        resolution = resolutionFacts(applyCast(session, side, jutsu));
        payJutsuResources(session, side, plan.chakraCost, plan.staminaCost);
    }

    if (plan.cooldown > 0) session.cooldowns[side][jutsu.id] = plan.cooldown;
    session.ap[side] = Math.max(0, session.ap[side] - plan.effectiveApCost);
    session.actionsThisTurn += 1;
    checkWinner(session);
    return { applied: true, ...(resolution ? { resolution } : {}) };
}

function resolveDirectAction(session: SoloPveSession, side: SoloPveSide, action: SoloPveAction, opts: SoloPveEngineOptions): DirectActionResult {
    const self = fighter(session, side);
    const opponent = fighter(session, otherSide(side));
    if (session.status !== 'active') return { applied: false, reason: 'session-done' };
    if (session.activeSide !== side && !(side === 'player' && action.type === 'abandon' && bossHoldRaised(session))) {
        return { applied: false, reason: 'not-your-turn' };
    }

    if (action.type === 'summon') {
        const field=side==='player'?'companion':'enemyCompanion';
        const pending=side==='player'?'pendingCompanion':'pendingEnemyCompanion';
        if(side==='enemy'&&!session[pending])return {applied:false,reason:'enemy-cannot-summon'};
        const seal=session[pending];
        if (!seal) return { applied: false, reason: session[field] ? 'already-summoned' : 'no-companion' };
        const summonAp = sealedPetSummonApCost(seal, self.character);
        if (session.ap[side] < summonAp) return { applied: false, reason: 'insufficient-ap' };
        const spot = hexNeighbors(self.pos)
            .sort((a, b) => a - b)
            .find((tile) => tile !== opponent.pos && !tileBlocked(session, tile));
        if (spot === undefined) return { applied: false, reason: 'no-space' };
        session.ap[side] -= summonAp;
        session[field] = {
            name: seal.name,
            hp: seal.hp,
            maxHp: seal.hp,
            chakra: 999,
            maxChakra: 999,
            stamina: 999,
            maxStamina: 999,
            shield: 0,
            statuses: [],
            character: { companion: true, visual: seal.petId, ...(seal.speciesId ? { companionSpecies: seal.speciesId } : {}), specialty: 'Taijutsu', level: 1, stats:
                seal.rulesetVersion === 'progression-v3' ? {
                    taijutsuDefense: seal.defense ?? 0, bukijutsuDefense: seal.defense ?? 0,
                    ninjutsuDefense: seal.spDefense ?? 0, genjutsuDefense: seal.spDefense ?? 0,
                } : {} },
            pos: spot,
            petId: seal.petId,
            ...(seal.reviveOnce ? { reviveAvailable: true } : {}),
            ...(seal.speed !== undefined ? { speed: seal.speed } : {}),
            ...(seal.rulesetVersion === 'progression-v3' ? { signatureReadyAfter: 2, ordinaryActions: 0 } : {}),
            ...(seal.rulesetVersion === 'progression-v3' ? { defense: seal.defense, spDefense: seal.spDefense, referenceHp: seal.referenceHp } : {}),
            baseDamage: seal.damage,
            happiness: seal.happiness,
            loyal: seal.loyal,
            moves: structuredClone(seal.moves),
            cooldowns: {},
            roundsLeft: COMPANION_FIELD_ROUNDS,
            pveGearId: seal.pveGearId,
        };
        session[pending] = undefined;
        if(side==='player')session.companionUsage = {
            petId: seal.petId,
            ...(seal.pveGearId ? { pveGearId: seal.pveGearId } : {}),
            ...(seal.consumableId ? { consumableId: seal.consumableId } : {}),
        };
        session.log.push(`${self.name} summons ${seal.name}!`);
        const healPct = companionHealOnSummonPct(seal.pveGearId) + companionConsumableHealPct(seal.consumableId);
        if (healPct > 0) {
            const heal = Math.max(1, Math.floor(self.maxHp * healPct / 100));
            const restored = Math.min(heal, Math.max(0, self.maxHp - self.hp));
            setFighter(session, side, { ...self, hp: Math.min(self.maxHp, self.hp + heal) });
            session.log.push(`${seal.name}'s bond restores ${restored} HP to ${self.name}.`);
        }
        return { applied: true };
    }
    if (action.type === 'wait') {
        session.log.push(`${self.name} ends the turn.`);
        if (session.encounter.kind !== 'hollow-gate') endSoloPveTurn(session);
        return { applied: true };
    }
    if (action.type === 'move') {
        if (!canAct(session, side, MOVE_AP)) return { applied: false, reason: 'cannot-act' };
        const tile = Math.floor(action.tile);
        if (tile < 0 || tile >= GRID_W * GRID_H || !hexNeighbors(self.pos).includes(tile)) return { applied: false, reason: 'invalid-move' };
        if (tile === opponent.pos || tileBlocked(session, tile)) return { applied: false, reason: 'occupied' };
        setFighter(session, side, { ...self, pos: tile });
        spendAction(session, side, MOVE_AP);
        session.log.push(`${self.name} moves.`);
        return { applied: true };
    }
    if (action.type === 'basicAttack') {
        if (action.target) return strikeFieldCompanion(session, side, action.target);
        const reason = basicAttackBlock(session, side, opponent.pos);
        if (reason) return { applied: false, reason };
        const specialty = typeof self.character.specialty === 'string' ? self.character.specialty : 'Ninjutsu';
        const basic: SoloPveJutsu = { id: 'basic-attack', name: 'Basic Attack', type: specialty, effectPower: 10, ap: BASIC_ATTACK_AP, range: 1, tags: [] };
        session.log.push(`${self.name} uses Basic Attack:`);
        return finishBasicAttack(session, side, resolutionFacts(applyCast(session, side, basic)));
    }
    if (action.type === 'basicHeal') {
        if (!canAct(session, side, BASIC_HEAL_AP) || (session.cooldowns[side].basicHeal ?? 0) > 0) return { applied: false, reason: 'cannot-act' };
        if (self.chakra < BASIC_HEAL_CHAKRA) return { applied: false, reason: 'no-chakra' };
        const amount = Math.min(Math.max(0, self.maxHp - self.hp), Math.max(1, Math.floor(self.maxHp * 0.1)));
        setFighter(session, side, { ...self, hp: Math.min(self.maxHp, self.hp + amount), chakra: self.chakra - BASIC_HEAL_CHAKRA });
        session.cooldowns[side].basicHeal = 5;
        spendAction(session, side, BASIC_HEAL_AP);
        session.log.push(`${self.name} uses Basic Heal, restoring ${amount} HP.`);
        return { applied: true };
    }
    if (action.type === 'clear') {
        if (!canAct(session, side, CLEAR_AP) || (session.cooldowns[side].clear ?? 0) > 0) return { applied: false, reason: 'cannot-act' };
        if (hexDistance(self.pos, opponent.pos) > BASIC_CLEAR_RANGE) return { applied: false, reason: 'out-of-range' };
        const blocked = activeStatuses(opponent, session.round).some((status) => status.name === 'Clear Prevent');
        const cleared = removeActiveCombatStatusesByKind(opponent.statuses, 'positive', session.round);
        if (!blocked) {
            setFighter(session, otherSide(side), { ...opponent, shield: 0, statuses: cleared.statuses });
        }
        session.cooldowns[side].clear = 10;
        spendAction(session, side, CLEAR_AP);
        session.log.push(blocked ? `${opponent.name}'s Clear Prevent blocks the clear.` : `Clear: removed ${cleared.removed.length ? cleared.removed.map(status => status.name).join(', ') : 'no positive effects'} from ${opponent.name}${opponent.shield > 0 ? ' and broke their shield' : ''}.${groundStatusRemovalNote(opponent.statuses, 'positive')}`);
        return { applied: true };
    }
    if (action.type === 'cleanse') {
        if (!canAct(session, side, CLEANSE_AP) || (session.cooldowns[side].cleanse ?? 0) > 0) return { applied: false, reason: 'cannot-act' };
        const committedApCost = actionCost(session, side, CLEANSE_AP);
        const blocked = activeStatuses(self, session.round).some((status) => status.name === 'Cleanse Prevent');
        const cleansed = removeCombatStatusesByKind(self.statuses, 'negative');
        if (!blocked) {
            // Pending debuffs too, as in PvP: a Wound or Drain cast earlier this round
            // is gone before it ever ticks.
            setFighter(session, side, { ...self, statuses: cleansed.statuses });
        }
        session.cooldowns[side].cleanse = 10;
        session.ap[side] = Math.max(0, session.ap[side] - committedApCost);
        session.actionsThisTurn += 1;
        session.log.push(blocked ? `${self.name}'s Cleanse Prevent blocks the cleanse.` : `Cleanse: removed ${cleansed.removed.length ? cleansed.removed.map(status => status.name).join(', ') : 'no negative effects'} from ${self.name}.${groundStatusRemovalNote(self.statuses, 'negative')}`);
        return { applied: true };
    }
    if (action.type === 'jutsu') {
        return applyJutsuAction(session, side, action);
    }
    if (action.type === 'weapon') {
        const item = equippedItem(self, action.itemId);
        const slot = normalizeSlot(item?.slot);
        if (!item || (slot !== 'hand' && slot !== 'thrown')) return { applied: false, reason: 'no-weapon' };
        const cost = Math.max(1, Number(item.apCost ?? 40));
        const range = Math.max(1, Number(item.weaponRange ?? (slot === 'thrown' ? 4 : 1)));
        // 'weapon:' prefixed so it can't collide with a jutsu cooldown sharing
        // this same flat cooldowns map — mirrors api/pvp/move.ts.
        const cooldownKey = `weapon:${item.id ?? item.name ?? 'weapon'}`;
        const cooldown = Math.max(0, Math.floor(Number(item.weaponCooldown ?? 5)));
        if (!canAct(session, side, cost)) return { applied: false, reason: 'cannot-act' };
        if ((session.cooldowns[side][cooldownKey] ?? 0) > 0) return { applied: false, reason: 'on-cooldown' };
        if (hexDistance(self.pos, opponent.pos) > range) return { applied: false, reason: 'out-of-range' };
        if (slot === 'thrown' && !spendItemCharge(session, item.id ?? '', side)) return { applied: false, reason: 'out-of-item' };
        const tags = item.weaponTags?.length ? item.weaponTags : item.weaponEffect ? [{ name: item.weaponEffect, percent: item.weaponEffectValue }] : [];
        const weapon: SoloPveJutsu = {
            id: `weapon-${item.id ?? 'equipped'}`,
            name: item.name ?? 'Weapon Attack',
            type: 'Bukijutsu',
            effectPower: Number(item.weaponEp ?? 15),
            ap: cost,
            range,
            element: item.weaponElement,
            tags,
            isUtility: false,
            weaponSwing: true,
            namedWeaponSwing: isForgedNamedWeaponId(item.id),
            catalogWeaponFlat: catalogWeaponFlatTags(item.id, item),
            suppressBloodline: !characterOwnsElement(self.character, item.weaponElement),
        };
        session.log.push(`${self.name} uses ${weapon.name}:`);
        // The Hold breaks before the hit resolves, so this hit can end the fight.
        breakBossHold(session, side, item.id);
        const resolution = resolutionFacts(applyCast(session, side, weapon));
        if (cooldown > 0) session.cooldowns[side][cooldownKey] = cooldown;
        spendAction(session, side, cost);
        return { applied: true, resolution };
    }
    if (action.type === 'item') {
        const item = equippedItem(self, action.itemId);
        const slot = normalizeSlot(item?.slot);
        if (!item || slot === 'hand' || slot === 'thrown') return { applied: false, reason: 'no-item' };
        const cost = Math.max(1, Number(item.apCost ?? 35));
        // 'item:' prefixed — see the matching note on the weapon branch above.
        const cooldownKey = `item:${item.id ?? item.name ?? 'item'}`;
        const cooldown = Math.max(0, Math.floor(Number(item.weaponCooldown ?? 0)));
        if (!canAct(session, side, cost)) return { applied: false, reason: 'cannot-act' };
        if ((session.cooldowns[side][cooldownKey] ?? 0) > 0) return { applied: false, reason: 'on-cooldown' };
        if (!spendItemCharge(session, item.id ?? '', side)) return { applied: false, reason: 'out-of-item' };
        // Read before the break: once a chained Hold has risen, the tool just used no longer names it.
        const holdTool = isBossHoldBreaker(session, item.id);
        breakBossHold(session, side, item.id);
        const restoreChakra = Math.max(0, Number(item.restoreChakra ?? 0));
        const restoreStamina = Math.max(0, Number(item.restoreStamina ?? 0));
        let resolution: CombatResolutionFacts | undefined;
        if ((restoreChakra > 0 || restoreStamina > 0) && !item.weaponEffect && !item.weaponTags?.length) {
            setFighter(session, side, {
                ...self,
                chakra: Math.min(self.maxChakra, self.chakra + restoreChakra),
                stamina: Math.min(self.maxStamina, self.stamina + restoreStamina),
            });
            session.log.push(`${self.name} uses ${item.name ?? 'an item'}: restores ${Math.min(restoreChakra, Math.max(0, self.maxChakra - self.chakra))} chakra and ${Math.min(restoreStamina, Math.max(0, self.maxStamina - self.stamina))} stamina.`);
        } else if (item.id === 'item-attack-pill' || item.id === 'item-defense-pill' || item.id === 'item-smoke-bomb') {
            const smoke = item.id === 'item-smoke-bomb';
            // Like every other tag, the effect starts next round (matching
            // api/pvp/move.ts). Item statuses age at the round's end for both
            // sides (endSoloPveTurn), so they cover whole rounds either way.
            const activeRound = session.round + 1;
            const status: PvpStatus = smoke
                ? { name: 'Decrease Damage Given', source: item.id, rounds: 1, percent: 100, kind: 'negative', activeRound }
                : item.id === 'item-attack-pill'
                    ? { name: 'Increase Damage Given', source: item.id, rounds: 2, percent: 15, kind: 'positive', activeRound }
                    : { name: 'Decrease Damage Taken', source: item.id, rounds: 2, percent: 15, kind: 'positive', activeRound };
            for (const recipient of (smoke ? ['player', 'enemy'] : [side]) as SoloPveSide[]) {
                const target = fighter(session, recipient);
                setFighter(session, recipient, {
                    ...target,
                    statuses: addCombatStatus(target.statuses, status, {
                        isStackable: (name) => STACKABLE_STATUS.has(name),
                        currentRound: session.round,
                    }),
                });
            }
            session.log.push(`${self.name} uses ${item.name ?? 'an item'}: ${smoke
                ? 'next round, both fighters deal 0 direct-hit damage.'
                : item.id === 'item-attack-pill'
                    ? 'deals 15% more damage for 2 rounds, starting next round.'
                    : 'takes 15% less direct-hit damage for 2 rounds, starting next round.'}`);
        } else if (holdTool && !item.weaponTags?.length && !item.weaponEffect) {
            // A Hold's tool that is shown or read out, not thrown (a forged order).
            // Breaking the Hold is all it does. Without this it would fall to the
            // plain-item default below and heal whoever used it.
            session.log.push(`${self.name} uses ${item.name ?? 'the quest tool'}.`);
        } else {
            const tags = item.weaponTags?.length ? item.weaponTags : item.weaponEffect ? [{ name: item.weaponEffect, percent: item.weaponEffectValue }] : [{ name: 'Heal' }];
            // weaponSwing: true mirrors the PvP item fix (api/pvp/move.ts) — a
            // combat item has no jutsuMastery row either, so its percent-based
            // tags would otherwise resolve at mastery 0 instead of the item's
            // authored value.
            const itemJutsu: SoloPveJutsu = { id: `item-${item.id ?? 'equipped'}`, name: item.name ?? 'Item', type: 'Ninjutsu', target: 'SELF', isUtility: true, effectPower: Number(item.weaponEp ?? 10), ap: cost, range: 0, weaponSwing: true, tags };
            session.log.push(`${self.name} uses ${itemJutsu.name}:`);
            resolution = resolutionFacts(applyCast(session, side, itemJutsu));
            if (item.weaponEffectTarget === 'both' && item.weaponEffect === 'Decrease Damage Given') {
                const updated = fighter(session, side);
                const percent = Math.max(0, Number(item.weaponEffectValue ?? 0));
                setFighter(session, side, {
                    ...updated,
                    statuses: addCombatStatus(updated.statuses, {
                        name: 'Decrease Damage Given', rounds: 1, percent, kind: 'negative',
                    }, { isStackable: (name) => STACKABLE_STATUS.has(name) }),
                });
                session.log.push(`Smoke: ${updated.name} also deals ${percent}% less damage for 1 round.`);
            }
        }
        if (cooldown > 0) session.cooldowns[side][cooldownKey] = cooldown;
        spendAction(session, side, cost);
        return { applied: true, ...(resolution ? { resolution } : {}) };
    }
    if (action.type === 'flee') {
        if (session.encounter.kind === 'hollow-gate' && session.encounter.metadata?.noRetreat === true) {
            return { applied: false, reason: 'retreat-sealed' };
        }
        if (!canAct(session, side, 100)) return { applied: false, reason: 'cannot-act' };
        const hpCost = Math.max(1, Math.floor(self.maxHp * 0.1));
        setFighter(session, side, { ...self, hp: Math.max(0, self.hp - hpCost) });
        spendAction(session, side, 100);
        if (opts.escapeSucceeds?.() === true) {
            session.terminalReason = 'escaped';
            session.status = 'done';
            session.winner = 'enemy';
            session.outcome = 'fled';
            session.log.push(`${self.name} escapes, losing ${hpCost} HP.`);
        } else {
            session.log.push(`${self.name} fails to escape and loses ${hpCost} HP.`);
            checkWinner(session);
            if (session.status === 'active' && session.encounter.kind !== 'hollow-gate') endSoloPveTurn(session);
        }
        return { applied: true };
    }
    if (action.type === 'abandon') {
        session.terminalReason = 'abandoned';
        // Abandon is an explicit terminal forfeit, not an escape attempt. It is
        // deliberately independent of AP and the sealed flee roll so closing an
        // unresolved battle can always settle exactly once. The same 10% max-HP
        // physical cost as an escape attempt is retained; loss settlement owns
        // any additional defeat/hospital consequences for the host mode.
        const hpCost = Math.max(1, Math.floor(self.maxHp * 0.1));
        setFighter(session, side, { ...self, hp: Math.max(0, self.hp - hpCost) });
        session.status = 'done';
        session.winner = 'enemy';
        session.outcome = 'loss';
        session.log.push(`${self.name} abandons the encounter, forfeiting the fight and losing ${hpCost} HP.`);
        return { applied: true };
    }
    return { applied: false, reason: 'unknown-action' };
}

function directAction(
    session: SoloPveSession,
    side: SoloPveSide,
    action: SoloPveAction,
    opts: SoloPveEngineOptions,
    mode: 'record' | 'preview' = 'record',
): { applied: boolean; reason?: string; event?: SoloPveCombatEvent | SoloPveRejectionEvent } {
    // Planner branches use the resolved state, never the replay or achievement
    // history. Wait and flee keep their full end-of-turn handling below.
    const preview = mode === 'preview' && action.type !== 'wait' && action.type !== 'flee';
    const before = preview ? null : eventSnapshot(session);
    const eventRound = session.round;
    const shrineSupport = side === 'enemy' && isShrineSupportAction(session, action);
    const identity = actionIdentity(session, side, action);
    const target = eventTarget(session, side, action);
    const logStart = session.log.length;
    const result = resolveDirectAction(session, side, action, opts);
    if (!result.applied) {
        if (!before) return result;
        const after = eventSnapshot(session);
        return {
            ...result,
            event: {
                kind: 'rejected',
                round: eventRound,
                actor: side,
                action: action.type,
                ...identity,
                ...('tile' in action && action.tile !== undefined ? { tile: action.tile } : {}),
                reason: result.reason ?? 'rejected',
                combat: projectSoloCombatEvent({
                    session, before, after, sequence: null, roundBefore: eventRound,
                    actor: side, target, actionType: action.type, actionId: identity.actionId,
                    ...('tile' in action && action.tile !== undefined ? { tile: action.tile } : {}),
                    applied: false, rejectionReason: result.reason ?? 'rejected',
                }),
            },
        };
    }

    if (shrineSupport && session.shrineAi) {
        session.shrineAi.lastSupportRound = eventRound;
        if (action.type === 'basicHeal') session.shrineAi.healsUsed++;
        if (session.shrineAi.supportLimit !== undefined) session.shrineAi.supportsUsed = (session.shrineAi.supportsUsed ?? 0) + 1;
    }
    setFighter(session, 'player', session.player);
    setFighter(session, 'enemy', session.enemy);
    if (session.companion) {
        syncCompanionGroundStatuses(session);
    }
    // A threshold Hold floors the boss first, so a big hit cannot carry it past
    // the Hold into a later form. Then enter a crossed boss form once the
    // action has fully resolved, so the transformation lands in this action's
    // event and nothing overwrites it.
    guardBossHoldLethal(session);
    syncSoloPveBossForms(session);

    if (!before) {
        // Further actions in this branch use the next sequence for effect IDs.
        session.eventSeq++;
        return result;
    }

    const actionLog = session.log.slice(logStart);
    const vfx = jutsuVfx(
        session,
        side,
        action,
        action.type === 'jutsu' && fighter(session, otherSide(side)).hp <= 0,
    );
    if (actionLog.some((line) => line.endsWith('Poison damage from exertion.')
        || line.endsWith('HP to Poison for spending resources on jutsu.'))) {
        vfx.push({ key: 'poisonCloud', target: side, anchor: 'caster' });
    }
    const after = eventSnapshot(session);
    const sequence = session.eventSeq + 1;
    const event: SoloPveCombatEvent = {
        kind: 'action',
        seq: sequence,
        round: eventRound,
        actor: side,
        target,
        action: action.type,
        ...identity,
        ...('tile' in action && action.tile !== undefined ? { tile: action.tile } : {}),
        before,
        after,
        log: actionLog,
        vfx,
        status: session.status,
        winner: session.winner,
        outcome: session.outcome,
        ...(session.terminalReason ? { terminalReason: session.terminalReason } : {}),
        combat: projectSoloCombatEvent({
            session, before, after, sequence, roundBefore: eventRound,
            actor: side, target, actionType: action.type, actionId: identity.actionId,
            ...('tile' in action && action.tile !== undefined ? { tile: action.tile } : {}),
            applied: true,
            ...(result.resolution ? { resolution: result.resolution } : {}),
        }),
    };
    appendSoloPveCombatEvent(session, event);
    session.log = trimPvpLog(session.log);
    if (session.encounter.kind === 'hollow-gate' && session.status === 'active'
        && (action.type === 'wait' || action.type === 'flee')) endSoloPveTurn(session);
    return { ...result, event };
}

function aiTileForJutsu(session: SoloPveSession, jutsu: SoloPveJutsu): number | undefined {
    if (jutsu.target !== 'EMPTY_GROUND' && !hasMoveTag(jutsu)) return undefined;
    // A buff tile serves whoever stands on it, so an AI lays it under its own
    // feet. Placed near its foe, as other ground jutsu are, it would hand the
    // buff to the player. A dashing buff tile lands like any other dash.
    if (isOccupantGroundJutsu(jutsu) && !hasMoveTag(jutsu)) return session.enemy.pos;
    if (isDamagingAiGapCloser(jutsu)) return aiGapCloserLandingTile({
        jutsu, from: session.enemy.pos, target: session.player.pos, width: GRID_W, height: GRID_H,
        blocked: tile => !validOpenTile(session, 'enemy', tile, Math.max(1, Number(jutsu.range) || 4)),
    });
    if (isAiFlicker(jutsu)) {
        const sealed = activeStatuses(session.enemy, session.round).some(s => s.name === 'Elemental Seal');
        const remaining = session.ap.enemy - actionCost(session,'enemy',Number(jutsu.ap ?? 20));
        // A partial turn must not turn an authored ranged role into melee.
        // The approach preview still requires a payable follow-up before moving.
        const preserveSignatureReach = session.encounter.kind === 'mission' && session.enemy.character.missionTactics === true
            && !pveEasyBandHoldsBurst(aiBandLevel(session.enemy.character), session.round);
        const kit = jutsuList(session.enemy).filter(j => (session.cooldowns.enemy[j.id] ?? 0) <= 0
            && (!sealed || !['Earth','Wind','Water','Lightning','Fire'].includes(String(j.element)))
            && (preserveSignatureReach || actionCost(session,'enemy',Number(j.ap ?? 40)) <= remaining)
            && Number(j.chakraCost ?? 0) + Number(jutsu.chakraCost ?? 0) <= session.enemy.chakra
            && Number(j.staminaCost ?? 0) + Number(jutsu.staminaCost ?? 0) <= session.enemy.stamina);
        const reach = aiRangedAttackReach(kit);
        if (reach <= 1 && remaining < actionCost(session,'enemy',BASIC_ATTACK_AP)) return undefined;
        return aiApproachLandingTile({ range: Math.max(1, Number(jutsu.range) || 5), reach,
            from: session.enemy.pos, target: session.player.pos, width: GRID_W, height: GRID_H,
            blocked: tile => !validOpenTile(session, 'enemy', tile, Math.max(1, Number(jutsu.range) || 5)) });
    }
    const range = Math.max(1, Number(jutsu.range) || 4);
    const method = normalizedMethod(jutsu);
    // Rank by hit, distance and then tile number. Visiting tiles in index
    // order keeps the first tie without sorting or repeatedly tracing a ring.
    let best: number | undefined;
    let bestHit = -1;
    let bestDistance = Infinity;
    for (let tile = 0; tile < GRID_W * GRID_H; tile++) {
        if (!validOpenTile(session, 'enemy', tile, range)) continue;
        const distance = hexDistance(tile, session.player.pos);
        const hit = Number(method === 'AOE_CIRCLE' ? hexNeighbors(tile).includes(session.player.pos)
            : distance <= (method === 'AOE_SPIRAL' ? SPIRAL_RADIUS : 1));
        if (hit > bestHit || (hit === bestHit && distance < bestDistance)) {
            best = tile;
            bestHit = hit;
            bestDistance = distance;
            if (hit && distance === 1) break; // The occupied player tile is never open.
        }
    }
    return best;
}

type AiJutsuCandidate = { jutsu: SoloPveJutsu; tile?: number; score: number };

function statusCount(value: PvpFighter): number {
    return activeStatuses(value, Number.MAX_SAFE_INTEGER).length;
}

function aiJutsuScore(session: SoloPveSession, jutsu: SoloPveJutsu, tile: number | undefined, smart: boolean): number {
    const self = structuredClone(session.enemy);
    const opponent = structuredClone(session.player);
    const method = normalizedMethod(jutsu);
    const move = hasMoveTag(jutsu);
    let afterSelf = self;
    let afterOpponent = opponent;
    let score = Number(jutsu.effectPower ?? 0);

    if (isOccupantGroundJutsu(jutsu) && tile !== undefined) {
        // Score a buff tile by the buff the AI gains standing on it. Laid
        // underfoot, it is only worth casting from where the AI will fight;
        // otherwise its next step toward the foe walks straight off it.
        if (!move && hexDistance(self.pos, opponent.pos) > aiRangedAttackReach(jutsuList(self))) return -2_000;
        if (move) score += Math.max(0, hexDistance(self.pos, opponent.pos) - hexDistance(tile, opponent.pos)) * 8;
        afterSelf = { ...self, pos: move ? tile : self.pos };
        const plan = jutsuActionPlan(session, 'enemy', jutsu, tile);
        if (plan.accepted && plan.createsGroundEffect) {
            const tileEffect: PvpGroundEffect = {
                ...createCanonicalGroundEffect({ id: 'ai-preview', owner: 'p2', name: jutsu.name, plan, bloodlineRank: jutsu.bloodlineRank }),
            };
            afterSelf = applyOccupantGroundEffect(afterSelf, tileEffect, session.round).fighter;
        }
        if (session.groundEffects.some((effect) => effect.kind === 'occupant' && effect.owner === 'p2' && effect.name === jutsu.name)) score -= 35;
    } else if (move && tile !== undefined) {
        afterSelf.pos = tile;
        const catches = method === 'AOE_CIRCLE' && hexNeighbors(tile).includes(opponent.pos);
        const spiralPlan = method === 'AOE_SPIRAL' ? jutsuActionPlan(session, 'enemy', jutsu, tile) : null;
        const spiralHit = spiralPlan?.accepted && spiralPlan.createsGroundEffect && spiralPlan.hitsOpponent
            ? groundFieldOpeningHit(jutsu) : null;
        if (catches || spiralHit) {
            const preview = applyJutsu(afterSelf, opponent, spiralHit ?? { ...jutsu, tags: (jutsu.tags ?? []).filter((tag) => canonicalTagName(tag.name) !== 'Move') }, weatherMult(session, jutsu), session.environment.biome, session.round, guardedDamageCap(session, 'enemy'));
            afterSelf = preview.self;
            afterOpponent = preview.opponent;
        }
        score += Math.max(0, hexDistance(self.pos, opponent.pos) - hexDistance(tile, opponent.pos)) * 8;
    } else if (jutsu.target === 'EMPTY_GROUND' && tile !== undefined) {
        const catches = method === 'AOE_CIRCLE'
            ? hexNeighbors(tile).includes(opponent.pos)
            : hexDistance(tile, opponent.pos) <= (method === 'AOE_SPIRAL' ? SPIRAL_RADIUS : 1);
        if (method === 'AOE_CIRCLE' && catches) {
            const preview = applyJutsu(self, opponent, jutsu, weatherMult(session, jutsu), session.environment.biome, session.round, guardedDamageCap(session, 'enemy'));
            afterSelf = preview.self;
            afterOpponent = preview.opponent;
        }
        // Same footprint and same gate the cast itself uses, so a damaging field
        // is weighed like any other hit, lethal rules included.
        const fieldPlan = jutsuActionPlan(session, 'enemy', jutsu, tile);
        const fieldHit = fieldPlan.accepted && fieldPlan.createsGroundEffect && fieldPlan.hitsOpponent
            ? groundFieldOpeningHit(jutsu) : null;
        if (fieldHit) {
            const preview = applyJutsu(self, opponent, fieldHit, weatherMult(session, jutsu), session.environment.biome, session.round, guardedDamageCap(session, 'enemy'));
            afterSelf = preview.self;
            afterOpponent = preview.opponent;
        }
        if (catches) score += 18;
        if (session.groundEffects.some((effect) => effect.owner === 'p2' && effect.name === jutsu.name)) score -= 35;
    } else {
        const preview = applyJutsu(self, opponent, jutsu, weatherMult(session, jutsu), session.environment.biome, session.round, guardedDamageCap(session, 'enemy'));
        afterSelf = preview.self;
        afterOpponent = preview.opponent;
    }

    if (!smart) return score;
    const damage = Math.max(0, (opponent.hp + opponent.shield) - (afterOpponent.hp + afterOpponent.shield));
    const healing = Math.max(0, afterSelf.hp - self.hp);
    const shielding = Math.max(0, afterSelf.shield - self.shield);
    const selfStatusDelta = Math.max(0, statusCount(afterSelf) - statusCount(self));
    const opponentStatusDelta = Math.max(0, statusCount(afterOpponent) - statusCount(opponent));
    score += damage * 100 / Math.max(1, opponent.maxHp);
    score += healing * 80 / Math.max(1, self.maxHp);
    score += shielding * 50 / Math.max(1, self.maxHp);
    score += (selfStatusDelta + opponentStatusDelta) * 12;

    const names = tagNames(jutsu);
    if (names.includes('Heal') && self.hp >= self.maxHp) score -= 100;
    if (names.includes('Shield') && self.shield >= self.maxHp * 0.15) score -= 50;
    for (const name of names) {
        const alreadyActive = activeStatuses(self, session.round).some((status) => status.name === name)
            || activeStatuses(opponent, session.round).some((status) => status.name === name);
        if (alreadyActive && name !== 'Wound' && name !== 'Ignition') score -= 14;
    }
    if (afterOpponent.hp <= 0) {
        const allowed = pveEasyBandAllowsLethal(
            session.difficultyGuard?.enemyLevel ?? (Number(self.character.level) || 1),
            opponent.hp / Math.max(1, opponent.maxHp),
        );
        score += allowed ? 1_000 : -10_000;
    }
    return score;
}

function aiJutsuCandidates(session: SoloPveSession): AiJutsuCandidate[] {
    const enemy = session.enemy;
    const distance = hexDistance(enemy.pos, session.player.pos);
    const level = aiBandLevel(enemy.character);
    const competence = pveAiCompetence(level, enemy.character.masterAi === true);
    return jutsuList(enemy)
        .filter((jutsu) => (session.cooldowns.enemy[jutsu.id] ?? 0) <= 0)
        .filter((jutsu) => enemy.chakra >= Math.max(0, Number(jutsu.chakraCost ?? 0)) && enemy.stamina >= Math.max(0, Number(jutsu.staminaCost ?? 0)))
        .filter((jutsu) => {
            if (jutsu.target === 'EMPTY_GROUND' || hasMoveTag(jutsu)) return aiTileForJutsu(session, jutsu) !== undefined;
            if (jutsu.target === 'SELF') return true;
            const affectsOpponent = Number(jutsu.effectPower ?? 0) > 0 || tagNames(jutsu).some((name) => OPPONENT_AFFECTING_TAGS.has(name));
            const range = Math.max(0, Number(jutsu.range ?? 0));
            return !affectsOpponent || range <= 0 || distance <= range;
        })
        .filter((jutsu) => !pveEasyBandHoldsBurst(level, session.round) || Number(jutsu.ap ?? 40) < 60
            || isDistantAiGapCloser(jutsu, distance) || aiJustFlickered(jutsuList(enemy), session.cooldowns.enemy, session.actionsThisTurn))
        .filter((jutsu) => canAct(session, 'enemy', Math.max(1, Number(jutsu.ap ?? 40))))
        .map((jutsu): AiJutsuCandidate => {
            const tile = aiTileForJutsu(session, jutsu);
            return { jutsu, ...(tile === undefined ? {} : { tile }), score: aiJutsuScore(session, jutsu, tile, competence.usesSmartScorer) };
        })
        .filter((candidate) => candidate.score > -1_000)
        .sort((a, b) => b.score - a.score || a.jutsu.id.localeCompare(b.jutsu.id));
}

function aiJutsu(session: SoloPveSession): AiJutsuCandidate | null {
    return aiJutsuCandidates(session)[0] ?? null;
}

/** Use the damaging dash itself to approach within six hexes. A more distant
 * foe may walk into that zone, preserving the normal cast gates. */
function distantGapClosingAction(session: SoloPveSession): SoloPveAction | null {
    const flickered = aiJustFlickered(jutsuList(session.enemy), session.cooldowns.enemy, session.actionsThisTurn);
    if (hexDistance(session.enemy.pos, session.player.pos) <= 1 && !flickered) return null;
    const kit = jutsuList(session.enemy).filter(isDamagingAiGapCloser)
        .sort((a, b) => Number(b.effectPower) - Number(a.effectPower) || a.id.localeCompare(b.id));
    const suppliedNpc = Array.isArray(session.enemy.character.inventory);
    if (!kit.length && !suppliedNpc) return null;
    const impact = (state: SoloPveSession): SoloPveAction | null => {
        for (const jutsu of kit) {
            const tile = aiTileForJutsu(state, jutsu);
            const plan = jutsuActionPlan(state, 'enemy', jutsu, tile);
            const distance = hexDistance(state.enemy.pos, state.player.pos);
            if (plan.accepted && (plan.hitsOpponent || (distance <= 6 && tile !== undefined
                && hexDistance(tile, state.player.pos) < distance)) && (isDistantAiGapCloser(jutsu, distance) || flickered)) {
                return { type: 'jutsu', jutsuId: jutsu.id, tile };
            }
        }
        return null;
    };
    const ranged = aiJutsuCandidates(session).find(candidate => {
        if (hasMoveTag(candidate.jutsu) || Number(candidate.jutsu.effectPower) <= 0 || isZeroDamageFortyApJutsu(candidate.jutsu)) return false;
        const plan = jutsuActionPlan(session, 'enemy', candidate.jutsu, candidate.tile);
        return plan.accepted && plan.hitsOpponent;
    });
    if (ranged) return flickered ? jutsuCandidateAction(ranged) : null;
    const cast = impact(session);
    if (cast?.type === 'jutsu' && cast.tile !== undefined && hexDistance(cast.tile, session.player.pos) === 1) return cast;
    for (const flicker of jutsuList(session.enemy).filter(isAiFlicker)) {
        if (hexDistance(session.enemy.pos, session.player.pos) > 6) break;
        const tile = aiTileForJutsu(session, flicker);
        if (tile === undefined || hexDistance(tile, session.player.pos) >= hexDistance(session.enemy.pos, session.player.pos)) continue;
        const move: SoloPveAction = { type: 'jutsu', jutsuId: flicker.id, tile };
        const preview = cloneSession(session);
        if (!directAction(preview, 'enemy', move, {}).applied) continue;
        const followup = jutsuList(preview.enemy).some(j => {
            if (hasMoveTag(j) || j.target === 'SELF' || isZeroDamageFortyApJutsu(j) || Number(j.effectPower) <= 0) return false;
            const plan = jutsuActionPlan(preview, 'enemy', j, aiTileForJutsu(preview, j));
            return plan.accepted && plan.hitsOpponent;
        });
        if (followup || enemyActionLegal(preview, { type: 'basicAttack' })) return move;
    }
    if (cast) return cast;
    if (!kit.length) return null;
    const step = enemyMoveTowardPlayerAction(session);
    if (!step) return null;
    const preview = cloneSession(session);
    return directAction(preview, 'enemy', step, {}).applied && impact(preview) ? step : null;
}

function aiTacticalAction(session: SoloPveSession, recoveryFirst = false): SoloPveAction | null {
    const level = aiBandLevel(session.enemy.character);
    const competence = pveAiCompetence(level, session.enemy.character.masterAi === true);
    const healThreshold = competence.band === 'easy' ? 0.3 : competence.band === 'medium' ? 0.42 : 0.55;
    const heal: SoloPveAction | null = session.enemy.hp / Math.max(1, session.enemy.maxHp) <= healThreshold
        && canAct(session, 'enemy', BASIC_HEAL_AP)
        && (session.cooldowns.enemy.basicHeal ?? 0) <= 0
        && session.enemy.chakra >= BASIC_HEAL_CHAKRA ? { type: 'basicHeal' } : null;
    if (recoveryFirst && heal) return heal;
    if (Number.isFinite(competence.clearBuffThreshold)
        && canAct(session, 'enemy', CLEAR_AP)
        && (session.cooldowns.enemy.clear ?? 0) <= 0
        && hexDistance(session.enemy.pos, session.player.pos) <= BASIC_CLEAR_RANGE
        && pveMeaningfulBuffCount(activeStatuses(session.player, session.round)) >= competence.clearBuffThreshold) {
        return { type: 'clear' };
    }
    if (Number.isFinite(competence.cleanseSelfThreshold)
        && canAct(session, 'enemy', CLEANSE_AP)
        && (session.cooldowns.enemy.cleanse ?? 0) <= 0
        && activeStatuses(session.enemy, session.round).filter((status) => status.kind === 'negative' && !isGroundCombatStatus(status)).length >= competence.cleanseSelfThreshold) {
        return { type: 'cleanse' };
    }
    return heal;
}

function enemyClearHasBenefit(session: SoloPveSession, threshold: number): boolean {
    const statuses = activeStatuses(session.player, session.round);
    if (!Number.isFinite(threshold) || statuses.some((status) => status.name === 'Clear Prevent')) return false;
    // A substantial shield is a worthwhile Clear target on its own. A small
    // shield counts as one buff; the planner still compares its actual value
    // with attacks/heals instead of blindly spending 60 AP on it.
    const shieldValue = session.player.shield >= Math.max(1, session.player.maxHp * 0.1)
        ? threshold : Number(session.player.shield > 0);
    return pveMeaningfulBuffCount(statuses) + shieldValue >= threshold;
}

function enemyCleanseHasBenefit(session: SoloPveSession, threshold: number): boolean {
    if (!Number.isFinite(threshold) || activeStatuses(session.enemy, session.round).some((status) => status.name === 'Cleanse Prevent')) return false;
    // Cleanse removes pending negatives too, unlike Clear's active-only rule.
    return session.enemy.statuses.filter((status) => status.kind === 'negative' && !isGroundCombatStatus(status) && status.rounds > 0).length >= threshold;
}

function enemyMoveTowardPlayerAction(session: SoloPveSession): SoloPveAction | null {
    if (prefersAiGapClosingMovement(jutsuList(session.enemy), hexDistance(session.enemy.pos, session.player.pos))) return null;
    if (!canAct(session, 'enemy', MOVE_AP)) return null;
    const candidates = hexNeighbors(session.enemy.pos)
        .filter((tile) => validOpenTile(session, 'enemy', tile, 1))
        .sort((a, b) => hexDistance(a, session.player.pos) - hexDistance(b, session.player.pos));
    const tile = candidates[0];
    if (tile === undefined || hexDistance(tile, session.player.pos) >= hexDistance(session.enemy.pos, session.player.pos)) return null;
    return { type: 'move', tile };
}

function moveEnemyTowardPlayer(session: SoloPveSession): boolean {
    const action = enemyMoveTowardPlayerAction(session);
    return action ? directAction(session, 'enemy', action, {}).applied : false;
}

function authoredAiRuleMatches(session: SoloPveSession, rule: ServerAiRule): boolean {
    const distance = hexDistance(session.enemy.pos, session.player.pos);
    const resourcePct = (side: SoloPveSide): number => {
        const value = fighter(session, side);
        if (rule.resource === 'ap') return session.ap[side];
        if (rule.resource === 'stamina') return value.stamina * 100 / Math.max(1, value.maxStamina);
        return value.chakra * 100 / Math.max(1, value.maxChakra);
    };
    const hasStatus = (side: SoloPveSide): boolean => activeStatuses(fighter(session, side), session.round)
        .some((status) => status.name.toLocaleLowerCase() === String(rule.status ?? '').toLocaleLowerCase());
    const recentPlayerActionMatches = (): boolean => {
        const recent = [...session.events].reverse().find((event) => event.actor === 'player');
        if (!recent || !rule.pattern) return false;
        if (rule.pattern === 'any_jutsu') return recent.action === 'jutsu';
        if (rule.pattern === 'basic_attack') return recent.action === 'basicAttack';
        if (rule.pattern === 'heal') {
            if (recent.action === 'basicHeal') return true;
            if (recent.action !== 'jutsu') return false;
            const used = jutsuList(session.player).find((jutsu) => jutsu.id === recent.actionId);
            return !!used && tagNames(used).includes('Heal');
        }
        if (rule.pattern === 'defend') {
            if (recent.action === 'clear' || recent.action === 'cleanse') return true;
            if (recent.action !== 'jutsu') return false;
            return jutsuList(session.player).some((jutsu) => jutsu.id === recent.actionId && jutsu.target === 'SELF');
        }
        return recent.action === rule.pattern;
    };
    switch (rule.condition) {
        case 'always': return true;
        case 'specific_round': return session.round === rule.value;
        case 'distance_lower_than': return distance < rule.value;
        case 'distance_higher_than': return distance > rule.value;
        case 'hp_lower_than': return session.enemy.hp * 100 / Math.max(1, session.enemy.maxHp) < rule.value;
        case 'player_hp_lower_than': return session.player.hp * 100 / Math.max(1, session.player.maxHp) < rule.value;
        case 'player_has_shield': return session.player.shield > 0;
        case 'player_has_buff': return activeStatuses(session.player, session.round).filter((status) => status.kind === 'positive').length >= rule.value;
        case 'player_low_ap': return session.ap.player < rule.value;
        case 'self_has_debuff': return activeStatuses(session.enemy, session.round).filter((status) => status.kind === 'negative').length >= rule.value;
        case 'self_resource_lower_than': return resourcePct('enemy') < rule.value;
        case 'player_resource_lower_than': return resourcePct('player') < rule.value;
        case 'self_status_present': return hasStatus('enemy');
        case 'self_status_absent': return !hasStatus('enemy');
        case 'player_status_present': return hasStatus('player');
        case 'player_status_absent': return !hasStatus('player');
        case 'cooldown_ready': return (session.cooldowns.enemy[rule.jutsuId ?? ''] ?? 0) <= 0;
        case 'cooldown_active': return (session.cooldowns.enemy[rule.jutsuId ?? ''] ?? 0) > 0;
        case 'player_recent_action': return recentPlayerActionMatches();
        // The shared authoring contract understands these conditions, while
        // Solo PvE has no ally roster, objective, or threat table. A Tower or
        // party adapter evaluates them against its sealed encounter state.
        case 'ally_count_lower_than': case 'objective_state': case 'threat_higher_than': return false;
    }
}

function authoredAiRuleAction(session: SoloPveSession, rule: ServerAiRule, candidatesForState?: () => AiJutsuCandidate[], standardPlanner = false): SoloPveAction | null {
    const candidates = candidatesForState ? candidatesForState() : aiJutsuCandidates(session);
    if (rule.action === 'use_specific_jutsu') {
        const chosen = candidates.find((candidate) => candidate.jutsu.id === rule.jutsuId);
        return chosen ? { type: 'jutsu', jutsuId: chosen.jutsu.id, ...(chosen.tile === undefined ? {} : { tile: chosen.tile }) } : null;
    }
    if (rule.action === 'use_highest_power_jutsu' || rule.action === 'use_best_legal_jutsu') {
        const chosen = candidates[0];
        return chosen ? { type: 'jutsu', jutsuId: chosen.jutsu.id, ...(chosen.tile === undefined ? {} : { tile: chosen.tile }) } : null;
    }
    if (rule.action === 'move_towards_opponent') return enemyMoveTowardPlayerAction(session);
    if (rule.action === 'use_movement_jutsu') {
        const chosen = candidates.find((candidate) => hasMoveTag(candidate.jutsu));
        return chosen ? { type: 'jutsu', jutsuId: chosen.jutsu.id, ...(chosen.tile === undefined ? {} : { tile: chosen.tile }) } : null;
    }
    if (rule.action === 'use_basic_attack') {
        return hexDistance(session.enemy.pos, session.player.pos) <= 1
            && canAct(session, 'enemy', BASIC_ATTACK_AP)
            && session.enemy.stamina >= BASIC_ATTACK_STAMINA
            ? { type: 'basicAttack' }
            : null;
    }
    if (rule.action === 'heal') {
        const chosen = candidates.find((candidate) => tagNames(candidate.jutsu).includes('Heal'));
        if (chosen) return { type: 'jutsu', jutsuId: chosen.jutsu.id, ...(chosen.tile === undefined ? {} : { tile: chosen.tile }) };
        return canAct(session, 'enemy', BASIC_HEAL_AP)
            && (session.cooldowns.enemy.basicHeal ?? 0) <= 0
            && session.enemy.chakra >= BASIC_HEAL_CHAKRA
            ? { type: 'basicHeal' }
            : null;
    }
    if (rule.action === 'end_turn') return { type: 'wait' };
    if (rule.action === 'summon_add' || rule.action === 'hold_objective') return null;

    // Reactive counterplay remains competence-gated. Authored rules can decide
    // WHEN a capable AI counters, but cannot make easy-band opponents omniscient.
    const level = aiBandLevel(session.enemy.character);
    const competence = pveAiCompetence(level, session.enemy.character.masterAi === true);
    if (competence.band === 'easy') return null;
    if (rule.action === 'clear_player_buffs') {
        return canAct(session, 'enemy', CLEAR_AP)
            && (session.cooldowns.enemy.clear ?? 0) <= 0
            && hexDistance(session.enemy.pos, session.player.pos) <= BASIC_CLEAR_RANGE
            && (standardPlanner ? enemyClearHasBenefit(session, 1) : pveMeaningfulBuffCount(activeStatuses(session.player, session.round)) > 0)
            ? { type: 'clear' }
            : null;
    }
    if (rule.action === 'cleanse_self') {
        return canAct(session, 'enemy', CLEANSE_AP)
            && (session.cooldowns.enemy.cleanse ?? 0) <= 0
            && (standardPlanner ? enemyCleanseHasBenefit(session, 1) : activeStatuses(session.enemy, session.round).some((status) => status.kind === 'negative' && !isGroundCombatStatus(status)))
            ? { type: 'cleanse' }
            : null;
    }
    if (rule.action === 'defend') {
        const chosen = candidates.find((candidate) => candidate.jutsu.target === 'SELF');
        return chosen ? { type: 'jutsu', jutsuId: chosen.jutsu.id, ...(chosen.tile === undefined ? {} : { tile: chosen.tile }) } : null;
    }
    if (rule.action === 'buff') {
        const chosen = candidates.find((candidate) => candidate.jutsu.target === 'SELF'
            && !tagNames(candidate.jutsu).includes('Heal')
            && !hasMoveTag(candidate.jutsu));
        return chosen ? { type: 'jutsu', jutsuId: chosen.jutsu.id, ...(chosen.tile === undefined ? {} : { tile: chosen.tile }) } : null;
    }
    return null;
}

function authoredAiAction(session: SoloPveSession, missionTactics = false): SoloPveAction | null {
    const loadoutIds = jutsuList(session.enemy).map((jutsu) => jutsu.id);
    const program = validateServerAiRules(session.enemy.character.aiRules, loadoutIds);
    if (!program.ok || program.rules.length === 0) return null;
    // One bounded candidate pass for this decision. It is discarded after the
    // action, so AP, cooldowns, resources and effects are re-read next time.
    let candidates: AiJutsuCandidate[] | undefined;
    const candidatesForState = missionTactics ? () => candidates ??= aiJutsuCandidates(session) : undefined;
    for (const rule of program.rules) {
        if (!authoredAiRuleMatches(session, rule)) continue;
        const action = authoredAiRuleAction(session, rule, candidatesForState);
        // Matching is not enough: cooldown, range, resources, competence, and
        // board legality may make the action impossible. Continue deterministically
        // to the next authored rule. Mission programs end with a safe Wait;
        // other profiles can still fall back to the generic policy.
        if (action) {
            if (missionTactics && action.type === 'jutsu') {
                const jutsu = jutsuList(session.enemy).find(j => j.id === action.jutsuId)!;
                if (!jutsuActionPlan(session, 'enemy', jutsu, action.tile).accepted) continue;
            }
            if (missionTactics && action.type === 'move' && !validOpenTile(session, 'enemy', action.tile, 1)) continue;
            return action;
        }
    }
    return null;
}

function enemyTargetsCompanion(session: SoloPveSession): boolean {
    const companion = session.companion;
    if (!companion || companion.hp <= 0) return false;
    let weight = 0.32;
    if (hexDistance(session.enemy.pos, companion.pos) < hexDistance(session.enemy.pos, session.player.pos)) weight += 0.15;
    const lowCompanion = companion.hp / Math.max(1, companion.maxHp) < 0.4;
    if (lowCompanion) weight += 0.2;
    if (Number(session.enemy.character.level ?? 1) <= 20) weight -= 0.1;
    if (lowCompanion && session.eventSeq % 2 === 1) return true;
    return companionRoll(session) < Math.max(0, Math.min(0.7, weight));
}

function enemyActsOnCompanion(session: SoloPveSession): boolean {
    const companion = session.companion;
    if (!companion || !canAct(session, 'enemy', hexDistance(session.enemy.pos, companion.pos) > 1 ? MOVE_AP : BASIC_ATTACK_AP)) return false;
    if (hexDistance(session.enemy.pos, companion.pos) > 1) {
        if (prefersAiGapClosingMovement(jutsuList(session.enemy), hexDistance(session.enemy.pos, companion.pos))) return false;
        const candidates = hexNeighbors(session.enemy.pos)
            .filter((tile) => tile !== session.player.pos && tile !== companion.pos && !tileBlocked(session, tile))
            .sort((a, b) => hexDistance(a, companion.pos) - hexDistance(b, companion.pos) || a - b);
        const tile = candidates.find((candidate) => hexDistance(candidate, companion.pos) < hexDistance(session.enemy.pos, companion.pos));
        return tile === undefined ? false : directAction(session, 'enemy', { type: 'move', tile }, {}).applied;
    }

    return directAction(session,'enemy',{type:'basicAttack',target:'companion'},{}).applied;
}

function strikeFieldCompanion(session: SoloPveSession, side: SoloPveSide, target: 'companion' | 'enemyCompanion'): DirectActionResult {
    const attacker = fighter(session, side);
    const companion = session[target];
    if (target !== (side === 'player' ? 'enemyCompanion' : 'companion') || !companion || companion.hp <= 0) {
        return { applied: false, reason: 'invalid-target' };
    }
    const reason = basicAttackBlock(session, side, companion.pos);
    if (reason) return { applied: false, reason };
    const level = Number(attacker.character.level ?? 1);
    const fraction = level >= 80 ? 0.3 : level >= 40 ? 0.26 : 0.22;
    let damage = companion.defense === undefined
        ? Math.max(1, Math.floor(companion.maxHp * fraction))
        : companionIncomingDamage(companion.referenceHp ?? companion.maxHp, companion.defense, fraction);
    const enemyStatuses = activeStatuses(attacker, session.round);
    if (enemyStatuses.some(status => status.source === 'item-smoke-bomb')) damage = 0;
    else if (enemyStatuses.some(status => status.source === 'item-attack-pill')) damage = Math.floor(damage * 1.15);
    const ddt = activeStatuses(companion, session.round)
        .filter((status) => status.name === 'Decrease Damage Taken')
        .reduce((sum, status) => sum + Number(status.percent ?? 0), 0);
    damage = Math.floor(damage * (1 - Math.min(60, ddt) / 100));
    const absorb = activeStatuses(companion, session.round)
        .filter((status) => status.name === 'Absorb')
        .reduce((sum, status) => sum + Number(status.percent ?? 0), 0);
    damage = Math.max(0, damage - Math.floor(damage * Math.min(60, absorb) / 100));
    const resolvedDamage = damage;
    const blocked = Math.min(companion.shield, damage);
    companion.shield -= blocked;
    damage -= blocked;
    companion.hp = Math.max(0, companion.hp - damage);
    session.log.push(`${attacker.name} attacks ${companion.name} for ${damage} damage${blocked ? ` (${blocked} blocked)` : ''}.`);
    reviveSoloCompanion(session, companion);
    if (companion.hp <= 0) {
        session.log.push(`${companion.name} is knocked out. The fight continues.`);
        session[target] = undefined;
    }
    return finishBasicAttack(session, side, { rawDamage: resolvedDamage, resolvedDamage });
}

// ── Standard-PvE enemy turn (docs/pve-ai.md, ./_ai-turn-policy.ts) ────────
//
// Only a session whose enemy was sealed with STANDARD_PVE_AI_POLICY reaches
// this code; every other Solo host keeps the original runner below. Nothing
// here resolves combat: every candidate is checked with the resolver's own
// acceptance rules, simulated through directAction on a copy, and executed
// through directAction for real.

/** Classify only the newly sealed shrine AI's pure healing/defense choices. */
function isShrineSupportAction(session: SoloPveSession, action: SoloPveAction): boolean {
    if (!session.shrineAi || !shrinePlannerApplies({ policy: session.enemy.character.aiTurnPolicy, kind: session.encounter.kind })) return false;
    if (action.type === 'basicHeal') return true;
    if (action.type !== 'jutsu') return false;
    const jutsu = jutsuList(session.enemy).find(entry => entry.id === action.jutsuId);
    return !!jutsu && !hasMoveTag(jutsu) && (Number(jutsu.effectPower ?? 0) <= 0 || isZeroDamageFortyApJutsu(jutsu))
        && tagNames(jutsu).some(name => ['Heal', 'Shield', 'Absorb', 'Reflect', 'Decrease Damage Taken', 'Increase Heal'].includes(name));
}

/** Resolver acceptance plus host-specific AI choice limits; never player rules. */
function enemyActionLegal(session: SoloPveSession, action: SoloPveAction): boolean {
    if (session.status !== 'active' || session.activeSide !== 'enemy') return false;
    if (isShrineSupportAction(session, action) && session.shrineAi) {
        if (session.shrineAi.supportLimit !== undefined && (session.shrineAi.supportsUsed ?? 0) >= session.shrineAi.supportLimit) return false;
        if (action.type === 'basicHeal' && session.shrineAi.healsUsed >= session.shrineAi.healLimit) return false;
        if ((session.shrineAi.lastSupportRound ?? -2) >= session.round - 1) return false;
    }
    const enemy = session.enemy;
    switch (action.type) {
        case 'jutsu': {
            const jutsu = jutsuList(enemy).find((entry) => entry.id === action.jutsuId);
            return !!jutsu && jutsuActionPlan(session, 'enemy', jutsu, action.tile === undefined ? undefined : Math.floor(action.tile)).accepted;
        }
        case 'move': {
            const tile = Math.floor(action.tile);
            return !prefersAiGapClosingMovement(jutsuList(enemy), hexDistance(enemy.pos, session.player.pos))
                && canAct(session, 'enemy', MOVE_AP)
                && tile >= 0 && tile < GRID_W * GRID_H
                && hexNeighbors(enemy.pos).includes(tile)
                && tile !== session.player.pos
                && !tileBlocked(session, tile);
        }
        case 'basicAttack':
            return canAct(session, 'enemy', BASIC_ATTACK_AP)
                && hexDistance(enemy.pos, session.player.pos) <= 1
                && enemy.stamina >= BASIC_ATTACK_STAMINA;
        case 'weapon': {
            const thrown = equippedItem(enemy, action.itemId);
            const item = thrown?.slot === 'thrown' && Array.isArray(enemy.character.inventory)
                && enemy.character.inventory.includes(action.itemId) ? thrown : enemyHandWeapon(session);
            return !!item && item.id === action.itemId
                && canAct(session, 'enemy', Math.max(1, Number(item.apCost ?? 40)))
                && (session.cooldowns.enemy[`weapon:${item.id}`] ?? 0) <= 0
                && hexDistance(enemy.pos, session.player.pos) <= Math.max(1, Number(item.weaponRange ?? 1));
        }
        case 'item': {
            const item = equippedItem(enemy, action.itemId);
            return !!item && !['hand', 'thrown'].includes(normalizeSlot(item.slot))
                && Array.isArray(enemy.character.inventory) && enemy.character.inventory.includes(action.itemId)
                && canAct(session, 'enemy', Math.max(1, Number(item.apCost ?? 35)))
                && (session.cooldowns.enemy[`item:${item.id}`] ?? 0) <= 0;
        }
        case 'basicHeal':
            return canAct(session, 'enemy', BASIC_HEAL_AP)
                && (session.cooldowns.enemy.basicHeal ?? 0) <= 0
                && enemy.chakra >= BASIC_HEAL_CHAKRA;
        case 'clear':
            return canAct(session, 'enemy', CLEAR_AP) && (session.cooldowns.enemy.clear ?? 0) <= 0
                && hexDistance(enemy.pos, session.player.pos) <= BASIC_CLEAR_RANGE;
        case 'cleanse':
            return canAct(session, 'enemy', CLEANSE_AP) && (session.cooldowns.enemy.cleanse ?? 0) <= 0;
        case 'wait':
            return true;
        default:
            return false;
    }
}

function jutsuCandidateAction(candidate: AiJutsuCandidate): SoloPveAction {
    return { type: 'jutsu', jutsuId: candidate.jutsu.id, ...(candidate.tile === undefined ? {} : { tile: candidate.tile }) };
}

function enemyFillerAction(session: SoloPveSession): SoloPveAction | null {
    const kit=jutsuList(session.enemy);
    const shrineRecoveryAllowed=!session.shrineAi || (session.shrineAi.healsUsed<session.shrineAi.healLimit
        && (session.shrineAi.supportLimit===undefined||(session.shrineAi.supportsUsed??0)<session.shrineAi.supportLimit)
        && (session.shrineAi.lastSupportRound??-2)<session.round);
    const canRecoverSoon=shrineRecoveryAllowed && ((session.cooldowns.enemy.basicHeal??0)<=1 && session.enemy.chakra>=BASIC_HEAL_CHAKRA
        || kit.some(j=>tagNames(j).includes('Heal')&&(session.cooldowns.enemy[j.id]??0)<=1
            && Number(j.ap??40)<=100&&Number(j.chakraCost??0)<=session.enemy.chakra&&Number(j.staminaCost??0)<=session.enemy.stamina));
    const smokeWindow = session.ap.enemy >= 40 && session.ap.enemy < BASIC_HEAL_AP
        && activeStatuses(session.enemy,session.round).some(s=>s.source==='item-smoke-bomb')
        && !kit.some(j=>(isZeroDamageFortyApJutsu(j)||tagNames(j).includes('Pierce'))
            && enemyActionLegal(session,{type:'jutsu',jutsuId:j.id}));
    for (const itemId of pveAiFillerItems({ ap: smokeWindow ? Math.min(session.ap.enemy,39) : session.ap.enemy, round: session.round, canRecoverSoon,
        distance: hexDistance(session.enemy.pos, session.player.pos), self: session.enemy, foe: session.player })) {
        const action: SoloPveAction = itemId === 'thrown-shuriken' ? { type: 'weapon', itemId } : { type: 'item', itemId };
        if (enemyActionLegal(session, action)) return action;
    }
    return null;
}

/**
 * The level an AI's competence band reads (easy holds bursts and never clears
 * or cleanses; peer plays like a real maxed player). A Cinderhold shinobi in a
 * PvP seat (api/_npc-ai-seat.ts) is projected with `pvpPeerAi`: it is another
 * player, not a teaching opponent, so it always plays as a peer. Search depth
 * and every combat number still come from its own level and policy.
 */
function aiBandLevel(character: { level?: unknown; pvpPeerAi?: unknown }): number {
    if (character.pvpPeerAi === true) return 100;
    return Math.max(1, Number(character.level) || 1);
}

/** The existing scorer's ranking, restricted to casts the resolver accepts. */
function legalJutsuCandidates(session: SoloPveSession): AiJutsuCandidate[] {
    return aiJutsuCandidates(session).filter((candidate) => enemyActionLegal(session, jutsuCandidateAction(candidate)));
}

/**
 * Every legal enemy action a planner considers, in a deterministic order.
 * Counterplay stays competence-gated exactly as in aiTacticalAction: an enemy
 * below the clear / cleanse thresholds never plans one. Movement is the
 * step toward the player, the only repositioning the AI already made.
 */
function plannerEnemyActions(session: SoloPveSession, policy: EnemyTurnPolicy): SoloPveAction[] {
    const competence = pveAiCompetence(aiBandLevel(session.enemy.character), session.enemy.character.masterAi === true);
    const actions: SoloPveAction[] = [];
    const push = (action: SoloPveAction | null) => {
        if (action?.type === 'move' && prefersAiGapClosingMovement(jutsuList(session.enemy),
            hexDistance(session.enemy.pos, session.player.pos))) return;
        if (action && enemyActionLegal(session, action)) actions.push(action);
    };
    // The real resolver scores these below; do not resolve every jutsu twice
    // with the old power/count scorer at every node in a search tree.
    for (const jutsu of jutsuList(session.enemy)) {
        if (pveEasyBandHoldsBurst(aiBandLevel(session.enemy.character), session.round) && Number(jutsu.ap ?? 40) >= 60
            && !isDistantAiGapCloser(jutsu, hexDistance(session.enemy.pos, session.player.pos))
            && !aiJustFlickered(jutsuList(session.enemy), session.cooldowns.enemy, session.actionsThisTurn)) continue;
        const tile = aiTileForJutsu(session, jutsu);
        push({ type: 'jutsu', jutsuId: jutsu.id, ...(tile === undefined ? {} : { tile }) });
        if (policy.lookahead >= 3 && isAiFlicker(jutsu) && jutsuList(session.enemy)
            .filter(j => !hasMoveTag(j) && !isZeroDamageFortyApJutsu(j) && Number(j.ap) === 40 && Number(j.range) === 1).length >= 2) {
            const melee = aiApproachLandingTile({ range: Math.max(1,Number(jutsu.range)||5), reach: 1,
                from: session.enemy.pos, target: session.player.pos, width: GRID_W, height: GRID_H,
                blocked: i => !validOpenTile(session,'enemy',i,Math.max(1,Number(jutsu.range)||5)) });
            if (melee !== undefined && melee !== tile) push({ type: 'jutsu', jutsuId: jutsu.id, tile: melee });
        }
        if (policy.considersSurvival && hasMoveTag(jutsu) && session.enemy.hp < session.enemy.maxHp * 0.35) {
            // Aim for distance two. Equal tiles keep the lower index, so the
            // first exact landing is final even on a crowded battlefield.
            const range = Math.max(1, Number(jutsu.range) || 4);
            let retreat: number | undefined;
            let bestGap = Infinity;
            for (let i = 0; i < GRID_W * GRID_H; i++) {
                if (!validOpenTile(session, 'enemy', i, range)) continue;
                const gap = Math.abs(hexDistance(i, session.player.pos) - 2);
                if (gap >= bestGap) continue;
                retreat = i;
                bestGap = gap;
                if (gap === 0) break;
            }
            if (retreat !== undefined && retreat !== tile) push({ type: 'jutsu', jutsuId: jutsu.id, tile: retreat });
        }
    }
    const weapon = enemyHandWeapon(session);
    if (weapon?.id) push({ type: 'weapon', itemId: weapon.id });
    // A PvP seat (api/_npc-ai-seat.ts) uses its pouch the way a player does: a
    // pill, a smoke bomb, a throw or a potion competes with every other action
    // in the search at any AP, not only as leftover-AP filler. Legality and
    // charges are still the resolver's; PvE enemies are unchanged.
    if (session.enemy.character.pvpPeerAi === true) {
        const equipment = (session.enemy.character.equipment ?? {}) as Record<string, unknown>;
        for (const slot of ['thrown', 'item1', 'item2', 'item3', 'item', 'potion']) {
            const itemId = equipment[slot];
            if (typeof itemId !== 'string' || !itemId) continue;
            push(slot === 'thrown' ? { type: 'weapon', itemId } : { type: 'item', itemId });
        }
    }
    push({ type: 'basicAttack' });
    if (session.enemy.hp < session.enemy.maxHp) push({ type: 'basicHeal' });
    if (enemyClearHasBenefit(session, competence.clearBuffThreshold)) push({ type: 'clear' });
    if (enemyCleanseHasBenefit(session, competence.cleanseSelfThreshold)) push({ type: 'cleanse' });
    const toward = hexNeighbors(session.enemy.pos)
        .filter((tile) => validOpenTile(session, 'enemy', tile, 1)
            && hexDistance(tile, session.player.pos) < hexDistance(session.enemy.pos, session.player.pos))
        .sort((a, b) => hexDistance(a, session.player.pos) - hexDistance(b, session.player.pos) || a - b)[0];
    if (toward !== undefined) push({ type: 'move', tile: toward });
    if (policy.considersSurvival && session.enemy.hp < session.enemy.maxHp * 0.35) {
        const retreat = hexNeighbors(session.enemy.pos)
            .filter((tile) => validOpenTile(session, 'enemy', tile, 1)
                && hexDistance(tile, session.player.pos) > hexDistance(session.enemy.pos, session.player.pos))
            .sort((a, b) => a - b)[0];
        if (retreat !== undefined) push({ type: 'move', tile: retreat });
    }
    return actions;
}

function enemyTurnSnapshot(session: SoloPveSession, policy: EnemyTurnPolicy): EnemyTurnSnapshot {
    const statusValue = (value: PvpFighter, kind: 'positive' | 'negative') => {
        const cappedTotals = new Map<string, number>();
        return value.statuses.filter((status) => status.kind === kind).reduce((total, status) => {
            let benefit = enemyStatusValue(status, {
                round: session.round, maxHp: value.maxHp, hp: value.hp, shield: value.shield,
                positiveCount: value.statuses.filter((entry) => entry.kind === 'positive').length,
                negativeCount: value.statuses.filter((entry) => entry.kind === 'negative').length,
            });
            // These reactive percentages share a real 60% aggregate ceiling.
            // Another status icon above it has no additional defensive benefit.
            if (benefit > 0 && ['Reflect', 'Absorb', 'Lifesteal'].includes(status.name)) {
                const pct = Math.max(0, Number(status.percent) || 0);
                const used = cappedTotals.get(status.name) ?? 0;
                benefit *= pct > 0 ? Math.min(pct, Math.max(0, 60 - used)) / pct : 0;
                cappedTotals.set(status.name, Math.min(60, used + pct));
            }
            return total + benefit;
        }, 0);
    };
    const weapon = enemyHandWeapon(session);
    const weaponReach = weapon?.id
        && canAct(session, 'enemy', Math.max(1, Number(weapon.apCost ?? 40)))
        && (session.cooldowns.enemy[`weapon:${weapon.id}`] ?? 0) <= 0
        ? Math.max(1, Number(weapon.weaponRange ?? 1)) : 1;
    // Only an eligible attack with a longer reach can change this maximum.
    // Keep checking candidates after an unusable cast, including a sealed one.
    let damagingReach = weaponReach;
    const holdsBurst = pveEasyBandHoldsBurst(aiBandLevel(session.enemy.character), session.round);
    for (const jutsu of jutsuList(session.enemy)) {
        const range = Number(jutsu.range) || 0;
        if (range <= damagingReach || !(Number(jutsu.effectPower ?? 0) > 0) || isZeroDamageFortyApJutsu(jutsu)
            || hasMoveTag(jutsu) || jutsu.target === 'SELF' || (holdsBurst && !(Number(jutsu.ap ?? 40) < 60))) continue;
        // Range can be solved by moving. Use the same cast rules as the resolver.
        const plan = jutsuActionPlan(session, 'enemy', jutsu, aiTileForJutsu(session, jutsu));
        if (plan.accepted || plan.rejection === 'out-of-range') damagingReach = range;
    }
    let enemyHpAfterBasic: number | undefined;
    if (policy.considersSurvival && session.enemy.hp < session.enemy.maxHp * 0.35 && session.player.hp > 0) {
        enemyHpAfterBasic = session.enemy.hp;
        if (hexDistance(session.enemy.pos, session.player.pos) <= 1 && session.player.stamina >= BASIC_ATTACK_STAMINA) {
            // Only the universal, public basic attack is forecast. Never inspect
            // the player's hidden jutsu list to select a bespoke counter.
            const specialty = typeof session.player.character.specialty === 'string' ? session.player.character.specialty : 'Ninjutsu';
            const basic: SoloPveJutsu = { id: 'basic-attack', name: 'Basic Attack', type: specialty, effectPower: 10, ap: BASIC_ATTACK_AP, range: 1, tags: [] };
            enemyHpAfterBasic = applyJutsu(session.player, session.enemy, basic, weatherMult(session, basic), session.environment.biome, session.round + 1).opponent.hp;
        }
    }
    return {
        playerHp: session.player.hp,
        playerShield: session.player.shield,
        playerMaxHp: session.player.maxHp,
        enemyHp: session.enemy.hp,
        enemyShield: session.enemy.shield,
        enemyMaxHp: session.enemy.maxHp,
        playerPositive: statusValue(session.player, 'positive'),
        playerNegative: statusValue(session.player, 'negative'),
        enemyPositive: statusValue(session.enemy, 'positive'),
        enemyNegative: statusValue(session.enemy, 'negative'),
        distance: hexDistance(session.enemy.pos, session.player.pos),
        enemyReach: Math.max(1, damagingReach),
        enemyAp: session.ap.enemy,
        enemyChakra: session.enemy.chakra,
        enemyMaxChakra: session.enemy.maxChakra,
        enemyStamina: session.enemy.stamina,
        enemyMaxStamina: session.enemy.maxStamina,
        ...(enemyHpAfterBasic === undefined ? {} : { enemyHpAfterBasic }),
    };
}

/** Preview steps can change combat resources, statuses and item counts. Sealed
 * kit definitions are read-only. Spending an enemy item replaces the inventory
 * on its own character object. No resolver reads the presentation history. */
function previewFighter(value: PvpFighter): PvpFighter {
    return { ...value, character: { ...value.character }, statuses: value.statuses.map(status => ({ ...status })) };
}

function previewSession(session: SoloPveSession): SoloPveSession {
    // Extra actors, summons and boss transformations carry their own mutable state.
    if (session.companion || session.enemyCompanion || session.pendingCompanion || session.pendingEnemyCompanion
        || session.bossForms || session.bossHold || session.huntCombat) {
        return structuredClone({ ...session, events: [], log: [] });
    }
    return {
        ...session, events: [], log: [],
        player: previewFighter(session.player),
        enemy: previewFighter(session.enemy),
        ap: { ...session.ap },
        cooldowns: { player: { ...session.cooldowns.player }, enemy: { ...session.cooldowns.enemy } },
        itemCharges: { ...session.itemCharges }, itemsUsed: { ...session.itemsUsed },
        groundEffects: session.groundEffects.length ? structuredClone(session.groundEffects) : [],
        ...(session.shrineAi ? { shrineAi: { ...session.shrineAi } } : {}),
        ...(session.difficultyGuard ? { difficultyGuard: { ...session.difficultyGuard } } : {}),
        ...(session.weeklyBossGuard ? { weeklyBossGuard: { ...session.weeklyBossGuard } } : {}),
    };
}

function simulateEnemyAction(session: SoloPveSession, action: SoloPveAction): SoloPveSession | null {
    const copy = previewSession(session);
    return directAction(copy, 'enemy', action, {}, 'preview').applied ? copy : null;
}

type PlannedStep = { action: SoloPveAction; key: string; after: SoloPveSession; value: number };
type PlannerBudget = { simulations: number; immediateFinisher?: boolean };

/**
 * The first step of a bounded beam search through legal actions. A single
 * resolver-call budget spans every root and depth, and the highest tier may
 * see an entire five-action turn. Equal final states prefer immediate benefit
 * and then a stable action key. No wall clock influences a decision.
 */
function plannedEnemyAction(session: SoloPveSession, policy: EnemyTurnPolicy, jutsuOnly: boolean, budget: PlannerBudget = { simulations: 0 }): SoloPveAction | null {
    const start = enemyTurnSnapshot(session, policy);
    const rank = (from: SoloPveSession, actions: SoloPveAction[]): PlannedStep[] => {
        const steps: PlannedStep[] = [];
        for (const action of actions) {
            if (budget.simulations >= policy.maxSimulations) break;
            budget.simulations++;
            const after = simulateEnemyAction(from, action);
            if (after) steps.push({ action, key: enemyActionKey(action), after, value: enemyTurnValue(start, enemyTurnSnapshot(after, policy)) });
        }
        return steps.sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
    };
    const rankedFirsts = rank(session, plannerEnemyActions(session, policy).filter((action) => !jutsuOnly || action.type === 'jutsu'));
    const finisher = rankedFirsts.find((step) => step.after.player.hp <= 0 && step.after.enemy.hp > 0);
    if (finisher) {
        budget.immediateFinisher = true;
        return finisher.action;
    }
    const firsts = rankedFirsts.slice(0, policy.firstActionBeam);
    // A movement opener may have little immediate value but unlock two hits.
    // Keep its best representative even beneath a pile of utility candidates.
    if (policy.lookahead > 1) {
        const movement = rankedFirsts.find((step) => step.after.enemy.pos !== session.enemy.pos);
        if (movement && !firsts.includes(movement)) firsts.push(movement);
    }
    let best: { key: string; value: number; firstValue: number; action: SoloPveAction } | null = null;
    const consider = (step: PlannedStep, root: PlannedStep) => {
        // Equal final states prefer the useful immediate action. A gratuitous
        // dash before an identical ranged hit should not win by its ID alone.
        if (!best || step.value > best.value || (step.value === best.value
            && (root.value > best.firstValue || (root.value === best.firstValue && root.key.localeCompare(best.key) < 0)))) {
            best = { key: root.key, value: step.value, firstValue: root.value, action: root.action };
        }
    };
    for (const first of firsts) consider(first, first);
    let frontier = firsts.map((step) => ({ step, root: step }));
    for (let depth = 1; depth < policy.lookahead && budget.simulations < policy.maxSimulations && frontier.length; depth++) {
        const next: typeof frontier = [];
        for (const { step, root } of frontier) {
            if (budget.simulations >= policy.maxSimulations) break;
            if (step.after.status !== 'active' || step.after.activeSide !== 'enemy' || step.after.actionsThisTurn >= MAX_ACTIONS) continue;
            for (const child of rank(step.after, plannerEnemyActions(step.after, policy))) {
                consider(child, root);
                next.push({ step: child, root });
            }
        }
        frontier = next.sort((a, b) => b.step.value - a.step.value || a.root.key.localeCompare(b.root.key) || a.step.key.localeCompare(b.step.key))
            .slice(0, policy.firstActionBeam);
    }
    // Preserve real advances (closing range, surviving, damage, useful setup),
    // and end dry turns rather than spend leftover AP on lateral Flickers.
    const chosen = best as { key: string; value: number; action: SoloPveAction } | null;
    return chosen && chosen.value > enemyTurnValue(start, start) + 0.001 ? chosen.action : null;
}

/** Deterministic work-count seam for bounded planner and regression fixtures. */
export function planStandardPveEnemyActionForTest(session: SoloPveSession, policy: EnemyTurnPolicy): { action: SoloPveAction | null; simulations: number } {
    const budget = { simulations: 0 };
    const action = plannedEnemyAction(session, policy, false, budget);
    return { action, simulations: budget.simulations };
}

/** The best jutsu for this bracket: the scorer's pick, or a planned combination's first cast. */
function bestJutsuForPolicy(session: SoloPveSession, policy: EnemyTurnPolicy): SoloPveAction | null {
    if (policy.tier !== 'novice') return plannedEnemyAction(session, policy, true);
    const candidate = legalJutsuCandidates(session)[0];
    return candidate ? jutsuCandidateAction(candidate) : null;
}

/**
 * One decision, in the original priority order: competence-gated counterplay,
 * then authored rules, then the generic policy. An authored rule with a
 * SPECIFIC intent (a scripted opener, a basic attack, a heal) is honoured when
 * the resolver would accept it; a rule asking for "the best jutsu" and the
 * generic fallback are decided by the bracket policy.
 */
export function chooseStandardPveEnemyAction(session: SoloPveSession, policy: EnemyTurnPolicy): SoloPveAction | null {
    const filler = enemyFillerAction(session);
    if (filler) return filler;
    const tactic = policy.tier === 'novice' ? aiTacticalAction(session) : null;
    if (tactic && enemyActionLegal(session, tactic)) return tactic;
    if (!policy.considersSurvival || session.enemy.hp >= session.enemy.maxHp * .35) {
        const approach = distantGapClosingAction(session);
        if (approach) return approach;
    }
    const budget: PlannerBudget = { simulations: 0 };
    let planned: SoloPveAction | null | undefined;
    const getPlan = () => planned === undefined ? planned = plannedEnemyAction(session, policy, false, budget) : planned;
    // Even an authored heal/defense must not steal an obvious legal finishing
    // blow. Preserve authored tells/openers otherwise, and cache the search so
    // multiple matching rules cannot multiply its deterministic work budget.
    if (policy.tier !== 'novice' && session.player.hp <= session.player.maxHp * 0.35) {
        const pick = getPlan();
        if (budget.immediateFinisher) return pick;
    }
    const program = validateServerAiRules(session.enemy.character.aiRules, jutsuList(session.enemy).map((jutsu) => jutsu.id));
    if (program.ok) {
        for (const rule of program.rules) {
            if (!authoredAiRuleMatches(session, rule)) continue;
            if (rule.action === 'use_highest_power_jutsu' || rule.action === 'use_best_legal_jutsu') {
                // Generic catalog fallback means "play well", so basics and
                // survival/utility must compete with the best jutsu too.
                if (policy.tier !== 'novice') return getPlan();
                const pick = bestJutsuForPolicy(session, policy);
                if (pick) return pick;
                continue;
            }
            if (policy.tier !== 'novice' && rule.condition !== 'specific_round') {
                const specific = rule.action === 'use_specific_jutsu'
                    ? jutsuList(session.enemy).find((entry) => entry.id === rule.jutsuId) : undefined;
                const utilityIntent = ['heal', 'defend', 'buff', 'clear_player_buffs', 'cleanse_self', 'use_movement_jutsu'].includes(rule.action)
                    || (specific && (specific.target === 'SELF' || hasMoveTag(specific)));
                if (utilityIntent) return getPlan();
            }
            const action = authoredAiRuleAction(session, rule, () => legalJutsuCandidates(session), true);
            if (action && enemyActionLegal(session, action)) return action;
        }
    }
    if (policy.tier !== 'novice') return getPlan();
    const jutsu = bestJutsuForPolicy(session, policy);
    if (jutsu) return jutsu;
    for (const fallback of [{ type: 'basicAttack' } as SoloPveAction, enemyMoveTowardPlayerAction(session)]) {
        if (fallback && enemyActionLegal(session, fallback)) return fallback;
    }
    return null;
}

/**
 * The standard-PvE enemy turn. Hard limits: MAX_ACTIONS actions (the engine's
 * own cap), the AP the engine grants, and an iteration guard. It never repeats
 * a rejected action: if the resolver refuses one (it should not, every choice
 * was checked), the turn ends instead of burning the guard on the same pick.
 */
function runStandardPveEnemyTurn(
    session: SoloPveSession,
    policy: EnemyTurnPolicy = enemyTurnPolicyForEncounter({
        level: Math.max(1, Number(session.enemy.character.level) || 1), masterAi: session.enemy.character.masterAi === true,
        kind: session.encounter.kind, difficulty: session.enemy.character.pveDifficulty,
    }),
): void {
    const turnOver = () => session.actionsThisTurn >= MAX_ACTIONS
        || (policy.legacyTurnEnd && session.ap.enemy < 30 && !enemyFillerAction(session));
    let guard = 0;
    while (session.status === 'active' && session.activeSide === 'enemy' && guard++ < MAX_ACTIONS + 2) {
        if (bossHoldRaised(session)) return;
        const filler = enemyFillerAction(session);
        if (filler) {
            if (!directAction(session, 'enemy', filler, {}).applied) { endSoloPveTurn(session); break; }
            continue;
        }
        if (enemyTargetsCompanion(session) && enemyActsOnCompanion(session)) {
            if (session.status === 'active' && session.activeSide === 'enemy' && turnOver()) endSoloPveTurn(session);
            continue;
        }
        const action = chooseStandardPveEnemyAction(session, policy);
        if (!action || !directAction(session, 'enemy', action, {}).applied) {
            if (session.status === 'active' && session.activeSide === 'enemy') endSoloPveTurn(session);
            break;
        }
        if (session.status === 'active' && session.activeSide === 'enemy' && turnOver()) endSoloPveTurn(session);
    }
    if (session.status === 'active' && session.activeSide === 'enemy') endSoloPveTurn(session);
}

/**
 * Test seam: one standard-PvE enemy turn under an explicit bracket policy, so a
 * test can compare brackets on an IDENTICAL session (same stats, kit and board)
 * and prove a higher bracket chooses better without any numeric difference.
 */
export function runStandardPveEnemyTurnForTest(session: SoloPveSession, policy: EnemyTurnPolicy): void {
    runStandardPveEnemyTurn(session, policy);
}

export function runSoloPveAiUntilPlayer(session: SoloPveSession): void {
    if (bossHoldRaised(session)) return;
    if(session.pendingEnemyCompanion&&session.activeSide==='enemy'&&session.status==='active'){
        const cue=session.encounter.metadata?.summonCue;
        if(cue==='opening'||cue==='exchange'&&session.round>1||cue==='answer'&&session.companion||cue==='wounded'&&session.enemy.hp*2<=session.enemy.maxHp){
            directAction(session,'enemy',{type:'summon'},{});
        }
    }
    if (standardPvePlannerApplies({
        policy: session.enemy.character.aiTurnPolicy,
        kind: session.encounter.kind,
        missionTactics: session.enemy.character.missionTactics === true,
        weeklyBoss: !!session.weeklyBossGuard,
    }) || weeklyBossPlannerApplies({
        policy: session.enemy.character.aiTurnPolicy,
        kind: session.encounter.kind,
        missionTactics: session.enemy.character.missionTactics === true,
        weeklyBoss: !!session.weeklyBossGuard,
    }) || shrinePlannerApplies({ policy: session.enemy.character.aiTurnPolicy, kind: session.encounter.kind })) {
        runStandardPveEnemyTurn(session);
        return;
    }
    let guard = 0;
    while (session.status === 'active' && session.activeSide === 'enemy' && guard++ < MAX_ACTIONS + 2) {
        if (bossHoldRaised(session)) return;
        const filler = enemyFillerAction(session);
        if (filler) {
            if (!directAction(session, 'enemy', filler, {}).applied) { endSoloPveTurn(session); break; }
            continue;
        }
        if (enemyTargetsCompanion(session) && enemyActsOnCompanion(session)) {
            if (session.status === 'active' && session.activeSide === 'enemy' && (session.actionsThisTurn >= MAX_ACTIONS
                || (session.ap.enemy < 30 && !enemyFillerAction(session)))) endSoloPveTurn(session);
            continue;
        }
        // This sealed opt-in belongs only to the four authored mission slots.
        // Shared NPCs and pre-existing sessions keep generic counter/heal priority.
        const missionTactics = session.encounter.kind === 'mission' && session.enemy.character.missionTactics === true;
        const flickered = aiJustFlickered(jutsuList(session.enemy), session.cooldowns.enemy, session.actionsThisTurn);
        const continuation = flickered ? distantGapClosingAction(session) : null;
        const continuationJutsu = continuation?.type === 'jutsu'
            ? jutsuList(session.enemy).find(jutsu => jutsu.id === continuation.jutsuId) : undefined;
        const continuationPlan = continuationJutsu && continuation?.type === 'jutsu'
            ? jutsuActionPlan(session, 'enemy', continuationJutsu, continuation.tile) : null;
        const fundedHit = continuationPlan?.accepted && continuationPlan.hitsOpponent ? continuation : null;
        let tactic = missionTactics ? null : aiTacticalAction(session, !!fundedHit);
        const approach = fundedHit && tactic?.type !== 'basicHeal' ? fundedHit : tactic ? null : distantGapClosingAction(session);
        if (approach) tactic = null;
        const authored = tactic ? null : (approach ?? authoredAiAction(session, missionTactics) ?? (missionTactics ? { type: 'wait' as const } : null));
        const jutsu = tactic || authored ? null : aiJutsu(session);
        // A chosen action the resolver refuses (Elemental Seal on an elemental
        // jutsu, a jutsu range the scorer treats as unlimited) changes nothing, so
        // re-picking it only burns the guard and forfeits the turn. Fall through to
        // the same basic-attack / move chain used when nothing was chosen.
        const chosen: SoloPveAction | null = tactic ?? authored
            ?? (jutsu ? { type: 'jutsu', jutsuId: jutsu.jutsu.id, ...(jutsu.tile === undefined ? {} : { tile: jutsu.tile }) } : null);
        const chosenApplied = chosen ? directAction(session, 'enemy', chosen, {}).applied : false;
        if (!chosenApplied) {
            const attacked = hexDistance(session.enemy.pos, session.player.pos) <= 1 && canAct(session, 'enemy', BASIC_ATTACK_AP) && session.enemy.stamina >= BASIC_ATTACK_STAMINA
                && directAction(session, 'enemy', { type: 'basicAttack' }, {}).applied;
            if (!attacked && !moveEnemyTowardPlayer(session)) endSoloPveTurn(session);
        }
        if (session.status === 'active' && session.activeSide === 'enemy' && (session.actionsThisTurn >= MAX_ACTIONS
            || (session.ap.enemy < 30 && !enemyFillerAction(session)))) {
            endSoloPveTurn(session);
        }
    }
    if (session.status === 'active' && session.activeSide === 'enemy') endSoloPveTurn(session);
}

export function applySoloPveAction(
    source: SoloPveSession,
    action: SoloPveAction,
    opts: SoloPveEngineOptions = {},
): SoloPveActionResult {
    if (source.huntCombat) return applyHuntCombatAction(source, action, opts);
    if (action.type === 'huntAction') return { applied: false, reason: 'not-a-hunt-battle', session: source };
    // A raised proof Hold pauses the fight: the boss waits at its floor until
    // the run's duel is won (api/solo-pve/_boss-hold-proof.ts breaks it). The
    // player may still leave the fight.
    if (bossHoldRaised(source) && source.status === 'active' && action.type !== 'flee' && action.type !== 'abandon') {
        return { applied: false, reason: 'boss-hold-raised', session: source };
    }
    const session = cloneSession(source);
    if (session.encounter.kind === 'hollow-gate' && session.status === 'active') {
        session.hollowGateRoundLimit = HOLLOW_GATE_SHINOBI_ROUND_LIMIT;
        if (session.hollowGateTelegraph?.round !== session.round) sealHollowGateTelegraph(session);
    }
    const result = directAction(session, 'player', action, opts);
    if (result.applied) continueSoloPveExchange(session, 'action');
    return { ...result, session };
}

/** A threshold hit can spend the last AP. Keep the remaining turn on the
 * same side until its duel settles. A Hold raised by a companion or an enemy
 * action is already past the player's companion phase. */
export function continueSoloPveExchange(session: SoloPveSession, from: 'action' | 'hold'): void {
    if (session.status !== 'active' || bossHoldRaised(session)) return;
    const companionPlayed = from === 'hold' && session.activeSide === 'enemy';
    if (session.activeSide === 'player' && !playerHasLegalAction(session)) endSoloPveTurn(session);
    if (session.status !== 'active' || session.activeSide !== 'enemy') return;
    if (!companionPlayed) runSoloPveCompanionPhase(session);
    if (session.status !== 'active' || bossHoldRaised(session)) return;
    runSoloPveAiUntilPlayer(session);
    if ((session.activeSide as SoloPveSide) === 'player' && session.status === 'active' && session.enemyCompanion && !bossHoldRaised(session)) {
        runSoloPveCompanionPhase(session, 'enemy');
    }
}
