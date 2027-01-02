import { damageCombatHealth } from '../combat-core/health.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { randomInt, randomUUID } from 'crypto';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import type { PvpFighter, PvpGroundEffect, PvpSession, PvpStatus, HitFxTarget, CombatVfxTarget, CombatVfxKey } from './session.js';
import { COMBAT_RESOURCES_V2, v2ResourceRegen, v2PoisonOnSpend } from '../_combat-resources.js';
import { GRID_H, GRID_W, MAX_ACTIONS, MAX_ROUNDS, SESSION_TTL } from '../combat-core/constants.js';
import { isPvpSessionLapsed } from './_lapse-rules.js';
import { terminalizeLapsedPvpSession } from './_lapse.js';
import { hexDistance as distance, hexNeighbors, nextStepToward } from '../combat-core/grid.js';
import { BASIC_CLEAR_RANGE } from '../../shared/combat-basic-actions.js';
import { tickCombatCooldowns } from '../combat-core/cooldowns.js';
import { expireShield, timeShieldGain } from '../combat-core/shields.js';
import { adjustedApCost, TEMPO_AP_SWING } from '../combat-core/resources.js';
import { castHeaderLine } from '../combat-core/cast-flavor.js';
import { isForgedNamedWeaponId } from '../save/_forged-items.js';
import { resolveJutsu as resolveCoreJutsu, type ResolveJutsuMetadata } from '../combat-core/resolveJutsu.js';
import {
    DISCIPLINE_OFFENSE_FIELD,
    DRAIN_BASE_TICK,
    MAX_WOUND_STACKS,
    STUN_AP_PENALTY,
    ampMultiplierFromStatuses,
    armorRawDrFromCharacter,
    disciplineBonusesFromStatuses,
    dotMitigationFromRawDr,
    drainTick,
    drContributionFromStatuses,
    getOffense,
    generalsBonusFromStatuses,
    directDamageBaseFormula,
    directDamageNumberFormula,
    healMultiplierFromStatuses,
    healAmountForMastery,
    JUTSU_MAX_LEVEL,
    jutsuLevelCapForLevel,
    perRankStatCap,
    POISON_CAP_BY_RANK,
    POISON_DEFAULT_PCT,
    poisonPercentForTag,
    PUSH_PULL_TILES,
    postDamageFormula,
    postDamagePercentAmount,
    scaledTagPercent as scaleCombatTagPercent,
    shieldAmountForMastery,
    weaponAmpTagCap,
    WEAPON_POISON_TAG_CAP,
    statusDurationFor,
    weaponDrainTick,
    weaponFlatTagAmount,
    weaponHealAmount,
    weatherMultiplier,
    withDisciplineBonuses,
    withGeneralsBonus,
    woundAmountForFinalDamage,
} from '../combat-core/formulas.js';
import {
    activeCombatStatuses,
    addCombatStatus,
    capDeferredCombatStatusStacks,
    hasCombatStatus,
    groundStatusRemovalNote,
    removeActiveCombatStatusesByKind,
    removeActiveCombatStatusesByName,
    removeCombatStatusesByKind,
    sumActiveCombatStatusPercent,
    tickCombatStatuses,
} from '../combat-core/statuses.js';
import type { CombatFxEvent, CombatTag } from '../combat-core/types.js';
import { rankedCombatLevel } from './_ranked-format.js';
import {
    CASTER_WARD_VFX_KEYS as VFX_CASTER_WARD_KEYS,
    ELEMENTAL_60_VFX_KEYS as VFX_ELEMENTAL_60_KEYS,
    MAX_COMBAT_VFX_TILES,
    canonicalJutsuTagNames,
    semanticJutsuVfx,
    semanticKeyForJutsuTags,
} from '../combat-core/jutsu-vfx.js';

// Internal floating-number event before it's mapped to a concrete fighter slot.
// `self` = the caster / ticking fighter, `opp` = the opponent — resolved to
// p1/p2 by the handler (which knows the acting role). Mirrors the log line that
// is pushed alongside it, so the flying number equals the logged damage/heal.
type HitFxEvent = CombatFxEvent;
function pushFx(fx: HitFxEvent[], who: 'self' | 'opp', amount: number, kind: 'damage' | 'heal') {
    if (amount > 0) fx.push({ who, amount: Math.round(amount), kind });
}
type RelativeVfxEvent = Omit<CombatVfxTarget, 'target'> & { who: 'self' | 'opp' };
// durationMs values are ~25% longer than the original tuning so plates linger a
// beat longer on screen. Keep this table in sync with the client-side
// `COMBAT_VFX_REGISTRY` in shinobij.client/src/lib/combat-vfx.ts.
const VFX_DEFAULTS: Record<CombatVfxKey, { durationMs: number; maxParticles: number }> = {
    fire: { durationMs: 850, maxParticles: 20 },
    fire60: { durationMs: 1050, maxParticles: 24 },
    water: { durationMs: 900, maxParticles: 18 },
    water60: { durationMs: 1100, maxParticles: 24 },
    wind: { durationMs: 780, maxParticles: 16 },
    wind60: { durationMs: 1000, maxParticles: 24 },
    lightning: { durationMs: 700, maxParticles: 18 },
    lightning60: { durationMs: 900, maxParticles: 24 },
    earth: { durationMs: 900, maxParticles: 16 },
    earth60: { durationMs: 1050, maxParticles: 24 },
    blood: { durationMs: 850, maxParticles: 18 },
    shadow: { durationMs: 930, maxParticles: 16 },
    poison: { durationMs: 950, maxParticles: 16 },
    magma: { durationMs: 950, maxParticles: 22 },
    metal: { durationMs: 800, maxParticles: 14 },
    slash: { durationMs: 530, maxParticles: 8 },
    impact: { durationMs: 580, maxParticles: 10 },
    pierce: { durationMs: 580, maxParticles: 10 },
    heal: { durationMs: 1030, maxParticles: 16 },
    shield: { durationMs: 1130, maxParticles: 14 },
    reflect: { durationMs: 1030, maxParticles: 14 },
    absorb: { durationMs: 1030, maxParticles: 14 },
    spark: { durationMs: 700, maxParticles: 18 },
    seal: { durationMs: 950, maxParticles: 14 },
    wound: { durationMs: 780, maxParticles: 12 },
    burn: { durationMs: 900, maxParticles: 18 },
    poisonCloud: { durationMs: 1130, maxParticles: 18 },
    drain: { durationMs: 1050, maxParticles: 16 },
    cleanse: { durationMs: 950, maxParticles: 14 },
    buff: { durationMs: 1030, maxParticles: 14 },
    debuff: { durationMs: 950, maxParticles: 14 },
    throwable: { durationMs: 650, maxParticles: 10 },
    weapon: { durationMs: 550, maxParticles: 8 },
    namedWeapon: { durationMs: 780, maxParticles: 14 },
    heavy: { durationMs: 780, maxParticles: 16 },
    ko: { durationMs: 1050, maxParticles: 24 },
};
function vfxEvent(
    who: 'self' | 'opp',
    key: CombatVfxKey,
    anchor: CombatVfxTarget['anchor'],
    intensity: CombatVfxTarget['intensity'] = 'normal',
    patch: Partial<Omit<RelativeVfxEvent, 'who' | 'key' | 'anchor' | 'intensity'>> = {},
): RelativeVfxEvent {
    const defaults = VFX_DEFAULTS[key] ?? VFX_DEFAULTS.impact;
    return {
        who,
        key,
        anchor,
        intensity,
        durationMs: patch.durationMs ?? defaults.durationMs,
        persistent: patch.persistent,
        maxParticles: patch.maxParticles ?? defaults.maxParticles,
        tiles: patch.tiles?.slice(0, MAX_COMBAT_VFX_TILES),
    };
}
import type { ActionReceiptCategory } from '../_receipts.js';

// Readable fallback label + category per raw move action, used to seed the
// receipt metadata before the switch. Branches that resolve a real jutsu/item
// overwrite both; the terminal/system actions rely on these entries so a
// historical log never shows a bare protocol string like "claim-afk-win".
const DEFAULT_ACTION_LABELS: Record<string, string> = {
    wait: 'Wait',
    move: 'Move',
    clear: 'Clear',
    cleanse: 'Cleanse',
    flee: 'Flee',
    basicAttack: 'Basic Attack',
    basicHeal: 'Basic Heal',
    jutsu: 'Jutsu',
    weapon: 'Weapon Attack',
    item: 'Item',
    'claim-afk-win': 'Forfeit Win Claimed',
    join: 'Join Battle',
};

const DEFAULT_ACTION_CATEGORIES: Record<string, ActionReceiptCategory> = {
    wait: 'turn',
    move: 'movement',
    clear: 'basic',
    cleanse: 'basic',
    flee: 'turn',
    basicAttack: 'basic',
    basicHeal: 'basic',
    jutsu: 'jutsu',
    weapon: 'weapon',
    item: 'item',
    'claim-afk-win': 'system',
    join: 'system',
};
import { replayCommittedPvpTerminalEffects } from './_committed-terminal-effects.js';
import { canCancelUnstartedPvpDuel, isCancelledUnstartedPvpDuel, pvpJoinWindowLapsed } from '../../shared/pvp-cancellation.js';
import { commitPvpSessionMutation } from './_session-mutation.js';
import { closeLapsedJoinWindow, closeUnjoinedPvpSession, enforcePvpTurnDeadlineLocked, notifyPvpNoShow, pvpTurnLapsed } from './_turn-deadline.js';
import { PVP_PREFIGHT_COUNTDOWN_MS, PVP_TURN_MS } from '../../shared/pvp-turn.js';
import {
    replayCommittedPvpActionReceipt,
    withPvpActionReceiptReplay,
} from './_action-receipt-replay.js';
import { ensurePvpSectorWarRegistration } from './_sector-war-continuation.js';
import { ensureKageDuelAdmission } from '../village/_kage-settle.js';
import {
    TAG_ALIASES,
    STACKABLE_STATUS,
    CAPPED_AMP_TAGS,
    REQUIRES_DAMAGE_TAGS,
    COPY_EXCLUDED_BUFFS,
} from './_tags.js';
import { catalogWeaponFlatTags } from './_weapon-tags.js';
import {
    createCanonicalGroundEffect,
    groundFieldOpeningHit,
    resolveJutsuActionPlan,
} from '../combat-core/resolve-jutsu-action.js';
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
import { loadPvpRewardRecoverySnapshot } from './_reward-recovery.js';
import { pvpRewardCompletionStatus } from './_reward-completion.js';

// Combat formula constants and pure numeric helpers live in combat-core/formulas.
// move.ts keeps PvP session/API glue, tag aliases, grid mutation, and log wording.

type PvpRole = 'p1' | 'p2';

// Legacy rows pre-date the opener stamp and used p1 as the implicit opener
// (p2 ended every round). New sessions stamp the randomly selected first actor;
// keeping this fallback preserves in-flight legacy matches while making every
// newly-created match grant both fighters one turn per round.
function roundOpenerFor(session: PvpSession): PvpRole {
    return session.roundOpener === 'p2' ? 'p2' : 'p1';
}

// Shields are renewable effective HP, so an unbounded `old + gain` lets a stall
// build bank arbitrarily more health than an offense build can ever remove. Cap
// live shield at one base health bar, with the existing 5,000 absolute item cap
// as a second ceiling for high-HP fighters.
export const PVP_ABSOLUTE_SHIELD_CAP = 5_000;
export function pvpLiveShieldCap(fighter: Pick<PvpFighter, 'maxHp'>): number {
    return Math.max(0, Math.min(PVP_ABSOLUTE_SHIELD_CAP, Number(fighter.maxHp) || 0));
}
function boundedShield(fighter: Pick<PvpFighter, 'shield' | 'maxHp'>): number {
    return Math.max(0, Math.min(Number(fighter.shield) || 0, pvpLiveShieldCap(fighter)));
}
function withBoundedShield(fighter: PvpFighter): PvpFighter {
    const shield = boundedShield(fighter);
    return shield === fighter.shield ? fighter : { ...fighter, shield };
}

function idleTurnReachedClientDeadline(session: PvpSession, now = Date.now()): boolean {
    const turnStartedAt = Number(session.turnStartedAt);
    return Number.isFinite(turnStartedAt) && now >= turnStartedAt + PVP_TURN_MS;
}

// ─── Tile helpers ─────────────────────────────────────────────────────────────
function barrierTiles(round: number, ...fighters: PvpFighter[]): number[] {
    return fighters.flatMap(f => activeStatuses(f, round)
        .filter(s => s.name === 'Barrier' && typeof s.amount === 'number')
        .map(s => s.amount!));
}
function tileBlocked(tile: number, round: number, ...fighters: PvpFighter[]) {
    return barrierTiles(round, ...fighters).includes(tile);
}
// ─── Jutsu types ──────────────────────────────────────────────────────────────
type JutsuTag = CombatTag;
type PvpItem = {
    id?: string;
    name?: string;
    slot?: string;
    weaponEp?: number;
    weaponElement?: string;
    weaponRange?: number;
    weaponCooldown?: number;
    apCost?: number;
    weaponTags?: JutsuTag[];
    weaponEffect?: string;
    weaponEffectValue?: number;
    weaponEffectTarget?: string;
    restoreChakra?: number;
    restoreStamina?: number;
};
type Jutsu = {
    id: string;
    name: string;
    type: string;
    element?: string;
    // Weather affinity, decoupled from the cosmetic `element`. Mirrors the
    // client (shinobij.client/src/lib/elements.ts weatherElementOf): a base
    // element gains/loses with weather; "None" or absent → no weather effect.
    weatherElement?: string;
    /** Cosmetic 60 AP plate chosen in the Bloodline Builder. */
    visualEffect?: string;
    target?: string;
    range?: number;
    ap?: number;
    cooldown?: number;
    effectPower?: number;
    isUtility?: boolean;
    /** Internal server stamp: this cast was synthesized from equipped weapon data. */
    weaponSwing?: boolean;
    /** Internal server stamp: the swing's weapon is a forged Named Weapon. */
    namedWeaponSwing?: boolean;
    /** Internal server stamp: a built-in weapon's authored flat Heal/Shield. */
    catalogWeaponFlat?: Partial<Record<'Heal' | 'Shield', number>>;
    bloodlineRank?: string;
    method?: string;
    chakraCost?: number;
    staminaCost?: number;
    tags?: JutsuTag[];
    battleDescription?: string;
    // Weapon strikes set this when the wielder lacks the weapon's element (or the
    // weapon has no element at all). resolveBaseDamage folds it into the
    // Bloodline-Seal branch so the swing gets NO bloodline damage multiplier —
    // the "an elemental weapon only rides the bloodline boost when its element is
    // one the wielder has awakened" rule. Absent/false on real jutsu and basic
    // attacks, so their bloodline boost is unchanged.
    suppressBloodline?: boolean;
};

// Canonicalize a tag name via the shared alias map (./_tags). Sessions are
// sealed with canonical names already; this stays as a defensive normalizer so
// applyJutsu also works on raw/un-sanitized inputs (e.g. the engine tests).
function normalizeTagName(name: string): string {
    return TAG_ALIASES[name] ?? name;
}

function normalizeJutsuMethod(method?: string): string {
    if (method === 'AOE_LINE') return 'INSTANT_EFFECT';
    return method ?? 'SINGLE';
}

function nameMatches(name: string, canonicalName: string): boolean {
    return normalizeTagName(name) === canonicalName;
}

function normalizeEquipmentSlot(slot?: string): string {
    if (slot === 'weapon') return 'hand';
    if (slot === 'armor') return 'body';
    if (slot === 'accessory') return 'aura';
    return slot ?? '';
}

function equippedPvpItem(fighter: PvpFighter, itemId?: string, itemName?: string): PvpItem | null {
    const items = ((fighter.character.pvpItems as PvpItem[] | undefined) ?? []);
    const equipment = (fighter.character.equipment as Record<string, string | undefined> | undefined) ?? {};
    const equippedIds = new Set(Object.values(equipment).filter((id): id is string => Boolean(id)));
    return items.find(item =>
        Boolean(item.id) &&
        equippedIds.has(item.id!) &&
        ((itemId && item.id === itemId) || (!itemId && itemName && item.name === itemName))
    ) ?? null;
}

function vfxTagNames(tags?: JutsuTag[]): string[] {
    return canonicalJutsuTagNames(tags);
}
function vfxForTagEffect(tags: JutsuTag[] | undefined, intensity: CombatVfxTarget['intensity'] = 'minor'): RelativeVfxEvent[] {
    const key = semanticKeyForJutsuTags(vfxTagNames(tags), false) as CombatVfxKey | null;
    if (!key) return [];
    const selfVisual = VFX_CASTER_WARD_KEYS.has(key);
    return [vfxEvent(selfVisual ? 'self' : 'opp', key, selfVisual ? 'caster' : 'target', intensity)];
}
function strongestDamageRatio(fx: HitFxEvent[] | undefined, self: PvpFighter, opponent: PvpFighter): number {
    let ratio = 0;
    for (const event of fx ?? []) {
        if (event.kind !== 'damage') continue;
        const maxHp = event.who === 'self' ? self.maxHp : opponent.maxHp;
        ratio = Math.max(ratio, event.amount / Math.max(1, maxHp));
    }
    return ratio;
}
function intensityFromHit(fx: HitFxEvent[] | undefined, self: PvpFighter, opponent: PvpFighter, ko = false): CombatVfxTarget['intensity'] {
    if (ko) return 'finisher';
    return strongestDamageRatio(fx, self, opponent) >= 0.18 ? 'heavy' : 'normal';
}
function vfxForJutsu(
    jutsu: Jutsu,
    self: PvpFighter,
    opponent: PvpFighter,
    fx: HitFxEvent[] | undefined,
    opts: { ground?: boolean; area?: boolean; tiles?: number[]; persistent?: boolean; ko?: boolean; who?: 'self' | 'opp' } = {},
): RelativeVfxEvent {
    const measuredIntensity = intensityFromHit(fx, self, opponent, !!opts.ko);
    const semantic = semanticJutsuVfx(jutsu, { ground: opts.ground || opts.area, area: opts.area, heavy: measuredIntensity === 'heavy', ko: opts.ko });
    const key = semantic.key as CombatVfxKey;
    const intensity = measuredIntensity === 'finisher' ? measuredIntensity : VFX_ELEMENTAL_60_KEYS.has(key) ? 'heavy' : measuredIntensity;
    const anchor = semantic.anchor;
    const who = opts.who ?? (anchor === 'caster' ? 'self' : 'opp');
    return vfxEvent(who, key, anchor, intensity, {
        persistent: opts.persistent,
        tiles: opts.tiles,
    });
}
function reactionVfx(beforeDefender: PvpFighter, afterDefender: PvpFighter, fx: HitFxEvent[] | undefined): RelativeVfxEvent[] {
    const out: RelativeVfxEvent[] = [];
    if (beforeDefender.shield > afterDefender.shield) out.push(vfxEvent('opp', 'shield', 'target', 'minor'));
    if ((fx ?? []).some(event => event.who === 'self' && event.kind === 'damage')) out.push(vfxEvent('opp', 'reflect', 'target', 'minor'));
    if ((fx ?? []).some(event => event.who === 'opp' && event.kind === 'heal')) out.push(vfxEvent('opp', 'absorb', 'target', 'minor'));
    return out;
}

// ─── Stat helpers ─────────────────────────────────────────────────────────────
function generalsBonus(f: PvpFighter, round: number): number {
    return generalsBonusFromStatuses(activeStatuses(f, round), nameMatches);
}

function disciplineBonuses(f: PvpFighter, round: number): Record<string, number> {
    return disciplineBonusesFromStatuses(activeStatuses(f, round), nameMatches);
}
// ─── Fighter helpers ──────────────────────────────────────────────────────────
function activeStatuses(f: PvpFighter, round: number) {
    return activeCombatStatuses(f.statuses, round);
}
// `round` is REQUIRED: a status scheduled for a future round (activeRound =
// round + 1) must never read as active in the current turn. Defaulting the
// round (the old `= Infinity`) silently treated not-yet-active statuses as live
// if a caller forgot to pass it — so the type now forces every call site to be
// explicit about which round it's asking about.
function hasStatus(f: PvpFighter, name: string, round: number) {
    return hasCombatStatus(f.statuses, name, round, nameMatches);
}
function addStatus(f: PvpFighter, s: PvpStatus, currentRound?: number): PvpFighter {
    // v4.3: apply duration override (IDG/IDT/DDG/DDT → 2 rounds), then either stack or replace.
    return {
        ...f,
        statuses: addCombatStatus(f.statuses, s, {
            durationFor: (name, fallback) => s.source === 'item-smoke-bomb' ? fallback : statusDurationFor(name, fallback),
            isStackable: name => STACKABLE_STATUS.has(name),
            nameMatches,
            currentRound,
        }),
    };
}
// Sum the percents of every active stack of a status. Used by the post-damage
// defensive tags (Absorb/Reflect/Lifesteal): they stack additively and the
// total is hard-capped at 60% downstream by cappedPostDamage. A single stack
// sums to itself, so this is behaviour-preserving for the common case.
function sumActivePct(f: PvpFighter, name: string, round: number, fallback = 30): number {
    return sumActiveCombatStatusPercent(f.statuses, name, round, fallback);
}
// Most jutsu statuses resolve next round, except INSTANT_EFFECT ground-zone
// jutsus where the enemy is standing in the zone on cast. Bloodline Seal's
// status-specific instant timing is handled separately below so it does not
// change any other tag on the same jutsu (for example, Drain).
function jutsuStatusesResolveNextRound(jutsu: Pick<Jutsu, 'bloodlineRank' | 'target' | 'method'>) {
    return !(jutsu.target === 'EMPTY_GROUND' && normalizeJutsuMethod(jutsu.method) === 'INSTANT_EFFECT');
}
function statusForJutsu(jutsu: Pick<Jutsu, 'bloodlineRank' | 'target' | 'method'>, status: PvpStatus, round: number, immediate = false): PvpStatus {
    // Copy/Mirror can pass through a status that is itself yielding to a refresh.
    // A new cast authors a fresh lifecycle and must not inherit that retirement.
    const fresh = { ...status };
    delete fresh.inactiveRound;
    if (immediate) return fresh;
    return jutsuStatusesResolveNextRound(jutsu) ? { ...fresh, activeRound: round + 1 } : fresh;
}
function addJutsuStatus(f: PvpFighter, jutsu: Pick<Jutsu, 'bloodlineRank' | 'target' | 'method'>, status: PvpStatus, round: number, immediate = false): PvpFighter {
    return addStatus(f, statusForJutsu(jutsu, status, round, immediate), round);
}
// Wound is a stacking bleed DoT (every cast adds a stack, all stacks tick). Per-hit
// magnitude is rank-capped, but the STACK COUNT was unbounded → repeated casts
// compounded into unwinnable bleed-lock. Cap concurrent Wound stacks: keep the
// MAX_WOUND_STACKS highest-amount ones (ties → most-recently-applied wins, so a
// re-cast refreshes rather than being dropped). Mirrors client combat-math
// capWoundStacks — KEEP IN SYNC (parity test).
function capWoundStacks(f: PvpFighter, round: number): PvpFighter {
    const statuses = capDeferredCombatStatusStacks(
        f.statuses,
        'Wound',
        MAX_WOUND_STACKS,
        round,
        round + 1,
        nameMatches,
    );
    return { ...f, statuses };
}
// Exported for the ground-effect timing test (_combat-tags.test.ts), which pins
// "a zone applies its tags exactly once per pass and Debuff Prevent blocks it".
function addGroundStatus(fighter: PvpFighter, status: PvpStatus, effectId: string): PvpFighter {
    // A recurring zone refreshes its own pulse instead of adding a fresh stack
    // every round. Keep direct casts and other zones as independent statuses.
    const sourced = { ...status, source: `ground:${effectId}` };
    return {
        ...fighter,
        statuses: [
            ...fighter.statuses.filter((existing) => !(
                nameMatches(existing.name, status.name) && existing.source === sourced.source
            )),
            sourced,
        ],
    };
}
// Buff-tile pulse wording, one per SELF_GROUND_EFFECT_TAGS entry. Each line
// states the jutsu's percent and nothing else.
const OCCUPANT_TILE_LINES: Readonly<Record<string, (name: string, pct: number) => string>> = {
    'Absorb': (name, pct) => `${name} restores HP from ${pct}% of damage received after shields while standing on this tile.`,
    'Lifesteal': (name, pct) => `${name} restores HP equal to ${pct}% of damage dealt while standing on this tile.`,
    'Reflect': (name, pct) => `${name} returns ${pct}% of damage received after shields to the attacker while standing on this tile.`,
    'Decrease Damage Taken': (name, pct) => `${name} takes ${pct}% less damage while standing on this tile.`,
    'Increase Heal': (name, pct) => `${name}'s jutsu healing increases by ${pct}% while standing on this tile.`,
};
/**
 * A buff tile grants its statuses to whoever stands on it, at once and for as
 * long as they stay. Statuses are sourced to the tile, so a refresh never
 * stacks and reconcileGroundStatuses removes them the moment the fighter
 * leaves. Only a newly granted status writes a log line.
 */
export function applyOccupantGroundEffect(fighter: PvpFighter, effect: PvpGroundEffect, round: number): { fighter: PvpFighter; lines: string[] } {
    let next = fighter;
    const lines: string[] = [];
    if (effect.rounds <= 0 || !effect.tiles.includes(fighter.pos)) return { fighter: next, lines };
    const source = `ground:${effect.id}`;
    // Settles run on every action, so a blocked fighter is not logged here
    // (it would repeat each time); the cast logs it once (buffTileBlockedLines).
    if (hasStatus(next, 'Buff Prevent', round)) return { fighter: next, lines };
    for (const tag of effect.tags) {
        const tagName = normalizeTagName(tag.name);
        const line = OCCUPANT_TILE_LINES[tagName];
        if (!line) continue;
        // The tile applies its authored value at full strength, still held to
        // the caster's rank ceiling like every other amp tag.
        const pct = Math.max(1, Math.floor(scaleCombatTagPercent(
            Number(tag.percent ?? 0), JUTSU_MAX_LEVEL, tagName, effect.bloodlineRank, CAPPED_AMP_TAGS,
        )));
        const held = next.statuses.some((status) => status.source === source && nameMatches(status.name, tagName));
        // Two rounds so a round-end status tick never drops it between settles;
        // every settle resets it, and reconcileGroundStatuses removes it the
        // moment the fighter leaves the tile or the tile expires.
        next = addGroundStatus(next, {
            name: tagName, rounds: 2, percent: pct, kind: 'positive',
            // Copy sealed raid ownership from the field that actually creates this
            // status. Same-round recasts can share an ID on different tiles.
            ...(Object.hasOwn(effect, 'worldBossOwnerSlug') ? {
                worldBossOwnerSlug: (effect as PvpGroundEffect & { worldBossOwnerSlug?: string | null }).worldBossOwnerSlug ?? null,
            } : {}),
        }, effect.id);
        if (!held) lines.push(`${effect.name}: ${line(next.name, pct)}`);
    }
    return { fighter: next, lines };
}
/** The one-time cast line for each fighter on a new buff tile whose Buff Prevent blocks it. */
export function buffTileBlockedLines(fighters: readonly PvpFighter[], effect: PvpGroundEffect, round: number): string[] {
    return fighters
        .filter((fighter) => fighter.hp > 0 && effect.tiles.includes(fighter.pos) && hasStatus(fighter, 'Buff Prevent', round))
        .map((fighter) => `${fighter.name}'s Buff Prevent blocks ${effect.name}.`);
}
/** Grant every buff tile under this fighter. Removal is reconcileGroundStatuses' job. */
export function settleOccupantGroundStatuses(fighter: PvpFighter, effects: PvpGroundEffect[] | undefined, round: number): { fighter: PvpFighter; lines: string[] } {
    let next = fighter;
    const lines: string[] = [];
    for (const effect of effects ?? []) {
        if (effect.kind !== 'occupant') continue;
        const applied = applyOccupantGroundEffect(next, effect, round);
        next = applied.fighter;
        lines.push(...applied.lines);
    }
    return { fighter: next, lines };
}
/** Drop statuses from zones a fighter left, then grant the buff tiles they stand on. */
function settleGroundStatusesForSession(session: PvpSession, round: number): { session: PvpSession; lines: string[] } {
    const p1 = settleOccupantGroundStatuses(reconcileGroundStatuses(session.p1, session.groundEffects, 'p1'), session.groundEffects, round);
    const p2 = settleOccupantGroundStatuses(reconcileGroundStatuses(session.p2, session.groundEffects, 'p2'), session.groundEffects, round);
    return { session: { ...session, p1: p1.fighter, p2: p2.fighter }, lines: [...p1.lines, ...p2.lines] };
}
export function applyGroundEffectToFighter(fighter: PvpFighter, effect: PvpGroundEffect, round: number, includePending = false): { fighter: PvpFighter; lines: string[] } {
    if (effect.kind === 'occupant') return applyOccupantGroundEffect(fighter, effect, round);
    let next = { ...fighter };
    const lines: string[] = [];
    const activeRound = effect.activeRound;
    if (!includePending && activeRound !== undefined && activeRound > round) return { fighter: next, lines };
    if (!effect.tiles.includes(fighter.pos)) return { fighter: next, lines };
    // Round-aware: a Debuff Prevent the target cast THIS turn (deferred) must not
    // block the ground effect a round early. (hasStatus defaults to +Infinity,
    // which would treat a not-yet-active Prevent as live — pass the real round.)
    if (hasStatus(next, 'Debuff Prevent', round)) {
        lines.push(`${next.name}'s Debuff Prevent blocks ${effect.name}.`);
        return { fighter: next, lines };
    }
    for (const tag of effect.tags) {
        const tagName = normalizeTagName(tag.name);
        const pct = Math.max(1, Math.floor(tag.percent ?? 30));
        // One-turn pulses are refreshed while a fighter occupies the field.
        // Movement and expiration also remove zone-sourced statuses immediately.
        if (tagName === 'Decrease Damage Given') {
            next = addGroundStatus(next, { name: 'Decrease Damage Given', rounds: 1, percent: pct, kind: 'negative' }, effect.id);
            lines.push(`${effect.name}: ${next.name} deals ${pct}% less damage while in this field.`);
        } else if (tagName === 'Recoil') {
            next = addGroundStatus(next, { name: 'Recoil', rounds: 1, percent: pct, kind: 'negative' }, effect.id);
            lines.push(`${effect.name}: ${next.name} loses HP equal to ${pct}% of damage dealt by their attacks while in this field.`);
        } else if (tagName === 'Poison') {
            // Zones apply the authored value at full strength (no mastery ramp, like
            // DDG/Recoil above), but Poison still answers to the caster's rank
            // ceiling. A zone with no stamped rank (NPC, or laid before the stamp
            // existed) takes the basic ceiling.
            const poisonPct = poisonPercentForTag(tag.percent, JUTSU_MAX_LEVEL, effect);
            // Zone poison is active only while the fighter occupies this field.
            next = addGroundStatus(next, { name: 'Poison', rounds: 1, percent: poisonPct, kind: 'negative' }, effect.id);
            if (COMBAT_RESOURCES_V2) {
                lines.push(`${effect.name}: ${next.name} is poisoned while in this field. Spending chakra or stamina on jutsu also costs HP.`);
            } else {
                const dmg = Math.floor(next.maxChakra * (poisonPct / 100));
                lines.push(`${effect.name}: ${next.name} takes up to ${dmg} Poison damage at turn end while in this field.`);
            }
        }
    }
    return { fighter: next, lines };
}
/** Remove only zone-authored statuses whose field no longer covers this fighter. */
export function reconcileGroundStatuses(fighter: PvpFighter, effects: PvpGroundEffect[] | undefined, owner?: PvpRole): PvpFighter {
    const statuses = fighter.statuses.filter((status) => {
        if (!status.source?.startsWith('ground:')) return true;
        const id = status.source.slice('ground:'.length);
        // A hostile zone never affects its owner; a buff tile affects anyone on it.
        return (effects ?? []).some((effect) => effect.id === id
            && (owner === undefined || effect.kind === 'occupant' || effect.owner !== owner)
            && effect.tiles.includes(fighter.pos));
    });
    return statuses.length === fighter.statuses.length ? fighter : { ...fighter, statuses };
}
function applyGroundEffects(session: PvpSession, round: number, targetOnly?: PvpRole): { session: PvpSession; lines: string[] } {
    let p1 = session.p1;
    let p2 = session.p2;
    const lines: string[] = [];
    for (const effect of session.groundEffects ?? []) {
        // Buff tiles are settled by occupancy, not by a turn-start pulse.
        if (effect.kind === 'occupant') continue;
        const targetRole = effect.owner === 'p1' ? 'p2' : 'p1';
        if (targetOnly !== undefined && targetRole !== targetOnly) continue;
        if (targetRole === 'p1') {
            const applied = applyGroundEffectToFighter(p1, effect, round);
            p1 = applied.fighter;
            lines.push(...applied.lines);
        } else {
            const applied = applyGroundEffectToFighter(p2, effect, round);
            p2 = applied.fighter;
            lines.push(...applied.lines);
        }
    }
    return { session: { ...session, p1, p2 }, lines };
}
// Exported for the ground-effect timing test (_combat-tags.test.ts).
export function tickGroundEffects(effects: PvpGroundEffect[] | undefined, completedRound = Number.POSITIVE_INFINITY): PvpGroundEffect[] {
    return (effects ?? [])
        .map(effect => {
            const activeRound = effect.activeRound;
            // Only an opener cast whose target was actually inside the zone
            // consumes duration here. An off-target opener zone and every closer
            // zone remain fresh for their first future recurrence. The explicit
            // stamp avoids inferring a hit from seat/phase alone.
            const openerCastConsumedThisRound = effect.castPulseConsumed === true
                && activeRound === completedRound + 1;
            return activeRound !== undefined && activeRound > completedRound && !openerCastConsumedThisRound
                ? effect
                : { ...effect, rounds: effect.rounds - 1 };
        })
        .filter(effect => effect.rounds > 0);
}
// Exported so other server-authoritative combat modes (Battle Towers' N-actor engine)
// can expire statuses with the IDENTICAL active-round / decrement semantics. Pure
// function; exporting it changes zero PvP behaviour.
export function tickStatuses(f: PvpFighter, round: number): PvpFighter {
    return { ...f, statuses: tickCombatStatuses(f.statuses, round) };
}
function tickCooldowns(cds: Record<string, number>): Record<string, number> {
    return tickCombatCooldowns(cds);
}
// Raw DR contribution from defensive status effects.
// v4.3: DDT/DDG are stackable; each instance contributes its percent to the DR pool.
// Soft-capped via K_DR so stacking always helps but with diminishing returns.
function drContributionFor(attacker: PvpFighter, defender: PvpFighter, round: number): number {
    return drContributionFromStatuses(
        activeStatuses(attacker, round).filter(status => status.source !== 'item-smoke-bomb'),
        activeStatuses(defender, round).filter(status => status.source !== 'item-defense-pill'),
    );
}
// Amplifiers (offensive / vulnerability buffs). All amp tags feed a single
// diminishing-returns pool, mirroring K_DR for defensive stacks:
//     rawAmp     = Σ(IDG attacker) + Σ(IDT defender) + Σ(Ignition defender)
//     effective  = rawAmp / (rawAmp + K_AMP)        ← always < 1, soft-caps
//     multiplier = 1 + effective
// Stack 1 of 35% gives ~1.41×; stack 4 of 35% gives ~1.74× (was ~3.32×).
// Also stops the IDG-+-Ignition combo from compounding past the soft cap.
function ampMultiplierFor(attacker: PvpFighter, defender: PvpFighter, round: number): number {
    return ampMultiplierFromStatuses(
        activeStatuses(attacker, round).filter(status => status.source !== 'item-attack-pill'),
        activeStatuses(defender, round),
        nameMatches,
    );
}

// Amp/DR tags whose percent is rank-capped (CAPPED_AMP_TAGS from ./_tags —
// mirrors the client's `cappedDamageTags`). Wound is NOT in that set (it has its
// own rank cap via woundCapForJutsu).
// Rank → max amp-tag percent. Mirrors client tagCapForRank (S 40 / A·B 35 / else 30).
// Scale a tag percent by mastery level — mirrors the client's effectiveTagPercent logic:
//   level 50 = full stored value, each level below 50 subtracts 0.2 from the raw percent.
// For amp/DR tags, then clamp to the bloodline rank cap (parity with PvE, which
// caps these via effectiveTagPercent — previously PvP applied no cap).
// `capOverride` lets a WEAPON swing answer to weaponAmpTagCap (WEAPON_AMP_TAG_CAP,
// or a named blade's own top roll) instead of the bloodline table — a weapon has
// no rank, so it would otherwise take the 30 floor.
function scaledTagPercent(rawPct: number, masteryLevel: number, tagName?: string, bloodlineRank?: string | null, capOverride?: number): number {
    return scaleCombatTagPercent(rawPct, masteryLevel, tagName, bloodlineRank, CAPPED_AMP_TAGS, capOverride);
}

function isWeaponSwing(jutsu: Pick<Jutsu, 'weaponSwing'>): boolean {
    return jutsu.weaponSwing === true;
}

// A built-in weapon's authored flat Heal/Shield. It lives beside the server's
// weapon tag text (./_weapon-tags.ts) so that text reads the same numbers.
export { catalogWeaponFlatTags };

// A weapon has no mastery row to train, so its swing used to resolve its EP at
// mastery 0: 30% of the hit a jutsu of the same EP lands once maxed. Owner ruling
// 2026-09-25: EP means the same thing on a weapon and a jutsu. A swing's EP (and
// its Pierce) now resolves at the highest mastery the wielder's rank allows,
// which is where a fully trained jutsu sits. Its tag percents already resolve at
// JUTSU_MAX_LEVEL; its Heal/Shield magnitude keeps the real mastery (0).
function damageMasteryFor(self: PvpFighter, jutsu: Jutsu, masteryLevel: number): number {
    return isWeaponSwing(jutsu) ? jutsuLevelCapForLevel(rankedCombatLevel(self.character)) : masteryLevel;
}

// ─── Jutsu application — resolved in explicit, fixed-order phases ─────────────
// applyJutsu is the heart of PvP resolution. The resolution ORDER is load-bearing
// (a reflect that ran before the shield block, or an amp that read a buff this
// same cast applied, would change outcomes), so the engine runs as a sequence of
// named phases — each one a self-contained step that hands its result to the next:
//
//   1. resolveBaseDamage  — EP scaling, statFactor, base damage, defensive DR pool
//   2. resolveTagStatuses — apply/prevent statuses + INSTANT movement (Push/Pull),
//                           and surface the Heal/Shield/Barrier/Pierce outcomes
//   3. resolveDamageNumber— final damage = pierce true-damage OR base×(1−DR)×amp
//   4. resolvePostDamage  — shield → absorb → item absorb → reflect → item reflect
//                           → item lifesteal → wound/siphon (authored tag order)
//                           → recoil → lifesteal          (order is load-bearing)
//   5. applyJutsu (below) — applies the pending self heal/shield, returns the result
//
// The order is written down as data in api/combat-core/resolution-order.ts and
// pinned to this file by resolution-order.test.ts.
//
// Phases 1 & 3 read the ORIGINAL fighters on purpose, so amp/DR can't read a buff
// THIS cast just applied. Phases 2 & 4 thread the mutated copies. DoT/tick effects
// (Wound/Poison/Drain ticks) are NOT here — they resolve at the end of the
// victim's turn in applyDoTs (endTurn). Action validation lives in the move handler.

type JutsuDamageSetup = { baseDmg: number; effectiveDR: number; offStats: Record<string, number> };

// Steep mastery→magnitude ramp, shared by EP damage and the flat Heal/Shield tags:
// an untrained jutsu is MASTERY_MIN_DAMAGE_FRAC of its fully-mastered value, ramping
// to 100% at JUTSU_MAX_LEVEL. Applied to Heal/Shield (hard-capped at the FLAT ceiling)
// it leaves maxed play byte-identical while damping low-mastery heal/shield spam.
// Mirrors client combat-math.ts masteryDamageFrac — KEEP IN SYNC (parity test).
// characterOwnsElement lives in the leaf module ./_elements.js so the weapon
// attunement endpoint can reuse it without importing the combat engine. Imported
// for internal use (the weapon synth's bloodline gate) and re-exported so existing
// importers (api/towers/_engine.ts, the tests) keep resolving it from './move.js'.
import { characterOwnsElement } from './_elements.js';
export { characterOwnsElement };

// Phase 1 — EP scaling → base damage, plus the defender's diminishing-returns DR pool.
function resolveBaseDamage(self: PvpFighter, opponent: PvpFighter, jutsu: Jutsu, wMult: number, biome: string, round: number, masteryLevel: number): JutsuDamageSetup {
    const offStats = (self.character.stats as Record<string, number>) ?? {};
    const defStats = (opponent.character.stats as Record<string, number>) ?? {};
    return directDamageBaseFormula({
        jutsu,
        attackerStats: offStats,
        defenderStats: defStats,
        attackerCharacter: self.character as Record<string, unknown>,
        defenderCharacter: opponent.character as Record<string, unknown>,
        masteryLevel: damageMasteryFor(self, jutsu, masteryLevel),
        wMult,
        biome,
        rawStatusDR: drContributionFor(self, opponent, round),
        // A weapon swing that doesn't match an awakened element carries
        // suppressBloodline → treat it like a Bloodline Seal for THIS hit so the
        // bloodline damage multiplier collapses to 1.0 (weapon-only; jutsu unset).
        hasBloodlineSeal: hasStatus(self, 'Bloodline Seal', round) || jutsu.suppressBloodline === true,
    });
}

// Heal-amplification multiplier from the caster's ACTIVE Increase Heal statuses.
// (An Increase Heal applied THIS cast is deferred to next round, so it doesn't
// boost the same-turn Heal/Siphon — matching the old in-line computation.)
function increaseHealMult(fighter: PvpFighter, round: number): number {
    return healMultiplierFromStatuses(activeStatuses(fighter, round));
}

type StatusPhaseResult = { s: PvpFighter; o: PvpFighter; lines: string[]; damage: number; healing: number; shieldGain: number; pierce: boolean };

// Phase 2 — walk the jutsu's tags: apply/prevent statuses, resolve INSTANT
// movement (Push/Pull), and surface the zero-damage outcomes (Heal/Shield/Barrier)
// and the Pierce flag. Returns mutated copies; never touches the originals.
function resolveTagStatuses(self: PvpFighter, opponent: PvpFighter, jutsu: Jutsu, round: number, masteryLevel: number, baseDmg: number, healBoost: number): StatusPhaseResult {
    const tags = jutsu.tags ?? [];
    const tagTotals = new Map<string, number>();
    const tagOccurrences = new Map<string, number>();
    for (const tag of tags) {
        const canonicalName = normalizeTagName(tag.name);
        tagTotals.set(canonicalName, (tagTotals.get(canonicalName) ?? 0) + 1);
    }
    const lines: string[] = [];
    let s = { ...self };
    let o = { ...opponent };
    let damage = baseDmg;
    let healing = 0;
    let shieldGain = 0;
    let pierce = false;
    // Prevention must be observable. The status checks used to silently skip
    // their payloads, leaving players unable to distinguish a blocked effect
    // from a resolver failure or an expired status.
    const blocksDebuff = (target: PvpFighter, effect: string): boolean => {
        if (!hasStatus(target, 'Debuff Prevent', round)) return false;
        lines.push(`Debuff Prevent: ${target.name} blocks ${effect}.`);
        return true;
    };
    const blocksBuff = (target: PvpFighter, effect: string): boolean => {
        if (!hasStatus(target, 'Buff Prevent', round)) return false;
        lines.push(`Buff Prevent: ${target.name} blocks ${effect}.`);
        return true;
    };
    // Flat Heal/Shield ramp by the same mastery fraction as damage, hard-capped at
    // the FLAT ceiling — maxed casts stay exactly HEAL_FLAT/SHIELD_FLAT, low-mastery
    // ones heal/shield proportionally less (curbs early heal-spam). See masteryDamageFrac.

    // A WEAPON SWING is not a jutsu. Every server weapon synth (PvP move.ts,
    // solo-PvE _engine.ts, towers _engine.ts) stamps `weaponSwing: true` in
    // addition to `isUtility: false`. The latter only opts out of the legacy
    // 40-AP zero-damage rule; it is also valid on an authored damage jutsu and
    // therefore must not grant weapon-only scaling. Two jutsu conventions are
    // wrong for a stamped swing:
    //
    //  1. Heal/Shield no longer zero the direct damage at all. A cast that deals
    //     damage KEEPS it, and the heal/shield rides on top (owner ruling
    //     2026-08-16). This does not open the 40-AP utility door: a utility cast
    //     already has scaledEp 0 via isZeroDamageFortyApJutsu
    //     (combat-core/formulas.ts), so its damage is 0 before this loop runs. What
    //     it fixes is the 60-AP DAMAGE jutsu and the weapon swing, both of which
    //     were silently zeroed by their own support tag — the named weapons that
    //     rolled Heal/Shield (2 of the 12 tags in craft/_named.ts WEAPON_TAGS) and
    //     the built-in Frostfang Oathblade / Glacier King Cleaver swung for ZERO.
    //     Barrier is deliberately excluded: it is pure board control, not a payload,
    //     so it still zeroes the cast.
    //  2. Tag percents ramp with JUTSU MASTERY, and a weapon has none — it is always
    //     mastery 0, a flat −10 points. That silently made every 10%-effect weapon
    //     (the whole common tier) completely inert and halved the rest, while the
    //     item tooltip and the client's own weapon path both promised the authored
    //     value. Percents resolve at max mastery so the number on the item is the
    //     number you get, under the weapon's own amp ceiling (weaponAmpTagCap:
    //     35 for built-ins — mythic weapons are authored at 35 by design, and a
    //     weapon has no bloodline rank so ampTagCapForRank would wrongly floor it
    //     at 30 — and a named blade's own top roll, so its tags apply as rolled).
    //
    // The flat Heal/Shield MAGNITUDE deliberately keeps the real mastery — a swing
    // heals its ~30% share, not a full jutsu's 750 — EXCEPT on a forged Named
    // Weapon (owner ruling 2026-10-06), which follows its tag count instead: 450
    // when Heal/Shield is the blade's only tag, 225 beside another. Built-in
    // weapons are tuned on their own rarity/level ladder and stay on the mastery
    // amount. Combat items are isUtility and never qualify. See
    // weaponFlatTagAmount and _weapon-damage.test.ts.
    // (A swing's EP and Pierce are a separate carve-out: they resolve at the rank's
    // mastery cap, in damageMasteryFor above.)
    // A built-in weapon instead uses its authored amount (catalogWeaponFlatTags).
    const weaponSwing = isWeaponSwing(jutsu);
    const bladeSwing = weaponSwing && jutsu.isUtility !== true;
    const namedBladeSwing = bladeSwing && jutsu.namedWeaponSwing === true;
    const catalogFlat = bladeSwing && !namedBladeSwing ? jutsu.catalogWeaponFlat : undefined;
    const tagPercentMastery = weaponSwing ? JUTSU_MAX_LEVEL : masteryLevel;
    const effectWindow = jutsuStatusesResolveNextRound(jutsu)
        ? 'for 2 rounds, starting next round'
        : 'for 2 rounds';
    for (const tag of tags) {
        // Branch on the CANONICAL name only — sessions are sealed canonical, and
        // normalizeTagName re-canonicalizes here so direct (un-sanitized) callers
        // (engine tests, NPC payloads) resolve aliases the same way.
        const tagName = normalizeTagName(tag.name);
        const tagOccurrence = (tagOccurrences.get(tagName) ?? 0) + 1;
        tagOccurrences.set(tagName, tagOccurrence);
        const tagTotal = tagTotals.get(tagName) ?? 1;
        const stackLabel = tagTotal > 1 ? ` (stack ${tagOccurrence}/${tagTotal})` : '';
        const pct = Math.floor(scaledTagPercent(tag.percent ?? 0, tagPercentMastery, tagName, jutsu.bloodlineRank, weaponAmpTagCap(jutsu)));
        if (tagName === 'Heal') { const healAmt = namedBladeSwing ? weaponHealAmount(tagTotals.size, healBoost) : catalogFlat?.Heal ? Math.floor(catalogFlat.Heal * Math.max(1, Number(healBoost) || 1)) : healAmountForMastery(masteryLevel, healBoost); const applied = Math.min(healAmt, Math.max(0, s.maxHp - s.hp - healing)); healing += healAmt; lines.push(`Heal: ${s.name} restores ${applied} HP.`); continue; }
        if (tagName === 'Shield') {
            const requested = namedBladeSwing ? weaponFlatTagAmount(tagTotals.size) : catalogFlat?.Shield ?? shieldAmountForMastery(masteryLevel);
            const available = Math.max(0, pvpLiveShieldCap(s) - boundedShield(s) - shieldGain);
            const granted = Math.min(requested, available);
            shieldGain += granted;
            lines.push(granted > 0
                ? `Shield: ${s.name} gains ${granted} shield.`
                : `Shield: ${s.name}'s shield is already at its cap.`);
            continue;
        }
        // Barrier stays a JUTSU-only tag: it drops a wall tile on the board, which
        // is a cast-time control mechanic, not something a blade does. Owner ruling
        // 2026-08-16 — no built-in weapon carries it and the forge cannot roll it, so
        // this exempts nothing today; it is the fail-safe if one ever reaches a swing.
        // sanitizePvpItems strips it from weapon tags at the seal (the real gate).
        if (tagName === 'Barrier') { const tile = nextStepToward(s.pos, o.pos); if (tile !== s.pos && tile !== o.pos) { s = addJutsuStatus(s, jutsu, { name: 'Barrier', rounds: 2, amount: tile, kind: 'positive' }, round); lines.push(`Barrier: ${s.name} blocks tile ${tile} ${effectWindow}.`); } else lines.push(`Barrier: no room to place a wall.`); damage = 0; continue; }
        if (tagName === 'Pierce') { pierce = true; lines.push(`Pierce: this hit bypasses damage modifiers and shields.`); continue; }
        if (tagName === 'Stun') {
            if (blocksDebuff(o, 'Stun')) continue;
            if (hasStatus(o, 'Stun Prevent', round)) { lines.push(`Stun Prevent: ${o.name} blocks Stun.`); continue; }
            o = addJutsuStatus(o, jutsu, { name: 'Stun', rounds: 1, kind: 'negative' }, round);
            // Next ROUND, not next turn: when the round's opener casts it, the target's
            // turn later this same round is not stunned.
            lines.push(`Stun: ${o.name} loses ${STUN_AP_PENALTY} AP on their turn next round.`);
            continue;
        }
        // Poison skips the generic `pct`: its percent is not on the amp scale, so it
        // takes its own rank ceiling (weapons answer to the A/B one) and ramp.
        if (tagName === 'Poison') { if (!blocksDebuff(o, 'Poison')) { const poisonPct = poisonPercentForTag(tag.percent, tagPercentMastery, jutsu, weaponSwing ? WEAPON_POISON_TAG_CAP : undefined); o = addJutsuStatus(o, jutsu, { name: 'Poison', rounds: 2, percent: poisonPct, kind: 'negative' }, round); if (COMBAT_RESOURCES_V2) { lines.push(`Poison: ${o.name} is poisoned ${effectWindow}. Spending chakra or stamina on jutsu also costs HP.`); } else { const dmg = Math.floor(o.maxChakra * (poisonPct / 100)); lines.push(`Poison: ${o.name} takes up to ${dmg} Poison damage at turn end ${effectWindow}.`); } } continue; }
        if (tagName === 'Drain') {
            // v4.3: Drain is single-stack (addStatus replaces on re-apply) and scales with attacker mastery.
            // Tick = clamp(50 + masteryLevel × 5, 50, 300). At mastery 50: 300/tick.
            if (!blocksDebuff(o, 'Drain')) {
                // A forged Named Weapon drains by its tag count (150 alone, 75 beside another).
                const drainTickAmount = namedBladeSwing ? weaponDrainTick(tagTotals.size) : drainTick(masteryLevel);
                o = addJutsuStatus(o, jutsu, { name: 'Drain', rounds: 2, amount: drainTickAmount, kind: 'negative' }, round);
                lines.push(`Drain: ${o.name} loses ${drainTickAmount} HP and up to ${drainTickAmount} chakra at turn end ${effectWindow}.`);
            }
            continue;
        }
        if (tagName === 'Absorb') { if (!blocksBuff(s, 'Absorb')) { s = addJutsuStatus(s, jutsu, { name: 'Absorb', rounds: 2, percent: pct, kind: 'positive' }, round); lines.push(`Absorb: ${s.name} restores HP from ${pct}% of damage received after shields ${effectWindow}.`); } continue; }
        if (tagName === 'Reflect') { if (!blocksBuff(s, 'Reflect')) { s = addJutsuStatus(s, jutsu, { name: 'Reflect', rounds: 2, percent: pct, kind: 'positive' }, round); lines.push(`Reflect: ${s.name} returns ${pct}% of damage received after shields to the attacker ${effectWindow}.`); } continue; }
        if (tagName === 'Lifesteal') { if (!blocksBuff(s, 'Lifesteal')) { s = addJutsuStatus(s, jutsu, { name: 'Lifesteal', rounds: 2, percent: pct, kind: 'positive' }, round); lines.push(`Lifesteal: ${s.name} restores HP equal to ${pct}% of damage dealt ${effectWindow}.`); } continue; }
        if (tagName === 'Increase Damage Given') { if (!blocksBuff(s, 'Increase Damage Given')) { s = addJutsuStatus(s, jutsu, { name: 'Increase Damage Given', rounds: 2, percent: pct, kind: 'positive' }, round); lines.push(`Increase Damage Given${stackLabel}: ${s.name} deals ${pct}% more damage ${effectWindow}.`); } continue; }
        if (tagName === 'Decrease Damage Given') { if (!blocksDebuff(o, 'Decrease Damage Given')) { o = addJutsuStatus(o, jutsu, { name: 'Decrease Damage Given', rounds: 2, percent: pct, kind: 'negative' }, round); lines.push(`Decrease Damage Given: ${o.name} deals ${pct}% less damage ${effectWindow}.`); } continue; }
        if (tagName === 'Increase Damage Taken') { if (!blocksDebuff(o, 'Increase Damage Taken')) { o = addJutsuStatus(o, jutsu, { name: 'Increase Damage Taken', rounds: 2, percent: pct, kind: 'negative' }, round); lines.push(`Increase Damage Taken: ${o.name} takes ${pct}% more damage ${effectWindow}.`); } continue; }
        if (tagName === 'Decrease Damage Taken') { if (!blocksBuff(s, 'Decrease Damage Taken')) { s = addJutsuStatus(s, jutsu, { name: 'Decrease Damage Taken', rounds: 2, percent: pct, kind: 'positive' }, round); lines.push(`Decrease Damage Taken: ${s.name} takes ${pct}% less damage ${effectWindow}.`); } continue; }
        if (tagName === 'Ignition') { if (!blocksDebuff(o, 'Ignition')) { o = addJutsuStatus(o, jutsu, { name: 'Ignition', rounds: 2, percent: pct, kind: 'negative' }, round); lines.push(`Ignition: ${o.name} takes ${pct}% more damage ${effectWindow}.`); } continue; }
        if (tagName === 'Debuff Prevent') { s = addJutsuStatus(s, jutsu, { name: 'Debuff Prevent', rounds: 2, kind: 'positive' }, round); lines.push(`Debuff Prevent: ${s.name} blocks new negative status effects ${effectWindow}.`); continue; }
        if (tagName === 'Buff Prevent') { if (!blocksDebuff(o, 'Buff Prevent')) { o = addJutsuStatus(o, jutsu, { name: 'Buff Prevent', rounds: 2, kind: 'negative' }, round); lines.push(`Buff Prevent: ${o.name} cannot gain new buffs ${effectWindow}.`); } continue; }
        if (tagName === 'Cleanse Prevent') { if (!blocksDebuff(o, 'Cleanse Prevent')) { o = addJutsuStatus(o, jutsu, { name: 'Cleanse Prevent', rounds: 2, kind: 'negative' }, round); lines.push(`Cleanse Prevent: ${o.name} cannot remove negative effects with Cleanse ${effectWindow}.`); } continue; }
        if (tagName === 'Clear Prevent') { if (!blocksBuff(s, 'Clear Prevent')) { s = addJutsuStatus(s, jutsu, { name: 'Clear Prevent', rounds: 2, kind: 'positive' }, round); lines.push(`Clear Prevent: ${s.name}'s buffs cannot be removed by Clear ${effectWindow}.`); } continue; }
        if (tagName === 'Stun Prevent') { s = addJutsuStatus(s, jutsu, { name: 'Stun Prevent', rounds: 2, kind: 'positive' }, round); lines.push(`Stun Prevent: ${s.name} blocks new Stun effects ${effectWindow}.`); continue; }
        if (tagName === 'Copy') {
            if (!hasStatus(s, 'Buff Prevent', round)) {
                // A buff tile's status belongs to the hex, not the fighter on it.
                const copied = activeStatuses(o, round).filter(st => (
                    st.kind === 'positive'
                    && !COPY_EXCLUDED_BUFFS.has(normalizeTagName(st.name))
                    && !st.source?.startsWith('ground:')
                ));
                copied.forEach(st => {
                    s = addJutsuStatus(s, jutsu, { ...st, rounds: 2 }, round);
                });
                lines.push(`Copy: ${s.name} copied ${copied.length ? copied.map(st => st.name).join(', ') : 'nothing'} from ${o.name}; copied effects apply ${effectWindow}.`);
            } else {
                lines.push(`Copy: ${s.name}'s Buff Prevent blocks the copied buffs.`);
            }
            continue;
        }
        if (tagName === 'Mirror') {
            // Copy every currently-active caster debuff for a fresh two-round
            // window. Originals stay on the caster; pending effects are omitted
            // by activeStatuses. Debuff Prevent blocks the whole Mirror cast.
            // A field's debuff belongs to the hex, not the fighter in it, so it
            // is skipped exactly as Copy skips a buff tile's buff: a copy kept
            // the field as its source, then vanished at the next settle (or,
            // where no owner settles it, stuck past Cleanse).
            // Smoke Bomb's half on the thrower is skipped too. It is the price
            // of a shared blackout, not a debuff to hand on: a copy carried its
            // zero-damage rule onto the foe for two fresh rounds after the
            // thrower's own half had lapsed, a one-sided immunity.
            const mirrored = activeStatuses(s, round).filter(st => st.kind === 'negative'
                && !st.source?.startsWith('ground:') && st.source !== 'item-smoke-bomb');
            if (!hasStatus(o, 'Debuff Prevent', round)) {
                mirrored.forEach(st => {
                    o = addJutsuStatus(o, jutsu, { ...st, rounds: 2 }, round);
                    if (nameMatches(st.name, 'Wound')) o = capWoundStacks(o, round);
                });
                lines.push(`Mirror: ${s.name} copies ${mirrored.length ? mirrored.map(st => st.name).join(', ') : 'no debuffs'} onto ${o.name}; copied effects apply ${effectWindow}.`);
            } else {
                lines.push(`Mirror: ${o.name}'s Debuff Prevent blocks the mirrored debuffs.`);
            }
            continue;
        }
        // Lag / Overclock: a FLAT ±TEMPO_AP_SWING on every action the affected
        // fighter takes next round (see combat-core/resources.ts). The percent is
        // still stored so the status shape stays uniform, but nothing reads it.
        if (tagName === 'Lag') { if (!blocksDebuff(o, 'Lag')) { o = addJutsuStatus(o, jutsu, { name: 'Lag', rounds: 1, percent: pct || 20, kind: 'negative' }, round); lines.push(`Lag: each of ${o.name}'s actions costs ${TEMPO_AP_SWING} more AP next round.`); } continue; }
        if (tagName === 'Overclock') { if (!blocksBuff(s, 'Overclock')) { s = addJutsuStatus(s, jutsu, { name: 'Overclock', rounds: 1, percent: pct || 20, kind: 'positive' }, round); lines.push(`Overclock: each of ${s.name}'s actions costs ${TEMPO_AP_SWING} less AP next round.`); } continue; }
        if (tagName === 'Increase Heal') { if (!blocksBuff(s, 'Increase Heal')) { s = addJutsuStatus(s, jutsu, { name: 'Increase Heal', rounds: 2, percent: pct, kind: 'positive' }, round); lines.push(`Increase Heal: ${s.name}'s jutsu healing increases by ${pct}% ${effectWindow}.`); } continue; }
        // Increase Generals: self-buff to str/spd/int/wil for 2 turns. The stat lift is
        // read from active stacks in generalsBonus (pooled + Seal-gated) when the capped
        // fighters are built, so it raises this fighter's offense AND defense. Stores the
        // scaled + rank-capped pct like the amp tags; stacks (STACKABLE_STATUS) but the
        // summed effect is soft-capped by K_GENERALS.
        if (tagName === 'Increase Generals') { if (!blocksBuff(s, 'Increase Generals')) { s = addJutsuStatus(s, jutsu, { name: 'Increase Generals', rounds: 2, percent: pct, kind: 'positive' }, round); lines.push(`Increase Generals: ${s.name} gains ${pct}% strength, speed, intelligence, and willpower ${effectWindow}.`); } continue; }
        // Increase Discipline (legacy signature jutsu): style-locked self-buff. Lifts
        // ONLY the offense composite of the cast jutsu's discipline — the discipline is
        // captured server-side from jutsu.type here (never client-supplied) and read
        // back by disciplineBonuses when the capped fighters are built. No-op on a
        // typeless/'Any' cast so it can't ride the 40-AP utility convention.
        if (tagName === 'Increase Discipline') {
            const disc = DISCIPLINE_OFFENSE_FIELD[String(jutsu.type ?? '')] ? (jutsu.type as PvpStatus['discipline']) : undefined;
            if (disc && !blocksBuff(s, 'Increase Discipline')) {
                s = addJutsuStatus(s, jutsu, { name: 'Increase Discipline', rounds: 2, percent: pct, kind: 'positive', discipline: disc }, round);
                lines.push(`Increase Discipline: ${s.name} gains ${pct}% ${disc} attack power ${effectWindow}.`);
            }
            continue;
        }
        // Push/Pull resolve INSTANTLY (matches PvE) — was deferred to next round
        // for non-ground jutsus. Displacement happens on cast, PUSH_PULL_TILES hexes
        // whatever the jutsu's range, stopping at the first hex it cannot enter.
        if (tagName === 'Push') { if (!blocksDebuff(o, 'Push')) { const dist = PUSH_PULL_TILES; let nextPos = o.pos; let movedTiles = 0; for (let step = 0; step < dist; step++) { const away = hexNeighbors(nextPos).filter(t => distance(t, s.pos) > distance(nextPos, s.pos) && t !== s.pos && !tileBlocked(t, round, s, o)); if (!away.length) break; nextPos = away[0]!; movedTiles += 1; } o = { ...o, pos: nextPos }; lines.push(`Push: ${o.name} is pushed ${movedTiles} tile(s).`); } continue; }
        if (tagName === 'Pull') { if (!blocksDebuff(o, 'Pull')) { const dist = PUSH_PULL_TILES; let nextPos = o.pos; let movedTiles = 0; for (let step = 0; step < dist; step++) { const toward = hexNeighbors(nextPos).filter(t => distance(t, s.pos) < distance(nextPos, s.pos) && t !== s.pos && !tileBlocked(t, round, s, o)); if (!toward.length) break; nextPos = toward[0]!; movedTiles += 1; } o = { ...o, pos: nextPos }; lines.push(`Pull: ${o.name} is pulled ${movedTiles} tile(s).`); } continue; }
        if (tagName === 'Bloodline Seal') { if (!blocksDebuff(o, 'Bloodline Seal')) { o = addJutsuStatus(o, jutsu, { name: 'Bloodline Seal', rounds: 2, kind: 'negative' }, round, true); lines.push(`Bloodline Seal: ${o.name}'s bloodline bonus and General/Discipline bonuses are suppressed for 2 rounds, starting now.`); } continue; }
        if (tagName === 'Elemental Seal') { if (!blocksDebuff(o, 'Elemental Seal')) { o = addJutsuStatus(o, jutsu, { name: 'Elemental Seal', rounds: 1, kind: 'negative' }, round); lines.push(`Elemental Seal: ${o.name} cannot use Fire, Water, Wind, Earth, or Lightning jutsu next round.`); } continue; }
        // Recoil applies regardless of THIS jutsu's damage — a zero-damage 40-AP
        // utility jutsu carrying Recoil still seeds it (matches the client/PvE).
        // The self-damage from HAVING Recoil resolves in the post-damage phase
        // (gated on finalDmg). Percent uses the scaled + rank-capped `pct` like
        // every other CAPPED_AMP_TAGS tag — and like the PvE engine's
        // effectiveTagPercent (Arena.tsx) — so the tooltip, PvE and PvP all agree.
        // (Was raw/un-scaled, which made PvP Recoil disagree with both.)
        if (tagName === 'Recoil') { if (!blocksDebuff(o, 'Recoil')) { o = addJutsuStatus(o, jutsu, { name: 'Recoil', rounds: 2, percent: pct, kind: 'negative' }, round); lines.push(`Recoil: ${o.name} loses HP when their attacks deal damage ${effectWindow} (${pct}% of damage dealt).`); } continue; }
    }

    return { s, o, lines, damage, healing, shieldGain, pierce };
}

// Phase 3 — collapse the running damage to a single final number. Pierce is true
// damage (offense-scaled, bypasses all damage increases and reductions). Otherwise the base is
// reduced by the DR pool and amplified by the IDG/IDT/Ignition amp pool. Amp/DR
// read the ORIGINAL fighters so a buff applied THIS cast can't feed back in.
function resolveDamageNumber(self: PvpFighter, opponent: PvpFighter, jutsu: Jutsu, round: number, masteryLevel: number, offStats: Record<string, number>, damageIn: number, pierce: boolean, effectiveDR: number): number {
    // Pierce uses the fighter's capped base offense. Temporary stat buffs must
    // not change it, just as damage buffs, reduction, smoke, and armor do not.
    const offenseStats = pierce
        ? perRankStatCap((self.character.stats as Record<string, number>) ?? {}, rankedCombatLevel(self.character))
        : offStats;
    const damage = directDamageNumberFormula({
        damageIn,
        pierce,
        offenseComposite: getOffense(offenseStats, jutsu.type),
        jutsuAp: jutsu.ap ?? 40,
        masteryLevel: damageMasteryFor(self, jutsu, masteryLevel),
        effectiveDR,
        ampMultiplier: ampMultiplierFor(self, opponent, round),
        guardDefensePct: opponent.character.guardDefensePct,
        elderWarDefensePct: opponent.character.elderWarDefensePct,
    });
    const attackerStatuses = activeStatuses(self, round);
    const defenderStatuses = activeStatuses(opponent, round);
    const attackPill = attackerStatuses.some(status => status.source === 'item-attack-pill') ? 1.15 : 1;
    if (pierce) return damage;
    if (attackerStatuses.some(status => status.source === 'item-smoke-bomb')) return 0;
    const defensePill = defenderStatuses.some(status => status.source === 'item-defense-pill') ? 0.85 : 1;
    // A weapon's strength is its authored EP (the catalog ladder and the named
    // forge's roll): there is no hidden per-swing damage multiplier.
    return Math.max(0, Math.floor(damage * attackPill * defensePill));
}

// Phase 4 — the post-damage consequence pipeline. Resolution order is LOAD-BEARING
// (every step reads the FINAL post-mitigation damage, finalDmg) and is the single
// authority for it. POST_DAMAGE_ORDER in api/combat-core/resolution-order.ts
// lists these steps and resolution-order.test.ts pins them to the code below:
//   1. shield block          → finalDmg = damage − blocked
//   2. absorb (status)        % of finalDmg healed to the defender (not if lethal)
//   3. item absorb            the defender's armor passive, same rule
//   4. reflect (status)       % of finalDmg back to the attacker
//   5. item reflect           the defender's armor passive
//   6. item lifesteal         the attacker's armor passive
//   7. wound / siphon         in the jutsu's authored tag order (wound bleeds the
//                             defender, rank-capped; siphon heals the attacker)
//   8. recoil (status)        attacker self-damage from their own hit
//   9. lifesteal (status)     attacker heal from finalDmg
// All post-damage effects are capped at 60% of finalDmg via cappedPostDamage().
// Pierce skips shield/reflect/absorb (true damage). Reordering changes outcomes.
export type ReactiveDamage = { kind: 'reflect' | 'itemReflect' | 'recoil'; damage: number; statuses: readonly PvpStatus[] };

function resolvePostDamage(sIn: PvpFighter, oIn: PvpFighter, jutsu: Jutsu, round: number, masteryLevel: number, damage: number, pierce: boolean, healBoost: number, onReactiveDamage?: (event: ReactiveDamage) => void): { s: PvpFighter; o: PvpFighter; lines: string[]; fx: HitFxEvent[] } {
    const tags = jutsu.tags ?? [];
    const lines: string[] = [];
    const fx: HitFxEvent[] = [];
    let s = sIn;
    let o = oIn;
    const weaponSwing = isWeaponSwing(jutsu);
    const tagPercentMastery = weaponSwing ? JUTSU_MAX_LEVEL : masteryLevel;

    // Absorb/Reflect stack additively across active stacks (hard-capped at 60%
    // by cappedPostDamage), matching Lifesteal below. Was first-stack-only (.find).
    const reflectPct = sumActivePct(o, 'Reflect', round);
    const absorbPct = sumActivePct(o, 'Absorb', round);
    const {
        blocked,
        finalDmg,
        reflectedDmg,
        absorbHeal,
        itemAbsorbHeal,
        itemReflectedDmg,
        itemLifeStealHeal,
    } = postDamageFormula({
        damage,
        shield: o.shield,
        pierce,
        reflectPct,
        absorbPct,
        itemAbsorbPct: o.character.itemAbsorbPct,
        itemReflectPct: o.character.itemReflectPct,
        itemLifeStealPct: s.character.itemLifeStealPct,
    });

    // Only damage actually absorbed by the shield may reduce it. Pierce reports
    // blocked=0 and bypasses the pool entirely; subtracting raw damage here made
    // true damage also erase the shield it was supposed to ignore.
    o = { ...damageCombatHealth(o, finalDmg), shield: Math.max(0, o.shield - blocked) };
    // A lethal hit ends the defender's participation immediately. Absorb is a
    // reactive heal, not a death-prevention effect, so it must not bring a
    // fighter back after their HP has reached zero.
    const appliedAbsorb = o.hp > 0 ? Math.min(absorbHeal, Math.max(0, o.maxHp - o.hp)) : 0;
    if (appliedAbsorb > 0) o = { ...o, hp: o.hp + appliedAbsorb };
    const appliedItemAbsorb = o.hp > 0 ? Math.min(itemAbsorbHeal, Math.max(0, o.maxHp - o.hp)) : 0;
    if (appliedItemAbsorb > 0) o = { ...o, hp: o.hp + appliedItemAbsorb };
    if (blocked > 0) lines.push(`${blocked} absorbed by ${o.name}'s shield.`);
    if (finalDmg > 0) { lines.push(`${finalDmg} damage to ${o.name}.`); pushFx(fx, 'opp', finalDmg, 'damage'); }
    if (appliedAbsorb > 0) { lines.push(`${o.name} restores ${appliedAbsorb} HP through Absorb.`); pushFx(fx, 'opp', appliedAbsorb, 'heal'); }
    if (appliedItemAbsorb > 0) { lines.push(`${o.name}'s armor restores ${appliedItemAbsorb} HP through Absorb.`); pushFx(fx, 'opp', appliedItemAbsorb, 'heal'); }
    const hpBeforeReflect = s.hp;
    if (reflectedDmg > 0) { s = damageCombatHealth(s, reflectedDmg); lines.push(`${s.name} takes ${reflectedDmg} reflected damage.`); pushFx(fx, 'self', reflectedDmg, 'damage'); }
    if (s.hp < hpBeforeReflect) onReactiveDamage?.({ kind: 'reflect', damage: hpBeforeReflect - s.hp, statuses: activeStatuses(o, round).filter(status => status.name === 'Reflect') });
    const hpBeforeItemReflect = s.hp;
    if (itemReflectedDmg > 0) { s = damageCombatHealth(s, itemReflectedDmg); lines.push(`${s.name} takes ${itemReflectedDmg} damage reflected by ${o.name}'s armor.`); pushFx(fx, 'self', itemReflectedDmg, 'damage'); }
    if (s.hp < hpBeforeItemReflect) onReactiveDamage?.({ kind: 'itemReflect', damage: hpBeforeItemReflect - s.hp, statuses: [] });
    const appliedItemLifeSteal = Math.min(itemLifeStealHeal, Math.max(0, s.maxHp - s.hp));
    if (appliedItemLifeSteal > 0) { s = { ...s, hp: s.hp + appliedItemLifeSteal }; lines.push(`${s.name}'s armor restores ${appliedItemLifeSteal} HP through Lifesteal.`); pushFx(fx, 'self', appliedItemLifeSteal, 'heal'); }

    for (const tag of tags) {
        const tagName = normalizeTagName(tag.name);
        // Wound/Siphon are instant post-damage riders, but their authored value
        // follows the same mastery ramp as status-phase percentage tags. Siphon
        // additionally uses the standard per-rank amp cap; Wound keeps its own
        // lower rank table inside woundAmountForFinalDamage. Weapon tags resolve
        // at their displayed/max-mastery value under the weapon amp ceiling.
        const pct = Math.floor(scaledTagPercent(
            tag.percent ?? 0,
            tagPercentMastery,
            tagName,
            jutsu.bloodlineRank,
            weaponAmpTagCap(jutsu),
        ));
        if (tagName === 'Wound' && pct > 0 && finalDmg > 0) {
            if (hasStatus(o, 'Debuff Prevent', round)) {
                lines.push(`Debuff Prevent: ${o.name} blocks Wound.`);
            } else {
                // v4.3: Wound bleeds finalDmg × min(tag.pct, rank_cap, 60%) per tick.
                // Basic jutsus cap at 25%, A/B-rank bloodline at 30%, S-rank at 35%.
                const amt = woundAmountForFinalDamage(finalDmg, pct, jutsu);
                o = capWoundStacks(addJutsuStatus(o, jutsu, { name: 'Wound', rounds: 2, amount: amt, kind: 'negative' }, round), round);
                lines.push(`Wound: ${o.name} will lose ${amt} HP to Wound at turn end for 2 rounds${jutsuStatusesResolveNextRound(jutsu) ? ', starting next round' : ''}.`);
            }
        }
        // Recoil debuff application happens in the status phase so it applies even
        // on zero-damage utility jutsu. (Self-recoil damage is resolved below,
        // gated on finalDmg.)
        if (tagName === 'Siphon' && pct > 0 && finalDmg > 0) { const h = Math.min(Math.max(0, s.maxHp - s.hp), postDamagePercentAmount(finalDmg, pct, healBoost)); s = { ...s, hp: Math.min(s.maxHp, s.hp + h) }; lines.push(`Siphon: ${s.name} heals ${h} HP.`); pushFx(fx, 'self', h, 'heal'); }
    }

    const recoilStatus = activeStatuses(s, round)
        .filter((status) => nameMatches(status.name, 'Recoil'))
        .reduce<PvpStatus | undefined>((strongest, status) =>
            !strongest || (status.percent ?? 30) > (strongest.percent ?? 30) ? status : strongest, undefined);
    const hpBeforeRecoil = s.hp;
    if (recoilStatus && finalDmg > 0) { const rc = postDamagePercentAmount(finalDmg, recoilStatus.percent ?? 30); s = damageCombatHealth(s, rc); lines.push(`Recoil: ${s.name} takes ${rc} recoil damage from their own attack.`); pushFx(fx, 'self', rc, 'damage'); }
    if (recoilStatus && s.hp < hpBeforeRecoil) onReactiveDamage?.({ kind: 'recoil', damage: hpBeforeRecoil - s.hp, statuses: [recoilStatus] });

    // Sum all active Lifesteal stacks' percents (capped at 60% by
    // cappedPostDamage), matching PvE — was first-stack-only (.find).
    const lsPct = activeStatuses(s, round).filter(st => st.name === 'Lifesteal').reduce((sum, st) => sum + (st.percent ?? 0), 0);
    if (lsPct > 0 && finalDmg > 0) { const h = Math.min(Math.max(0, s.maxHp - s.hp), postDamagePercentAmount(finalDmg, lsPct, healBoost)); s = { ...s, hp: Math.min(s.maxHp, s.hp + h) }; lines.push(`Lifesteal: ${s.name} heals ${h} HP.`); pushFx(fx, 'self', h, 'heal'); }

    return { s, o, lines, fx };
}

const pvpResolveJutsuPhases = {
    resolveBaseDamage,
    resolveTagStatuses,
    resolveDamageNumber,
    resolvePostDamage,
    applyHealing: (fighter: PvpFighter, amount: number): PvpFighter => ({ ...fighter, hp: Math.min(fighter.maxHp, fighter.hp + amount) }),
    applyShield: (fighter: PvpFighter, amount: number): PvpFighter => ({
        ...fighter,
        shield: Math.min(pvpLiveShieldCap(fighter), boundedShield(fighter) + Math.max(0, amount)),
    }),
    makeHitFx: (who: 'self' | 'opp', amount: number, kind: 'damage' | 'heal'): HitFxEvent | undefined => (
        amount > 0 ? { who, amount: Math.round(amount), kind } : undefined
    ),
};

// Exported for the Lifesteal/tag-lifecycle regression test (_lifesteal.test.ts)
// and the characterization snapshot (_applyjutsu-characterization.test.ts), which
// pin the "lingering tags don't fire on the cast turn" behaviour + exact numbers.
export function applyJutsu(self: PvpFighter, opponent: PvpFighter, jutsu: Jutsu, wMult = 1, biome = 'central', round = 1, damageCap?: number, onReactiveDamage?: (event: ReactiveDamage) => void): { self: PvpFighter; opponent: PvpFighter; lines: string[]; fx: HitFxEvent[]; metadata: ResolveJutsuMetadata } {
    // Normalize legacy/forged over-cap rows before either fighter participates
    // in damage or support resolution; otherwise one old oversized shield could
    // still absorb a full hit before checkWinner repaired it after the action.
    self = withBoundedShield(self);
    opponent = withBoundedShield(opponent);
    // Use jutsu mastery level (0–50) for EP scaling so trained jutsus hit harder in PvP.
    // Falls back to 0 if the jutsu has never been trained (no bonus).
    const jutsuMasteries = (self.character.jutsuMastery as Array<{ jutsuId: string; level: number }> | null) ?? [];
    const masteryEntry = jutsuMasteries.find(m => m.jutsuId === jutsu.id);
    const storedMastery = Math.max(0, Math.min(50, masteryEntry?.level ?? 0));
    // Rank cap: clamp the EFFECTIVE mastery (feeds EP/tag/drain/pierce scaling
    // below) to the caster's rank ceiling. Authoritative anti-twink guard — even a
    // tampered client that reports mastery 50 can't exceed the rank cap here. The
    // stored value is untouched (save-safe); ranking up unlocks the rest.
    const masteryLevel = Math.min(storedMastery, jutsuLevelCapForLevel(rankedCombatLevel(self.character)));

    // Per-rank STAT cap (anti-twink): clamp the stats the DAMAGE FORMULA reads to each
    // fighter's rank ceiling — never the stored/sealed stat. Only the offStats/defStats
    // read (statFactor + the returned offStats that feeds pierce) sees the capped copy;
    // status mutation + HP application below keep the ORIGINAL fighters.
    // Increase Generals is folded in AFTER the cap (generalsBonus is pooled + Seal-gated)
    // so an active buff can push the effective generals above the per-rank ceiling — the
    // only intended way to break the maxed-mirror statFactor=1.0 parity. Applied to both
    // fighters so it lifts the caster's offense AND (on the opponent's copy) their defense.
    // Increase Discipline is tied to one named style. Adaptive `Any` casts (and
    // malformed unknown types) choose their strongest natural composite, but do
    // not get to shop across every active style buff for an extra maximum. This
    // matches the client preview's exact status.discipline === jutsu.type rule.
    const castHasDiscipline = ['Ninjutsu', 'Taijutsu', 'Bukijutsu', 'Genjutsu'].includes(jutsu.type);
    const cappedSelf = { ...self, character: { ...self.character, stats: withDisciplineBonuses(withGeneralsBonus(perRankStatCap((self.character.stats as Record<string, number>) ?? {}, rankedCombatLevel(self.character)), generalsBonus(self, round)), castHasDiscipline ? disciplineBonuses(self, round) : {}) } };
    const cappedOpp = { ...opponent, character: { ...opponent.character, stats: withDisciplineBonuses(withGeneralsBonus(perRankStatCap((opponent.character.stats as Record<string, number>) ?? {}, rankedCombatLevel(opponent.character)), generalsBonus(opponent, round)), disciplineBonuses(opponent, round)) } };

    const resolved = resolveCoreJutsu({
        self,
        opponent,
        formulaSelf: cappedSelf,
        formulaOpponent: cappedOpp,
        jutsu,
        wMult,
        biome,
        round,
        masteryLevel,
        healBoost: increaseHealMult(self, round),
        // Undefined for every PvP caller — see ResolveJutsuArgs.damageCap. Only
        // the tower engine's sealed PvE guard supplies one.
        damageCap,
        phases: {
            ...pvpResolveJutsuPhases,
            resolvePostDamage: (...args) => resolvePostDamage(...args, onReactiveDamage),
            applyShield: (fighter, amount) => timeShieldGain(
                pvpResolveJutsuPhases.applyShield(fighter, amount), fighter.shield, round,
            ),
        },
    });

    // `metadata` is additive: existing callers destructure {self, opponent,
    // lines, fx} and are unaffected. The tower engine reads metadata.damage to
    // meter its per-turn damage budget instead of inferring it from an HP delta
    // (which would be post-shield, and therefore the wrong number).
    return { self: resolved.self, opponent: resolved.opponent, lines: resolved.logLines, fx: resolved.hitFx, metadata: resolved.metadata };
}

// ─── DoTs applied at the end of the holder's turn ─────────────────────────────
// A fighter's own mitigation against Poison: armor + active Decrease Damage Taken,
// at DR_DOT_SCALE. Smoke Bomb affects direct hits only. Shared by applyDoTs (the
// legacy Poison tick) and the on-spend Poison hit (poisonSpendDamage). Wound and
// Drain ignore it (see applyDoTs).
function ownDotMitigation(f: PvpFighter, round: number): number {
    const ownArmor = armorRawDrFromCharacter(f.character as Record<string, unknown>);
    let ownStatusDR = 0;
    const statuses = activeStatuses(f, round);
    for (const s of statuses) {
        if (s.name === 'Decrease Damage Taken' && s.source !== 'item-defense-pill') ownStatusDR += (s.percent ?? 0) / 100;
    }
    const base = dotMitigationFromRawDr(ownArmor, ownStatusDR);
    return statuses.some(s => s.source === 'item-defense-pill') ? base * 0.85 : base;
}

// combatResourcesV2 Poison, paid when the poisoned fighter spends chakra/stamina
// on a jutsu. Reduced by their own armor + Decrease Damage Taken, like the legacy
// Poison tick; the on-spend hook used to subtract the raw number, so defenses did
// nothing against it. The active percent is also held to the S-rank
// ceiling, which covers a Poison sealed onto a fighter before the rank caps
// existed. Shared by PvP, solo PvE and Battle Towers. 0 when v2 is off, the
// fighter is not poisoned, or the cast was free.
export function poisonSpendDamage(fighter: PvpFighter, spend: number, round: number, onSources?: (statuses: readonly PvpStatus[]) => void): number {
    if (!COMBAT_RESOURCES_V2) return 0;
    const poisons = activeStatuses(fighter, round).filter((status) => nameMatches(status.name, 'Poison'));
    const directPct = poisons.filter((status) => !status.source?.startsWith('ground:'))
        .reduce((sum, status) => sum + (status.percent ?? POISON_DEFAULT_PCT), 0);
    const groundPct = poisons.filter((status) => status.source?.startsWith('ground:'))
        .reduce((max, status) => Math.max(max, status.percent ?? POISON_DEFAULT_PCT), 0);
    const pct = Math.min(POISON_CAP_BY_RANK.S, Math.max(directPct, groundPct));
    if (pct <= 0) return 0;
    const raw = v2PoisonOnSpend(spend, pct);
    if (raw <= 0) return 0;
    const strongestGround = poisons.filter(status => status.source?.startsWith('ground:'))
        .reduce<PvpStatus | undefined>((strongest, status) => !strongest || (status.percent ?? POISON_DEFAULT_PCT) > (strongest.percent ?? POISON_DEFAULT_PCT) ? status : strongest, undefined);
    onSources?.(groundPct > directPct && strongestGround ? [strongestGround] : poisons.filter(status => !status.source?.startsWith('ground:')));
    const mitigation = ownDotMitigation(fighter, round);
    return mitigation <= 0 ? 0 : Math.max(1, Math.floor(raw * mitigation));
}

// Wound and Drain land exactly as cast (owner ruling, 2026-10-05): a Drain takes its
// full amount (300 in ranked) and a Wound bleeds its full share of the hit that caused
// it. Armor, Decrease Damage Taken and the Defense Pill used to cut both again here,
// so a ranked 300 Drain landed 238. The legacy Poison tick stays partially mitigated
// by the holder's own DR pool (armor + DDT stacks), scaled by DR_DOT_SCALE.
// Exported so Battle Towers' engine can tick Wound/Poison/Drain with identical math.
export function applyDoTs(fighter: PvpFighter, round: number, onDamage?: (status: PvpStatus, damage: number) => void): { fighter: PvpFighter; lines: string[]; fx: HitFxEvent[]; vfx: RelativeVfxEvent[] } {
    const lines: string[] = [];
    const fx: HitFxEvent[] = [];
    const vfx: RelativeVfxEvent[] = [];
    let f = { ...fighter };
    const damageFromStatus = (status: PvpStatus, damage: number) => {
        const before = f.hp;
        f = damageCombatHealth(f, damage);
        onDamage?.(status, Math.max(0, before - f.hp));
    };
    // Compute own DR pool against incoming Poison.
    const dotMitigation = ownDotMitigation(f, round);
    const mit = (raw: number) => Math.max(0, Math.floor(raw * dotMitigation));
    const poisons = activeStatuses(f, round).filter((status) => nameMatches(status.name, 'Poison'));
    const directPoisons = poisons.filter((status) => !status.source?.startsWith('ground:'));
    const directPoisonPct = directPoisons.reduce((sum, status) => sum + (status.percent ?? POISON_DEFAULT_PCT), 0);
    const strongestGroundPoison = poisons.filter((status) => status.source?.startsWith('ground:'))
        .reduce<PvpStatus | undefined>((strongest, status) =>
            !strongest || (status.percent ?? POISON_DEFAULT_PCT) > (strongest.percent ?? POISON_DEFAULT_PCT)
                ? status : strongest, undefined);
    const poisonsToTick = new Set(strongestGroundPoison
        && (strongestGroundPoison.percent ?? POISON_DEFAULT_PCT) > directPoisonPct
        ? [strongestGroundPoison] : directPoisons);

    for (const s of activeStatuses(f, round)) {
        if (s.name === 'Wound' && s.amount) {
            const dmg = Math.max(0, Math.floor(s.amount));
            damageFromStatus(s, dmg);
            lines.push(`${f.name} loses ${dmg} HP to Wound.`);
            pushFx(fx, 'self', dmg, 'damage');
            vfx.push(vfxEvent('self', 'wound', 'target', 'minor'));
        }
        if (poisonsToTick.has(s) && !COMBAT_RESOURCES_V2) {
            // Legacy poison: an HP-only DoT = a % of the victim's max chakra (does
            // NOT drain chakra — that's Drain's job, below). Under combatResourcesV2
            // poison has NO per-round tick; it triggers on-spend in the jutsu handler
            // instead. Mirrors the PvE engine (Arena.tsx applyDoTs Poison branch).
            const poisonPct = s.percent && s.percent > 0 ? s.percent : 6;
            const dmg = mit(Math.floor(f.maxChakra * (poisonPct / 100)));
            damageFromStatus(s, dmg);
            lines.push(`${f.name} takes ${dmg} Poison damage.`);
            pushFx(fx, 'self', dmg, 'damage');
            vfx.push(vfxEvent('self', 'poisonCloud', 'target', 'minor'));
        }
        if (s.name === 'Drain') {
            const amt = Math.max(0, Math.floor(s.amount ?? DRAIN_BASE_TICK));
            const chakraLost = Math.min(f.chakra, amt);
            const hpBeforeDrain = f.hp;
            f = { ...damageCombatHealth(f, amt), chakra: Math.max(0, f.chakra - amt) };
            onDamage?.(s, Math.max(0, hpBeforeDrain - f.hp));
            lines.push(`${f.name} loses ${amt} HP and ${chakraLost} chakra to Drain.`);
            pushFx(fx, 'self', amt, 'damage');
            vfx.push(vfxEvent('self', 'drain', 'target', 'minor'));
        }
    }
    return { fighter: f, lines, fx, vfx };
}

// ─── Win check ────────────────────────────────────────────────────────────────
function applyQueuedMovement(target: PvpFighter, source: PvpFighter, round: number): { fighter: PvpFighter; lines: string[] } {
    let fighter = { ...target };
    const lines: string[] = [];
    const movementStatuses = activeStatuses(fighter, round).filter(status => status.name === 'Push' || status.name === 'Pull');
    for (const status of movementStatuses) {
        const dist = Math.max(1, status.amount ?? 1);
        let nextPos = fighter.pos;
        let movedTiles = 0;
        for (let step = 0; step < dist; step++) {
            const candidates = hexNeighbors(nextPos).filter(tile => {
                if (tile === source.pos || tileBlocked(tile, round, fighter, source)) return false;
                return status.name === 'Push'
                    ? distance(tile, source.pos) > distance(nextPos, source.pos)
                    : distance(tile, source.pos) < distance(nextPos, source.pos);
            });
            if (!candidates.length) break;
            nextPos = candidates[0]!;
            movedTiles += 1;
        }
        fighter = { ...fighter, pos: nextPos };
        lines.push(`${status.name}: ${fighter.name} is ${status.name === 'Push' ? 'pushed' : 'pulled'} ${movedTiles} tile(s).`);
    }
    if (movementStatuses.length) {
        fighter = { ...fighter, statuses: fighter.statuses.filter(status => !movementStatuses.includes(status)) };
    }
    return { fighter, lines };
}

function normalizedEffectiveHealthParts(fighter: Pick<PvpFighter, 'hp' | 'maxHp' | 'shield'>): { effective: number; maxHp: number } {
    const maxHp = Math.max(1, Number(fighter.maxHp) || 0);
    const hp = Math.max(0, Math.min(Number(fighter.hp) || 0, maxHp));
    return { effective: hp + boundedShield(fighter), maxHp };
}
export function pvpNormalizedEffectiveHealth(fighter: Pick<PvpFighter, 'hp' | 'maxHp' | 'shield'>): number {
    const { effective, maxHp } = normalizedEffectiveHealthParts(fighter);
    return effective / maxHp;
}

function checkWinner(s: PvpSession): PvpSession {
    if (s.status === 'done') return s;
    const p1 = withBoundedShield(s.p1);
    const p2 = withBoundedShield(s.p2);
    const lines: string[] = [];
    let status: 'active' | 'done' = 'active';
    let winner: 'p1' | 'p2' | 'draw' | null = null;
    if (p1.hp <= 0 && p2.hp <= 0) { status = 'done'; winner = 'draw'; lines.push('Both fighters fall! Draw!'); }
    else if (p1.hp <= 0) { status = 'done'; winner = 'p2'; lines.push(`⚔️ ${p2.name} wins!`); }
    else if (p2.hp <= 0) { status = 'done'; winner = 'p1'; lines.push(`⚔️ ${p1.name} wins!`); }
    else if (s.round > MAX_ROUNDS) {
        status = 'done';
        const p1Health = normalizedEffectiveHealthParts(p1);
        const p2Health = normalizedEffectiveHealthParts(p2);
        // Compare the ratios by cross multiplication, avoiding float epsilon
        // surprises. Exact equality is a deterministic draw. Bounded shields
        // count as live effective health; raw HP totals no longer privilege the
        // fighter with the larger HP pool.
        const comparison = p1Health.effective * p2Health.maxHp - p2Health.effective * p1Health.maxHp;
        if (comparison > 0) { winner = 'p1'; lines.push(`Time limit! ${p1.name} wins by remaining HP plus shield relative to maximum HP!`); }
        else if (comparison < 0) { winner = 'p2'; lines.push(`Time limit! ${p2.name} wins by remaining HP plus shield relative to maximum HP!`); }
        else { winner = 'draw'; lines.push('Time limit! Equal remaining HP plus shield relative to maximum HP. It is a draw!'); }
    }
    return { ...s, p1, p2, status, winner, log: lines.length ? [...s.log, ...lines] : s.log };
}

// ─── End active player's turn, hand off to the other ──────────────────────────
function endTurn(session: PvpSession): PvpSession {
    const current = session.activePlayer;
    const next: 'p1' | 'p2' = current === 'p1' ? 'p2' : 'p1';
    const roundAdvanced = current !== roundOpenerFor(session);
    const newRound = roundAdvanced ? session.round + 1 : session.round;
    const lines: string[] = [];

    // Wound and Drain tick on the fighter whose turn is ending, after they have had
    // the whole turn to answer them (owner ruling, 2026-10-05): a fighter who
    // Cleanses takes none of it. They used to tick at the START of the holder's
    // turn, before the holder could act, so a Cleanse always came one tick late.
    // The count is unchanged: a status cast in round N starts in round N+1 and
    // lasts 2 rounds, so the holder's turns in rounds N+1 and N+2 each end in a tick.
    const endingFighter = current === 'p1' ? session.p1 : session.p2;
    const dots = applyDoTs(endingFighter, session.round);
    let s: PvpSession = current === 'p1' ? { ...session, p1: dots.fighter } : { ...session, p2: dots.fighter };
    lines.push(...dots.lines);
    // Each tick is its own floating number (true amount, matching the log) with a
    // bumped fxSeq so the client renders it exactly once.
    const dotFx: HitFxTarget[] = dots.fx.map((e) => ({ target: current, amount: e.amount, kind: e.kind }));
    const dotVfx: CombatVfxTarget[] = dots.vfx.map((e) => ({
        target: current,
        key: e.key,
        anchor: e.anchor,
        intensity: e.intensity,
        durationMs: e.durationMs,
        persistent: e.persistent,
        maxParticles: e.maxParticles,
        tiles: e.tiles,
    }));
    const fxPatch = {
        ...(dotFx.length ? { fx: dotFx, fxSeq: (session.fxSeq ?? 0) + 1 } : {}),
        ...(dotVfx.length ? { vfx: dotVfx, vfxSeq: (session.vfxSeq ?? 0) + 1 } : {}),
    };
    // A tick can finish the fighter. The fight ends here, before the turn passes.
    if (dots.fighter.hp <= 0) {
        return checkWinner({ ...s, log: [...s.log, ...lines], ...fxPatch });
    }
    if (roundAdvanced && newRound <= MAX_ROUNDS) lines.push(`--- Round ${newRound} ---`);

    // The closer just consumed the match's 50th and final player-turn. Resolve
    // the timeout before granting the opener any round-26 ground pulse, regen,
    // or stun processing that the closer can never receive.
    if (newRound > MAX_ROUNDS) {
        return checkWinner({
            ...s,
            round: newRound,
            log: lines.length ? [...s.log, ...lines] : s.log,
            ...fxPatch,
        });
    }

    // Status duration is a round property, not a seat property. Tick both sides
    // once, after the round's closer acts. The prior current-player-only tick
    // made a deferred two-round buff last one opponent attack for the opener but
    // two for the closer. Cooldowns remain per-fighter and tick after that
    // fighter's own turn as before.
    if (roundAdvanced) {
        const p1 = expireShield(tickStatuses(s.p1, session.round), newRound);
        const p2 = expireShield(tickStatuses(s.p2, session.round), newRound);
        if (s.p1.shield > 0 && p1.shield === 0) lines.push(`${s.p1.name}'s shield expires.`);
        if (s.p2.shield > 0 && p2.shield === 0) lines.push(`${s.p2.name}'s shield expires.`);
        s = {
            ...s,
            p1,
            p2,
            groundEffects: tickGroundEffects(s.groundEffects, session.round),
        };
    }
    const settledAtHandoff = settleGroundStatusesForSession(s, newRound);
    s = settledAtHandoff.session;
    lines.push(...settledAtHandoff.lines);
    if (current === 'p1') {
        s = { ...s, cooldowns: { ...s.cooldowns, p1: tickCooldowns(s.cooldowns.p1) } };
    } else {
        s = { ...s, cooldowns: { ...s.cooldowns, p2: tickCooldowns(s.cooldowns.p2) } };
    }

    // combatResourcesV2: the next fighter regenerates chakra/stamina at the start of
    // their turn (applied below, once nextFighter is resolved). Legacy PvP had none —
    // resources were finite per fight.

    let nextFighter = next === 'p1' ? s.p1 : s.p2;
    // Recurring zone effects apply only when the target starts a turn. An opener
    // cast already supplied this round's explicit pulse; a closer cast did not,
    // because its target had acted. Phase-aware boundary aging plus target-only
    // recurrence yields exactly two affected target turns in either case.
    const groundApplied = applyGroundEffects(s, newRound, next);
    s = groundApplied.session;
    nextFighter = next === 'p1' ? s.p1 : s.p2;
    lines.push(...groundApplied.lines);
    const otherFighter = next === 'p1' ? s.p2 : s.p1;
    const moved = applyQueuedMovement(nextFighter, otherFighter, newRound);
    const settledAfterMove = settleOccupantGroundStatuses(reconcileGroundStatuses(moved.fighter, s.groundEffects, next), s.groundEffects, newRound);
    nextFighter = settledAfterMove.fighter;
    lines.push(...moved.lines, ...settledAfterMove.lines);
    if (COMBAT_RESOURCES_V2) {
        const rgLvl = rankedCombatLevel(nextFighter.character);
        const rg = v2ResourceRegen(rgLvl);
        nextFighter = { ...nextFighter, chakra: Math.min(nextFighter.maxChakra, nextFighter.chakra + rg), stamina: Math.min(nextFighter.maxStamina, nextFighter.stamina + rg) };
    }
    s = next === 'p1' ? { ...s, p1: nextFighter } : { ...s, p2: nextFighter };

    s = checkWinner({ ...s, round: newRound, log: lines.length ? [...s.log, ...lines] : s.log, ...fxPatch });
    if (s.status === 'done') return s;

    // Stun applies a flat AP penalty instead of skipping the turn entirely.
    // STUN_AP_PENALTY is pinned by the combat-formula-parity test against the
    // client's constants/game.ts so the two halves can't drift.
    const stunStatus = activeStatuses(nextFighter, newRound).find(st => st.name === 'Stun');
    const baseAp = stunStatus ? Math.max(0, 100 - STUN_AP_PENALTY) : 100;
    if (stunStatus) {
        const consumedStun = removeActiveCombatStatusesByName(nextFighter.statuses, ['Stun'], newRound, nameMatches);
        const unstunned = { ...nextFighter, statuses: consumedStun.statuses };
        // Append to s.log directly: `lines` was already merged into s.log above
        // (via checkWinner) before this point, so a late lines.push() here was
        // silently dropped — the stun message never reached the combat log.
        const stunMsg = `${nextFighter.name} is stunned and starts the turn with ${baseAp} AP.`;
        s = next === 'p1'
            ? { ...s, p1: unstunned, log: [...s.log, stunMsg] }
            : { ...s, p2: unstunned, log: [...s.log, stunMsg] };
    }

    // Lag: next player's action costs rise by a flat TEMPO_AP_SWING
    // Overclock: they fall by the same — stored on fighter, applied by canAct in handler
    // Both are status effects already applied; the handler reads them via the session

    // The next turn's clock starts now — the server enforces its deadline
    // (api/pvp/_turn-deadline.ts) independently of the browser countdown.
    // `commit()` re-stamps it on every real action, matching the client's reset:
    // the deadline measures silence during a multi-action turn.
    return { ...s, activePlayer: next, ap: { ...s.ap, [next]: baseAp }, actionsThisTurn: 0, turnStartedAt: Date.now() };
}

/**
 * Pass the ACTIVE player's turn because its clock ran out — the server-side
 * twin of the client's timer-fired `wait` + `auto: true`. Applies exactly the
 * same bookkeeping as that legacy path: a lapsed turn with ZERO real actions
 * bumps the lapsed player's consecutive auto-wait streak (which is what
 * `claim-afk-win` reads), while a lapsed turn in which they DID act resets it.
 * No AP, cooldown, damage, or reward math is touched beyond what `endTurn`
 * already does for any end of turn. Pure: the caller commits the result under
 * the session lock.
 */
export function applyPvpServerAutoWait(session: PvpSession): PvpSession {
    const role = session.activePlayer;
    const me = role === 'p1' ? session.p1 : session.p2;
    const isIdleAutoSkip = session.actionsThisTurn === 0;
    const prevCount = session.consecAutoWait?.[role] ?? 0;
    const nextCount = isIdleAutoSkip ? prevCount + 1 : 0;
    const consecAutoWait = { ...(session.consecAutoWait ?? {}), [role]: nextCount };
    const lines = [`${me.name} ran out of time. The turn passes.`];
    if (isIdleAutoSkip && nextCount >= 2) {
        lines.push(`⚠ ${me.name} has skipped 2 rounds in a row. The opponent may claim a forfeit win.`);
    }
    return endTurn({ ...session, log: [...session.log, ...lines], consecAutoWait });
}

function isPvpSessionRow(value: unknown, battleId: string): value is PvpSession {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const candidate = value as Partial<PvpSession>;
    return candidate.battleId === battleId
        && (candidate.status === 'active' || candidate.status === 'done')
        && !!candidate.p1
        && !!candidate.p2;
}

async function helpCommittedTerminal(session: PvpSession): Promise<void> {
    if (session.status !== 'done') return;
    // The recovery snapshot + player discovery pointers are a mandatory first
    // phase inside this replay. Propagate failure so the client retries the
    // exact terminal row instead of receiving an undiscoverable success.
    await replayCommittedPvpTerminalEffects(session);
}

// ─── Handler ──────────────────────────────────────────────────────────────────
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    // Move cadence: legitimate gameplay caps at ~1 action/sec with the 45s
    // round timer + 5 actions/round; 120/min is roughly 4× that, leaving
    // headroom for retries and the AFK-fallback POSTs while blocking
    // scripted spam (which would also tank the move-lock NX path).
    //
    // Parse the action first, then authenticate before choosing the per-player
    // quota key. A body-supplied name must never be able to burn someone else's
    // rate-limit budget; authenticated identity keeps NAT'd players separate.
    // The move lock once taken; the catch below releases it, so a thrown error
    // frees the battle at once instead of holding it for the lock's 3s TTL.
    let heldMoveLock: { key: string; token: string } | null = null;
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        // NOTE: biome and weather* are intentionally NOT read from the body —
        // they were a trust-the-client hole. We pull them from the session
        // that was sealed at create time.
        const { battleId, role, action, tile, jutsuId, itemId, itemName, moveToken, expectedRevision } = body as {
            battleId?: string;
            role?: string;
            action?: string;
            tile?: number;
            jutsuId?: string;
            itemId?: string;
            itemName?: string;
            auto?: boolean;  // true when the client's 45s round timer fired
            moveToken?: string;  // client-generated UUID for idempotency
            expectedRevision?: number;  // turn state shown when the fighter chose this move
        };
        if (!battleId || !role || !action) return res.status(400).json({ error: 'Missing battleId, role, or action' });
        if (role !== 'p1' && role !== 'p2') return res.status(400).json({ error: 'Invalid PvP role.' });

        // Authenticate before selecting the named quota key. A request body is
        // not identity proof and must never be able to burn another user's cap.
        const identity = await authedPlayerOrAdmin(req);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pvp-move', 120, 60_000, identity.name))) return;

        const key = `pvp:${battleId}`;
        const sessionMaybe = await kv.get<unknown>(key);
        if (!sessionMaybe) return res.status(404).json({ error: 'Battle session not found' });
        // Close tombstones and malformed rows are control data, never combat.
        // Validate before role ownership dereferences p1/p2.
        if (!isPvpSessionRow(sessionMaybe, battleId)) {
            return res.status(409).json({ error: 'This battle session is no longer active.' });
        }
        // `let`, not `const`: once we hold the move lock below we re-read the
        // freshest session and reassign, so the read-modify-write resolves
        // against the latest committed state (audit #5).
        let session: PvpSession = sessionMaybe;
        // F08: a duel nobody touched for a whole session TTL is a double
        // walk-out, recorded as a draw from the row's own evidence before any
        // move is judged against it; the terminal branch below then answers.
        if (isPvpSessionLapsed(session)) {
            try {
                const lapsed = await terminalizeLapsedPvpSession(battleId);
                if (lapsed.ok && lapsed.session) session = lapsed.session;
            } catch (error) {
                console.error('[pvp/move] lapse terminalization failed', error);
            }
        }

        // Verify the requester actually owns the role they're moving as.
        // Without this, anyone could submit moves on another player's behalf.
        if (!identity.admin) {
            const claimedFighter = role === 'p1' ? session.p1 : session.p2;
            const claimedName = safeName(String(claimedFighter.name ?? ''));
            if (claimedName !== identity.name) {
                return res.status(403).json({ error: 'Cannot move as another player.' });
            }
        }

        // Repair a process death immediately after the preceding combat CAS.
        // This runs before any later mutation can replace its replay capsule.
        if (session.status !== 'done') await replayCommittedPvpActionReceipt(kv, session);

        // Idempotency: if the token already landed, return the exact current
        // projection. Terminal reads also replay post-CAS settlement after a
        // process death or lost response; none of those helpers mutate combat.
        if (action !== 'join' && moveToken
            && Array.isArray(session.recentMoveTokens)
            && session.recentMoveTokens.includes(moveToken)) {
            await helpCommittedTerminal(session);
            return res.status(200).json(session);
        }
        if (session.status === 'done') {
            await helpCommittedTerminal(session);
            return res.status(200).json(session);
        }
        if (session.rankedCloseFence) {
            return res.status(409).json({ error: 'This ranked match ended as a season-close no-contest.' });
        }
        // Environment is read from the session — clients can't override it.
        let biome: string = session.biome ?? 'central';
        let weatherPositiveElement: string = session.weatherPositiveElement ?? '';
        let weatherNegativeElement: string = session.weatherNegativeElement ?? '';
        // Out-of-turn actions are ignored — EXCEPT 'claim-afk-win', which is by
        // definition submitted by the INACTIVE player (the one claiming the
        // active player went AFK). Letting only that action through the guard;
        // the switch case re-validates that the claimant is indeed inactive.
        // A lapsed turn (shared/pvp-turn.ts) also falls through: the inactive
        // player's request must reach the lock so the server can pass the
        // stale turn before deciding whose turn it really is.
        if (session.activePlayer !== role && action !== 'claim-afk-win' && action !== 'join' && action !== 'cancel-unjoined' && !pvpTurnLapsed(session)) {
            return res.status(200).json(session);
        }

        const lockKey = `${key}:lock`;
        const lockToken = `${role}:${randomUUID()}`;
        // Per-session move lock, 3s TTL. The critical section is <50ms in the
        // common case; 3s is generous headroom while still releasing quickly if
        // a process dies mid-move. Reward idempotency does NOT rely on this lock
        // — terminal grants use a durable NX receipt keyed on the battleId (see
        // _vanguard-rewards.ts), so even a lock-expiry + replay can't double-pay.
        //
        // Audit #5: acquire with a few short backoff retries instead of bailing
        // on first contention. A move that races another writer (a double-tap,
        // the opponent's overlapping claim-afk-win, a network retry) now waits
        // for the in-flight write to land and then re-resolves on FRESH state,
        // rather than being silently dropped and looking to the player like the
        // battle froze.
        let lockResult: unknown = null;
        for (let attempt = 0; attempt < 4; attempt++) {
            lockResult = await kv.set(lockKey, lockToken, { nx: true, ex: 3 } as never);
            if (lockResult) break;
            if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
        }
        if (!lockResult) {
            // Still contended after the retry budget — surface a retry hint so
            // the client re-submits (keeping the player's pending selection),
            // instead of returning the unchanged session as if it applied.
            return res.status(200).json(withRejected(session, 'The battle is busy applying another action. Please try again.'));
        }
        heldMoveLock = { key: lockKey, token: lockToken };

        async function finish(payload: PvpSession) {
            await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
            if (payload.rankedCloseFence) {
                return res.status(409).json({ error: 'This ranked match ended as a season-close no-contest.' });
            }
            return res.status(200).json(payload);
        }

        async function finishTerminal(payload: PvpSession) {
            await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
            await helpCommittedTerminal(payload);
            return res.status(200).json(payload);
        }

        async function finishUnavailable(status: 404 | 409 | 503, message: string) {
            await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
            return res.status(status).json({ error: message });
        }

        // Now that we hold the lock, re-read the freshest session: a writer may
        // have committed during our acquire wait, so re-resolve against the
        // latest state and re-check the state-dependent gates (audit #5). This
        // closes the read-modify-write window the pre-lock snapshot left open.
        {
            const fresh = await kv.get<unknown>(key);
            if (!fresh) {
                return finishUnavailable(404, 'Battle session not found');
            }
            if (!isPvpSessionRow(fresh, battleId)) {
                return finishUnavailable(409, 'This battle session is no longer active.');
            }
            session = fresh;
            if (session.status !== 'done') await replayCommittedPvpActionReceipt(kv, session);
            if (action !== 'join' && moveToken
                && Array.isArray(session.recentMoveTokens)
                && session.recentMoveTokens.includes(moveToken)) {
                return session.status === 'done' ? finishTerminal(session) : finish(session);
            }
            if (session.status === 'done') return finishTerminal(session);
            if (session.rankedCloseFence) {
                return finishUnavailable(409, 'This ranked match ended as a season-close no-contest.');
            }
            // A world duel can be published while its target is online, then
            // strand the creator if that target goes offline before joining.
            // Neither side has acted or earned a result yet. The fighter left
            // waiting may close this unstarted match as a draw, without
            // requiring the absent fighter's handshake. Past the join window
            // any action closes it with the absent fighter's forfeit, so a late
            // join cannot start a duel the waiting fighter already won.
            const joinWindowLapsed = pvpJoinWindowLapsed(session);
            if (action === 'cancel-unjoined' || joinWindowLapsed) {
                if (!canCancelUnstartedPvpDuel(session)) {
                    return finishUnavailable(409, 'This duel cannot be cancelled before combat.');
                }
                // Cancelling frees whoever is waiting. The fighter being waited
                // for could otherwise use it to wave off an attack the moment
                // it arrives; they either join or forfeit when the window ends.
                if (!joinWindowLapsed && session.joined?.[role] !== true) {
                    return finishUnavailable(409, 'Only the fighter who is waiting can cancel this duel.');
                }
                const closedAt = Date.now();
                const closed = joinWindowLapsed
                    ? closeLapsedJoinWindow(session, closedAt)
                    : closeUnjoinedPvpSession(session, `${session[role].name} cancelled the unstarted duel.`, closedAt);
                const write = await commitPvpSessionMutation(kv, key, session, closed, {
                    ttlSeconds: SESSION_TTL,
                });
                if (write.status !== 'committed') return finishUnavailable(503, 'The duel changed while cancelling; retry.');
                await notifyPvpNoShow(write.session);
                return finishTerminal(write.session);
            }
            try {
                await ensureKageDuelAdmission(session);
            } catch (error) {
                console.error('[pvp/move] official Kage duel admission pending', error);
                return finishUnavailable(503, 'The official Kage duel is still being sealed; retry.');
            }
            try {
                const registration = await ensurePvpSectorWarRegistration(session);
                if (registration.registered
                    && registration.biome
                    && session.biome !== registration.biome) {
                    const terrainWrite = await commitPvpSessionMutation(
                        kv,
                        key,
                        session,
                        { ...session, biome: registration.biome },
                        { ttlSeconds: SESSION_TTL },
                    );
                    if (terrainWrite.status !== 'committed') {
                        return finishUnavailable(503, 'Sector terrain changed while registration finalized; retry.');
                    }
                    session = terrainWrite.session;
                }
                biome = session.biome ?? 'central';
                weatherPositiveElement = session.weatherPositiveElement ?? '';
                weatherNegativeElement = session.weatherNegativeElement ?? '';
            } catch (error) {
                console.error('[pvp/move] sector contest registration pending', error);
                return finishUnavailable(503, 'Sector contest registration is still finalizing; retry.');
            }
            if (action !== 'join'
                && (session.joined?.p1 !== true || session.joined?.p2 !== true)) {
                return finish(withRejected(session, 'Waiting for both fighters to join before combat can advance.'));
            }
            // Server-authoritative turn expiry (shared/pvp-turn.ts). If the
            // ACTIVE player's clock has run out, pass their turn here — under
            // the lock we already hold — before resolving whatever this request
            // asked for. A lapsed player's own late action then lands on "no
            // longer your turn"; the opponent's action proceeds on the advanced
            // state. The client's legacy `auto: true` wait is still honoured as
            // a wait, but it cannot pre-empt or bypass this deadline.
            if (action !== 'join') {
                // `claim-afk-win` is exempt from enforcement: applying the
                // deadline here would flip the lapsed opponent's turn to the
                // CLAIMANT a beat before their own claim resolves, and the claim
                // gate below then rejects it (only valid on the opponent's
                // turn) - so an abandoned fight slipped a full round on every
                // attempt instead of resolving. The claim reads consecAutoWait
                // plus the sealed active-turn anchor directly.
                if (action !== 'claim-afk-win') {
                    try {
                        const enforced = await enforcePvpTurnDeadlineLocked(kv, key, session, Date.now(), { stampLegacy: false });
                        session = enforced.session;
                    } catch (error) {
                        console.error('[pvp/move] turn deadline enforcement failed', error);
                        return finishUnavailable(503, 'The battle clock could not be reconciled; retry.');
                    }
                }
                if (session.rankedCloseFence) {
                    return finishUnavailable(409, 'This ranked match ended as a season-close no-contest.');
                }
                if (session.status === 'done') return finishTerminal(session);
                // A request can arrive a full turn late, with the same role
                // active again. Known tokens were recovered above, under the
                // lock. Reject a new move made against an older board without
                // spending AP or recording that move. Older clients omit this.
                if (expectedRevision !== undefined && expectedRevision !== (session.stateRevision ?? 0)) {
                    return finish(withRejected(session, 'The battle advanced. Check the board and choose your action again.'));
                }
            }
            if (session.activePlayer !== role && action !== 'claim-afk-win' && action !== 'join') {
                return finish(withRejected(session, 'It is no longer your turn.'));
            }
        }
        // Opening the battle screen sends this idempotent membership handshake.
        // AFK forfeits and every reward consumer require both bits, so merely
        // creating an unsolicited session against an offline name can never pay.
        if (action === 'join') {
            async function reserveJoinPointer(desired: NonNullable<ReturnType<typeof pendingPointerForSessionRole>>) {
                try {
                    return await publishPvpPendingSessionPointer(kv, desired);
                } catch (error) {
                    if (!(error instanceof Error) || !error.message.startsWith('pvp-pending-session-conflict:')) {
                        throw error;
                    }
                    const current = await loadPvpPendingSessionPointer(kv, desired.playerName);
                    const liveRaw = current ? await kv.get<unknown>(`pvp:${current.battleId}`) : null;
                    const priorSession = current && isPvpSessionRow(liveRaw, current.battleId)
                        ? liveRaw
                        : current
                            ? await loadPvpRewardRecoverySnapshot(kv, current.battleId)
                            : null;
                    let stale = !current;
                    if (current && !priorSession) stale = !pvpPendingReservationIsFresh(current);
                    if (current && priorSession) stale = !pendingPointerMatchesSession(current, priorSession);
                    if (!stale && current && priorSession?.status === 'done') {
                        if (isCancelledUnstartedPvpDuel(priorSession)) {
                            await helpCommittedTerminal(priorSession);
                            stale = true;
                        } else if (!priorSession.winner) {
                            stale = true;
                        } else {
                            const completion = pvpRewardCompletionStatus(await kv.get<unknown>(
                                `pvp:rewarded:${current.playerName}:${current.battleId}`,
                            ));
                            if (completion === 'invalid') throw new Error('pvp-join-prior-completion-invalid');
                            stale = completion === 'completed';
                        }
                    }
                    if (!stale || !current) throw error;
                    await clearPvpPendingSessionPointer(
                        kv,
                        current.playerName,
                        current.battleId,
                        current.createdAt,
                        current.role,
                    );
                    return publishPvpPendingSessionPointer(kv, desired);
                }
            }

            if (session.joined?.[role] === true) {
                const existingPointer = pendingPointerForSessionRole(session, role);
                if (existingPointer) {
                    try {
                        await reserveJoinPointer(existingPointer);
                        await activatePvpPendingSessionPointer(
                            kv,
                            existingPointer.playerName,
                            existingPointer.battleId,
                            existingPointer.createdAt,
                            existingPointer.createRequestFingerprint,
                        );
                    } catch {
                        return finishUnavailable(409, 'Finish the pending PvP battle settlement before joining another battle.');
                    }
                }
                return finish(session);
            }
            const joined = {
                p1: session.joined?.p1 === true,
                p2: session.joined?.p2 === true,
                [role]: true,
            } as { p1: boolean; p2: boolean };
            // Seating the second fighter starts the first turn's server clock —
            // offset by the "X goes first!" countdown the browser shows, so the
            // opening fighter still gets the full PVP_TURN_SECONDS.
            const bothSeated = joined.p1 && joined.p2;
            const updated = {
                ...session,
                joined,
                ...(bothSeated && session.turnStartedAt === undefined
                    ? { turnStartedAt: Date.now() + PVP_PREFIGHT_COUNTDOWN_MS }
                    : {}),
            };
            const desiredPointer = pendingPointerForSessionRole(updated, role, 'reserving');
            let pointerCreated = false;
            let reservedPointer = desiredPointer;
            if (desiredPointer) {
                try {
                    const reservation = await reserveJoinPointer(desiredPointer);
                    pointerCreated = reservation.created;
                    reservedPointer = reservation.pointer;
                } catch (error) {
                    console.error('[pvp/move] join pending-session reservation failed', error);
                    return finishUnavailable(409, 'Finish the pending PvP battle settlement before joining another battle.');
                }
            }
            let write;
            try {
                if (reservedPointer) await requirePvpPendingSessionOwnership(kv, reservedPointer);
                write = await commitPvpSessionMutation(kv, key, session, updated, {
                    ttlSeconds: SESSION_TTL,
                });
            } catch (error) {
                if (pointerCreated && desiredPointer) {
                    await clearPvpPendingSessionPointer(
                        kv,
                        desiredPointer.playerName,
                        desiredPointer.battleId,
                        desiredPointer.createdAt,
                        desiredPointer.role,
                    );
                }
                throw error;
            }
            if (write.status === 'committed') {
                if (desiredPointer) {
                    try {
                        if (reservedPointer) await requirePvpPendingSessionOwnership(kv, reservedPointer);
                    } catch {
                        const rollback = await commitPvpSessionMutation(kv, key, write.session, session, {
                            ttlSeconds: SESSION_TTL,
                        });
                        return rollback.status === 'committed'
                            ? finishUnavailable(409, 'PvP join reservation expired before publication; retry join.')
                            : finishUnavailable(503, 'PvP join publication could not be quarantined; retry.');
                    }
                    try {
                        await activatePvpPendingSessionPointer(
                            kv,
                            desiredPointer.playerName,
                            desiredPointer.battleId,
                            desiredPointer.createdAt,
                            desiredPointer.createRequestFingerprint,
                        );
                    } catch {
                        return finishUnavailable(503, 'The battle join is published but recovery is still finalizing. Retry join.');
                    }
                }
                return finish(write.session);
            }
            const current = isPvpSessionRow(write.session, battleId) ? write.session : null;
            if (pointerCreated && desiredPointer && current?.joined?.[role] !== true) {
                await clearPvpPendingSessionPointer(
                    kv,
                    desiredPointer.playerName,
                    desiredPointer.battleId,
                    desiredPointer.createdAt,
                    desiredPointer.role,
                );
            }
            if (!current || current.rankedCloseFence) {
                return finishUnavailable(409, 'This ranked match ended as a season-close no-contest.');
            }
            if (desiredPointer && current.joined?.[role] === true) {
                try {
                    await activatePvpPendingSessionPointer(
                        kv,
                        desiredPointer.playerName,
                        desiredPointer.battleId,
                        desiredPointer.createdAt,
                        desiredPointer.createRequestFingerprint,
                    );
                } catch {
                    return finishUnavailable(503, 'The battle join is published but recovery is still finalizing. Retry join.');
                }
            }
            return current.status === 'done'
                ? finishTerminal(current)
                : finish(withRejected(current, 'The battle advanced while joining. Please retry.'));
        }
        // Annotate a soft-rejected move with a structured, response-only reason.
        // The session itself is unchanged (and NOT persisted), so this never
        // touches KV / GET / SSE — it only rides the direct move reply so the
        // client can surface why nothing happened instead of looking frozen.
        // For paths that ALSO append a shared log line, pass that same string as
        // `reason` so the client shows it exactly once (it de-dups on substring).
        let committedJutsuId: string | undefined;
        function withRejected(payload: PvpSession, reason: string): PvpSession {
            return { ...payload, rejected: { applied: false, reason, serverRound: payload.round, activePlayer: payload.activePlayer } };
        }
        // Soft-reject that ALSO records a shared log line (persisted) — e.g. out of
        // range, not enough chakra. Saves the line (spectators see it) and returns
        // the same text as the structured reason, so the client shows it once.
        async function rejectWithLog(reason: string): Promise<PvpSession> {
            const updated = { ...session, log: [...session.log, reason] };
            const write = await commitPvpSessionMutation(kv, key, session, updated, {
                ttlSeconds: SESSION_TTL,
            });
            if (write.status === 'committed') return withRejected(write.session, reason);
            const current = isPvpSessionRow(write.session, String(battleId)) ? write.session : session;
            return withRejected(current, 'The battle advanced before that action could be recorded. Please retry.');
        }

        const me = role === 'p1' ? session.p1 : session.p2;
        const opp = role === 'p1' ? session.p2 : session.p1;
        const myCooldowns = role === 'p1' ? session.cooldowns.p1 : session.cooldowns.p2;
        const myAp = role === 'p1' ? session.ap.p1 : session.ap.p2;
        const lines: string[] = [];

        // Apply Lag (costs more) and Overclock (costs less) to AP. Both are a
        // flat ±TEMPO_AP_SWING, so only PRESENCE is read — the stored percent is
        // ignored and a second stack cannot deepen the swing.
        function adjustedCost(base: number): number {
            return adjustedApCost(base, {
                lagged: activeStatuses(me, session.round).some(st => nameMatches(st.name, 'Lag')),
                overclocked: activeStatuses(me, session.round).some(st => nameMatches(st.name, 'Overclock')),
            });
        }
        function canAct(cost: number) { return myAp >= adjustedCost(cost) && session.actionsThisTurn < MAX_ACTIONS; }

        function commit(updMe: PvpFighter | null, updOpp: PvpFighter | null, apCost: number, cd?: Record<string, number>, extra?: Partial<PvpSession>, fx?: HitFxEvent[], visualFx?: RelativeVfxEvent[]): PvpSession {
            let s: PvpSession = { ...session, ...extra } as PvpSession;
            if (committedJutsuId) {
                const used = s.jutsuUsed ?? { p1: [], p2: [] };
                const castSide = role as 'p1' | 'p2';
                s = { ...s, jutsuUsed: { ...used, [castSide]: [...new Set([...used[castSide], committedJutsuId])] } };
            }
            if (updMe) s = role === 'p1' ? { ...s, p1: updMe } : { ...s, p2: updMe };
            if (updOpp) s = role === 'p1' ? { ...s, p2: updOpp } : { ...s, p1: updOpp };
            const settled = settleGroundStatusesForSession(s, session.round);
            s = settled.session;
            lines.push(...settled.lines);
            s = { ...s, ap: { ...s.ap, [role as 'p1' | 'p2']: myAp - adjustedCost(apCost) }, actionsThisTurn: s.actionsThisTurn + 1 };
            if (cd) s = { ...s, cooldowns: { ...s.cooldowns, [role as 'p1' | 'p2']: { ...myCooldowns, ...cd } } };
            if (lines.length) s = { ...s, log: [...s.log, ...lines] };
            // Map this action's floating-number events (self = the acting role,
            // opp = the other) to concrete slots + bump fxSeq so the client
            // renders the TRUE per-hit numbers once, matching the log.
            if (fx && fx.length) {
                const otherRole: 'p1' | 'p2' = role === 'p1' ? 'p2' : 'p1';
                const mapped: HitFxTarget[] = fx.map((e) => ({ target: e.who === 'self' ? (role as 'p1' | 'p2') : otherRole, amount: e.amount, kind: e.kind }));
                s = { ...s, fx: mapped, fxSeq: (session.fxSeq ?? 0) + 1 };
            }
            if (visualFx && visualFx.length) {
                const otherRole: 'p1' | 'p2' = role === 'p1' ? 'p2' : 'p1';
                const mapped: CombatVfxTarget[] = visualFx.map((e) => ({
                    target: e.who === 'self' ? (role as 'p1' | 'p2') : otherRole,
                    key: e.key,
                    anchor: e.anchor,
                    intensity: e.intensity,
                    durationMs: e.durationMs,
                    persistent: e.persistent,
                    maxParticles: e.maxParticles,
                    tiles: e.tiles,
                }));
                s = { ...s, vfx: mapped, vfxSeq: (session.vfxSeq ?? 0) + 1 };
            }
            // A real action is combat contact: it resets this player's skipped-
            // round streak and re-anchors the silence deadline, matching the
            // client countdown reset. Skip credit below is still derived from
            // this sealed timestamp rather than trusting the request's auto bit.
            const nextConsec = { ...(s.consecAutoWait ?? {}), [role as 'p1' | 'p2']: 0 };
            const actedAt = Date.now();
            s = { ...s, lastMoveAt: actedAt, turnStartedAt: actedAt, consecAutoWait: nextConsec };
            return checkWinner(s);
        }

        // Spend one charge of a consumable (thrown / item / potion) from the
        // server-sealed budget (session.itemCharges). Returns ok=false when the
        // supply is exhausted — which, for the potion, also enforces its per-fight
        // cap since that cap IS the sealed starting charge. The patch updates
        // itemCharges/itemsUsed for this role and is folded into the committed
        // session via commit's `extra`. A legacy session with no sealed budget
        // (or a melee weapon, never sealed) allows the action without tracking.
        // Consumable-authority v1 (sessions created before real-fighter items
        // were enabled) refuses every real-side spend; v2 seals a real budget
        // and spends against it like any other fighter.
        function spendItemCharge(itemId: string): { ok: boolean; patch: Partial<PvpSession> } {
            const r = role as 'p1' | 'p2';
            if (session.pvpConsumableAuthorityVersion === 1 && session.realFighters?.[r] === true) {
                return { ok: false, patch: {} };
            }
            const myCharges = session.itemCharges?.[r];
            if (!myCharges || myCharges[itemId] === undefined) return { ok: true, patch: {} };
            const remaining = myCharges[itemId];
            if (remaining <= 0) return { ok: false, patch: {} };
            const myUsed = session.itemsUsed?.[r] ?? {};
            const patch: Partial<PvpSession> = {
                itemCharges: {
                    ...(session.itemCharges ?? { p1: {}, p2: {} }),
                    [r]: { ...myCharges, [itemId]: remaining - 1 },
                },
                itemsUsed: {
                    ...(session.itemsUsed ?? { p1: {}, p2: {} }),
                    [r]: { ...myUsed, [itemId]: (myUsed[itemId] ?? 0) + 1 },
                },
            };
            return { ok: true, patch };
        }

        let result: PvpSession;

        // ── Server-owned receipt metadata ────────────────────────────────────
        // The durable action receipt used to derive its display name from the
        // request body (`itemName ?? jutsuId ?? action`), which meant a jutsu
        // persisted its raw ID as the label and a client could influence what a
        // historical record claims happened. This single object is seeded with a
        // safe default and then overwritten INSIDE each switch branch from the
        // object the server itself resolved and validated, so the receipt can
        // only ever describe what actually executed.
        const receiptAction: {
            id: string;
            name: string;
            type: string;
            category: ActionReceiptCategory;
            element?: string;
            discipline?: string;
            imageRef?: string;
        } = {
            id: String(action),
            name: DEFAULT_ACTION_LABELS[String(action)] ?? String(action),
            type: String(action),
            category: DEFAULT_ACTION_CATEGORIES[String(action)] ?? 'system',
        };

        switch (action) {
            case 'wait': {
                // The server derives an idle skip from its sealed turn anchor.
                // `auto` is presentation metadata only: a client cannot send
                // auto:true early to manufacture a forfeit streak.
                const isIdleAutoSkip = session.actionsThisTurn === 0 && idleTurnReachedClientDeadline(session);
                const prevCount = session.consecAutoWait?.[role] ?? 0;
                const nextCount = isIdleAutoSkip ? prevCount + 1 : 0;
                const consecAutoWait = { ...(session.consecAutoWait ?? {}), [role]: nextCount };
                lines.push(`${me.name} ends their turn.`);
                if (isIdleAutoSkip && nextCount >= 2) {
                    lines.push(`⚠ ${me.name} has skipped 2 rounds in a row. The opponent may claim a forfeit win.`);
                }
                result = endTurn({ ...session, log: [...session.log, ...lines], consecAutoWait });
                break;
            }

            case 'claim-afk-win': {
                if (session.joined?.p1 !== true || session.joined?.p2 !== true) {
                    return finish(withRejected(session, 'A forfeit win is unavailable until both fighters have joined the battle.'));
                }
                // Inactive player claims the win when the active player has
                // skipped 2 consecutive rounds. The crashed-tab fallback is
                // anchored to the ACTIVE turn, not global lastMoveAt: the
                // claimant's own prior action must never make a fresh opponent
                // look 90 seconds idle (or keep an absent opponent alive).
                const oppRole: 'p1' | 'p2' = role === 'p1' ? 'p2' : 'p1';
                const oppSkipCount = session.consecAutoWait?.[oppRole] ?? 0;
                if (session.activePlayer === role && oppSkipCount < 2) {
                    // Can only claim against the opponent — UNLESS they have
                    // already banked the 2 consecutive skipped rounds this claim
                    // is about. Server-side deadline enforcement runs on any
                    // read, so the turn can legitimately have come back to the
                    // claimant between the opponent's second lapse and this
                    // POST; refusing then just slipped the resolution another
                    // full round, every round.
                    return finish(withRejected(session, 'You can only claim a forfeit while it is your opponent\'s turn.'));
                }
                // Two banked skips describe turns that already lapsed. If the
                // opponent is now on a fresh turn that still has time on its
                // clock, they may have reconnected: the streak alone must not
                // forfeit a player who is back before they can act. The claim
                // stands again once this turn lapses too.
                const claimTurnAnchor = Number(session.turnStartedAt ?? session.lastMoveAt ?? session.createdAt);
                const freshTurn = Number.isFinite(claimTurnAnchor) && Date.now() < claimTurnAnchor + PVP_TURN_MS;
                if (session.activePlayer === oppRole && oppSkipCount >= 2 && freshTurn) {
                    // Not logged: the waiting client re-fires this claim on every
                    // poll until the turn lapses, which would flood the log.
                    return finish(withRejected(session, `Forfeit claim rejected: ${opp.name} is on a fresh turn. It can be claimed if that turn runs out too.`));
                }
                const AFK_FALLBACK_MS = 90_000;
                const activeTurnStartedAt = Number(session.turnStartedAt ?? session.lastMoveAt ?? session.createdAt);
                const elapsed = Date.now() - activeTurnStartedAt;
                const timedOut = elapsed >= AFK_FALLBACK_MS;
                if (oppSkipCount < 2 && !timedOut) {
                    const remaining = Math.max(0, Math.ceil((AFK_FALLBACK_MS - elapsed) / 1000));
                    const claimMsg = `${me.name}'s AFK claim rejected: the opponent has skipped ${oppSkipCount}/2 rounds (or ${remaining}s of inactivity remain).`;
                    return finish(withRejected({ ...session, log: [...session.log, claimMsg] }, claimMsg));
                }
                const reason = oppSkipCount >= 2 ? `skipped 2 rounds` : `inactive for ${Math.floor(elapsed / 1000)}s`;
                lines.push(`${opp.name} forfeits (${reason}). ${me.name} wins by default.`);
                result = {
                    ...session,
                    status: 'done',
                    winner: role,
                    log: [...session.log, ...lines],
                    lastMoveAt: Date.now(),
                };
                break;
            }

            case 'move': {
                if (tile === undefined || !canAct(30)) return finish(withRejected(session, 'Move blocked: out of AP/actions this turn, or no tile selected.'));
                if (!hexNeighbors(me.pos).includes(tile) || tile === opp.pos || tileBlocked(tile, session.round, me, opp)) return finish(withRejected(session, 'Move blocked: choose an adjacent open tile.'));
                lines.push(`${me.name} moves.`);
                result = commit({ ...me, pos: tile }, null, 30);
                break;
            }

            case 'basicAttack': {
                if (!canAct(40)) return finish(withRejected(session, 'Basic attack blocked: out of AP or actions this turn.'));
                if (distance(me.pos, opp.pos) > 1) {
                    return finish(await rejectWithLog(`${me.name}: too far for basic attack. Move closer.`));
                }
                if (me.stamina < 10) {
                    return finish(await rejectWithLog(`${me.name}: not enough stamina.`));
                }
                const specialty = (me.character.specialty as string) ?? 'Ninjutsu';
                const basicJutsu: Jutsu = { id: 'basic-attack', name: 'Basic Attack', type: specialty, effectPower: 10, ap: 40, range: 1, tags: [] };
                lines.push(`${me.name} uses Basic Attack:`);
                const atk = applyJutsu(me, opp, basicJutsu, 1, biome, session.round);
                lines.push(...atk.lines);
                const basicIntensity = intensityFromHit(atk.fx, atk.self, atk.opponent, atk.opponent.hp <= 0);
                const basicKey: CombatVfxKey = basicIntensity === 'finisher' ? 'ko' : basicIntensity === 'heavy' ? 'heavy' : 'impact';
                result = commit(
                    { ...atk.self, stamina: Math.max(0, atk.self.stamina - 10) },
                    atk.opponent,
                    40,
                    undefined,
                    undefined,
                    atk.fx,
                    [vfxEvent('opp', basicKey, 'target', basicIntensity), ...reactionVfx(opp, atk.opponent, atk.fx)],
                );
                break;
            }

            case 'basicHeal': {
                if (!canAct(60) || (myCooldowns.basicHeal ?? 0) > 0 || me.chakra < 10) return finish(withRejected(session, 'Basic Heal isn\'t ready: out of AP/chakra, or on cooldown.'));
                const healAmt = Math.min(Math.max(0, me.maxHp - me.hp), Math.max(1, Math.floor(me.maxHp * 0.1)));
                const healFx: HitFxEvent[] = [{ who: 'self', amount: healAmt, kind: 'heal' }];
                lines.push(`${me.name} uses Basic Heal, restoring ${healAmt} HP.`);
                result = commit(
                    { ...me, hp: Math.min(me.maxHp, me.hp + healAmt), chakra: Math.max(0, me.chakra - 10) },
                    null,
                    60,
                    { basicHeal: 5 },
                    undefined,
                    healFx,
                    [vfxEvent('self', 'heal', 'caster')],
                );
                break;
            }

            case 'clear': {
                if (!canAct(60) || (myCooldowns.clear ?? 0) > 0) return finish(withRejected(session, 'Clear isn\'t ready: out of AP/actions, or on cooldown.'));
                if (distance(me.pos, opp.pos) > BASIC_CLEAR_RANGE) return finish(withRejected(session, `Clear is out of range (R${BASIC_CLEAR_RANGE}).`));
                if (hasStatus(opp, 'Clear Prevent', session.round)) {
                    lines.push(`${opp.name}'s Clear Prevent blocks the clear.`);
                    result = commit(null, null, 60, { clear: 10 }, undefined, undefined, [vfxEvent('opp', 'shield', 'target', 'minor')]);
                } else {
                    const cleared = removeActiveCombatStatusesByKind(opp.statuses, 'positive', session.round);
                    const removed = cleared.removed.map(s => s.name);
                    lines.push(`Clear: removed ${removed.length ? removed.join(', ') : 'no positive effects'} from ${opp.name}${opp.shield > 0 ? ' and broke their shield' : ''}.${groundStatusRemovalNote(opp.statuses, 'positive')}`);
                    result = commit(null, { ...opp, shield: 0, statuses: cleared.statuses }, 60, { clear: 10 }, undefined, undefined, [vfxEvent('opp', 'cleanse', 'target')]);
                }
                break;
            }

            case 'cleanse': {
                if (!canAct(60) || (myCooldowns.cleanse ?? 0) > 0) return finish(withRejected(session, 'Cleanse isn\'t ready: out of AP/actions, or on cooldown.'));
                if (hasStatus(me, 'Cleanse Prevent', session.round)) {
                    lines.push(`${me.name}'s Cleanse Prevent blocks the cleanse.`);
                    result = commit(null, null, 60, { cleanse: 10 }, undefined, undefined, [vfxEvent('self', 'seal', 'caster', 'minor')]);
                } else {
                    // Pending debuffs too: a Wound or Drain cast earlier this round is gone
                    // before it ever ticks (removeCombatStatusesByKind).
                    const cleansed = removeCombatStatusesByKind(me.statuses, 'negative');
                    const removed = cleansed.removed.map(s => s.name);
                    lines.push(`Cleanse: removed ${removed.length ? removed.join(', ') : 'no negative effects'} from ${me.name}.${groundStatusRemovalNote(me.statuses, 'negative')}`);
                    result = commit({ ...me, statuses: cleansed.statuses }, null, 60, { cleanse: 10 }, undefined, undefined, [vfxEvent('self', 'cleanse', 'caster')]);
                }
                break;
            }

            case 'jutsu': {
                if (!jutsuId) { await kv.delIfEqual(lockKey, lockToken).catch(() => undefined); return res.status(400).json({ error: 'Missing jutsuId' }); }
                const jutsuList = (me.character.jutsu as Jutsu[] | undefined) ?? [];
                const jutsu = jutsuList.find(j => j.id === jutsuId);
                if (!jutsu) {
                    return finish(await rejectWithLog(`${me.name}: selected jutsu is not available in this PvP session. Reopen the duel or re-equip your loadout.`));
                }
                // Receipt metadata from the SERVER's resolved jutsu (sanitized by
                // session.ts at fight-create), not the request body. No imageRef:
                // the sealed PvP loadout carries NO art field at all, which is
                // exactly why a receipt can never end up holding a base64 blob.
                // The client renders an element/category glyph instead.
                receiptAction.id = String(jutsu.id ?? jutsuId);
                receiptAction.name = String(jutsu.name ?? jutsuId);
                receiptAction.category = 'jutsu';
                receiptAction.element = jutsu.element ? String(jutsu.element) : undefined;
                receiptAction.discipline = jutsu.type ? String(jutsu.type) : undefined;
                // jutsuIsSane re-validation removed — the jutsu comes from the
                // session's loadout list, which session.ts already sanitized at
                // fight-create time and is immutable afterwards. No code path
                // mutates the loadout mid-fight, so per-move re-validation was
                // pure overhead (~2-5ms in big loadouts).
                const plan = resolveJutsuActionPlan({
                    jutsu,
                    casterPos: me.pos,
                    opponentPos: opp.pos,
                    casterChakra: me.chakra,
                    casterStamina: me.stamina,
                    casterStatuses: me.statuses,
                    round: session.round,
                    availableAp: myAp,
                    actionsThisTurn: session.actionsThisTurn,
                    cooldownRemaining: myCooldowns[jutsuId] ?? 0,
                    tile,
                    board: {
                        width: GRID_W,
                        height: GRID_H,
                        unavailableTiles: new Set([opp.pos, ...barrierTiles(session.round, me, opp)]),
                    },
                });
                if (!plan.accepted) {
                    switch (plan.rejection) {
                        case 'cannot-act':
                            return finish(withRejected(session, `Not enough AP or actions left for ${jutsu.name}.`));
                        case 'on-cooldown':
                            return finish(withRejected(session, `${jutsu.name} is on cooldown (${myCooldowns[jutsuId]} turn(s) left).`));
                        case 'elementally-sealed':
                            return finish(await rejectWithLog(`${me.name} is Elementally Sealed and cannot use ${jutsu.name} (${jutsu.element}).`));
                        case 'no-chakra':
                            return finish(await rejectWithLog(`${me.name}: not enough chakra for ${jutsu.name} (need ${jutsu.chakraCost ?? 0}).`));
                        case 'no-stamina':
                            return finish(await rejectWithLog(`${me.name}: not enough stamina for ${jutsu.name} (need ${jutsu.staminaCost ?? 0}).`));
                        case 'target-tile-required':
                            return finish(await rejectWithLog(`${me.name}: ${jutsu.name} needs a ground tile target.`));
                        case 'out-of-range':
                            return finish(await rejectWithLog(`${jutsu.name} is out of range (need ≤${Math.max(0, Number(jutsu.range) || 0)}, distance ${Math.round(distance(me.pos, opp.pos))}).`));
                        case 'invalid-move-target':
                            return finish(await rejectWithLog(`${me.name}: the ${jutsu.name} destination is out of range or occupied.`));
                        case 'invalid-ground-target':
                            return finish(await rejectWithLog(`${me.name}: the ${jutsu.name} target tile is out of range or occupied.`));
                        case 'ground-effect-needs-supported-tag':
                            return finish(await rejectWithLog(`${me.name}: ${jutsu.name} needs Decrease Damage Given, Recoil, or Poison for its ground effect, or a buff tile tag at 40 AP.`));
                        case 'self-ground-effect-40-ap-only':
                            return finish(await rejectWithLog(`${me.name}: ${jutsu.name} can only make a buff tile as a 40 AP jutsu.`));
                    }
                }

                const apCost = plan.apCost;
                const jChakraCost = plan.chakraCost;
                const jStaminaCost = plan.staminaCost;
                committedJutsuId = jutsu.id;

                // combatResourcesV2: Poison feeds on exertion — spending chakra/stamina
                // to cast deals HP damage scaled by the spend + the caster's active
                // Poison. Computed once, folded into every cost-deduction branch below
                // via paySpendPoison. 0 when the flag is off / not poisoned / free jutsu.
                const poisonSpendDmg = poisonSpendDamage(me, jChakraCost + jStaminaCost, session.round);
                const spendPoisonVfx: RelativeVfxEvent[] = [];
                const paySpendPoison = <T extends { name: string; hp: number }>(self: T): T => {
                    if (poisonSpendDmg <= 0) return self;
                    lines.push(`${self.name} loses ${poisonSpendDmg} HP to Poison for spending resources on jutsu.`);
                    spendPoisonVfx.push(vfxEvent('self', 'poisonCloud', 'caster', 'minor'));
                    return { ...self, hp: Math.max(0, self.hp - poisonSpendDmg) };
                };

                const tags = jutsu.tags ?? [];
                const moveTag = plan.move;
                const pureMoveJutsu = plan.pureMove;
                const groundTarget = plan.groundTarget;
                const jutsuMethod = plan.method;

                // Append the jutsu's flavor line (from the catalog) after the cast
                // header so PvP players see the same battle-log flavor as PvE.
                // Purely cosmetic — no effect on damage/AP/targeting/cooldowns.
                // castHeaderLine owns the %user/%target substitution so a SELF
                // cast resolves %target to its CASTER, not the enemy.
                lines.push(castHeaderLine(jutsu, me.name, opp.name, me.character));
                // Weather keys off the jutsu's weather affinity: bloodline jutsu
                // set an explicit weatherElement (base element, or "None" for no
                // interaction); others fall back to their own element. Mirrors the
                // client's weatherElementOf (lib/elements.ts).
                const jWMult = weatherMultiplier(jutsu.weatherElement ?? jutsu.element, weatherPositiveElement, weatherNegativeElement);
                const cd = plan.cooldown > 0 ? { [jutsuId]: plan.cooldown } : undefined;
                // A 40-AP buff tile: lay it on the selected hex (the landing hex
                // when the jutsu dashes). commit() settles occupancy, so whoever
                // stands on it gains the buff at once.
                const layOccupantTile = (paidSelf: PvpFighter, tile: number): PvpSession => {
                    const tileEffect: PvpGroundEffect = {
                        ...createCanonicalGroundEffect({
                            id: `${jutsu.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            owner: role,
                            name: jutsu.name,
                            plan,
                            bloodlineRank: jutsu.bloodlineRank,
                        }),
                        activeRound: session.round + 1,
                    };
                    lines.push(`${jutsu.name} turns hex ${tile} into a buff tile for 2 rounds.`,
                        ...buffTileBlockedLines([paidSelf, opp], tileEffect, session.round));
                    return commit(
                        paidSelf,
                        null,
                        apCost,
                        cd,
                        { groundEffects: [...(session.groundEffects ?? []), tileEffect] },
                        undefined,
                        [
                            vfxForJutsu(jutsu, paidSelf, opp, undefined, { ground: true, tiles: tileEffect.tiles, persistent: true, who: 'self' }),
                            ...spendPoisonVfx,
                        ],
                    );
                };

                // Ground-target and movement jutsus: choose an open tile in range.
                // AOE_CIRCLE resolves from the chosen tile and only hits if the opponent
                // is in the surrounding ring. Pure Move jutsus just relocate the user.
                if (moveTag && plan.targetTile !== undefined) {
                    const destTile = plan.targetTile;
                    const movedSelf = paySpendPoison({ ...me, pos: destTile, chakra: Math.max(0, me.chakra - jChakraCost), stamina: Math.max(0, me.stamina - jStaminaCost) });
                    // Same 1-based label the grid shows ("Tile 56"), not the 0-based index.
                    lines.push(`${me.name} dashes to Tile ${destTile + 1}.`);
                    if (plan.createsGroundEffect && plan.groundKind === 'occupant') {
                        result = layOccupantTile(movedSelf, destTile);
                        break;
                    }
                    if (plan.createsGroundEffect) {
                        // Dash in, then erupt a spiral ground nova centred on the
                        // landing tile. If the target still has a turn this round,
                        // apply the cast pulse now; otherwise its first pulse lands
                        // at next-turn handoff. Either phase affects two target turns.
                        let groundEffect: PvpGroundEffect = {
                            ...createCanonicalGroundEffect({
                                id: `${jutsu.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                owner: role,
                                name: jutsu.name,
                                plan,
                                bloodlineRank: jutsu.bloodlineRank,
                            }),
                            activeRound: session.round + 1,
                        };
                        lines.push(`${jutsu.name} erupts in a spiral, blanketing ${groundEffect.tiles.length} hexes for 2 rounds.`);
                        // A damaging field hits once on cast, whoever's turn it is.
                        // The pulse reads the post-hit fighter: Push can leave the zone.
                        const spiralHit = plan.hitsOpponent && movedSelf.hp > 0 ? groundFieldOpeningHit(jutsu) : null;
                        const spiralStrike = spiralHit ? applyJutsu(movedSelf, opp, spiralHit, jWMult, biome, session.round) : null;
                        if (spiralStrike) lines.push(`${jutsu.name} catches ${opp.name}!`, ...spiralStrike.lines);
                        const spiralSelf = spiralStrike?.self ?? movedSelf;
                        const spiralTarget = spiralStrike?.opponent ?? opp;
                        const spiralGround = role === roundOpenerFor(session) && spiralTarget.hp > 0
                            ? applyGroundEffectToFighter(spiralTarget, groundEffect, session.round, true)
                            : null;
                        groundEffect = {
                            ...groundEffect,
                            castPulseConsumed: spiralGround !== null && groundEffect.tiles.includes(spiralTarget.pos),
                        };
                        if (spiralGround) lines.push(...spiralGround.lines);
                        result = commit(
                            spiralSelf,
                            spiralGround?.fighter ?? spiralStrike?.opponent ?? null,
                            apCost,
                            cd,
                            { groundEffects: [...(session.groundEffects ?? []), groundEffect] },
                            spiralStrike?.fx,
                            [
                                vfxForJutsu(jutsu, spiralSelf, spiralGround?.fighter ?? spiralTarget, spiralStrike?.fx, { area: true, tiles: groundEffect.tiles, persistent: true, ko: spiralTarget.hp <= 0, who: 'opp' }),
                                ...(spiralStrike ? reactionVfx(opp, spiralStrike.opponent, spiralStrike.fx) : []),
                                ...spendPoisonVfx,
                            ],
                        );
                        break;
                    }
                    if (jutsuMethod === 'AOE_CIRCLE' && plan.hitsOpponent) {
                        // Strip Move tag so applyJutsu treats this as a pure damage/effect jutsu
                        const damageJutsu = { ...jutsu, tags: tags.filter(t => normalizeTagName(t.name) !== 'Move') };
                        const jr = applyJutsu(movedSelf, opp, damageJutsu, jWMult, biome, session.round);
                        lines.push(`Ring impact catches ${opp.name}!`);
                        lines.push(...jr.lines);
                        result = commit(
                            jr.self,
                            jr.opponent,
                            apCost,
                            cd,
                            undefined,
                            jr.fx,
                            [
                                vfxForJutsu(damageJutsu, jr.self, jr.opponent, jr.fx, { area: true, tiles: plan.footprint, ko: jr.opponent.hp <= 0, who: 'opp' }),
                                ...reactionVfx(opp, jr.opponent, jr.fx),
                                ...spendPoisonVfx,
                            ],
                        );
                    } else if (jutsuMethod === 'AOE_CIRCLE') {
                        lines.push(`${opp.name} is outside the impact area.`);
                        result = commit(
                            movedSelf,
                            null,
                            apCost,
                            cd,
                            undefined,
                            undefined,
                            [
                                vfxForJutsu(jutsu, movedSelf, opp, undefined, { area: true, tiles: plan.footprint, who: 'opp' }),
                                ...spendPoisonVfx,
                            ],
                        );
                    } else {
                        const secondaryTags = tags.filter(t => {
                            const tagName = normalizeTagName(t.name);
                            return tagName !== 'Move'
                                && tagName !== 'Pierce'
                                && !REQUIRES_DAMAGE_TAGS.has(tagName);
                        });
                        const movementVfx = pureMoveJutsu
                            ? (spendPoisonVfx.length ? spendPoisonVfx : undefined)
                            : [
                                vfxForJutsu(jutsu, movedSelf, opp, undefined, { tiles: [destTile], who: 'self' }),
                                ...spendPoisonVfx,
                            ];
                        if (secondaryTags.length) {
                            // SINGLE movement has no impact footprint, but its
                            // authored secondary utility still resolves. Force
                            // zero direct damage: this branch owns relocation +
                            // tags; AOE_CIRCLE above exclusively owns dash impact.
                            const secondaryJutsu: Jutsu = {
                                ...jutsu,
                                effectPower: 0,
                                tags: secondaryTags,
                            };
                            const jr = applyJutsu(movedSelf, opp, secondaryJutsu, jWMult, biome, session.round, 0);
                            lines.push(...jr.lines);
                            result = commit(
                                jr.self,
                                jr.opponent,
                                apCost,
                                cd,
                                undefined,
                                jr.fx,
                                movementVfx,
                            );
                        } else {
                            result = commit(
                                movedSelf,
                                null,
                                apCost,
                                cd,
                                undefined,
                                undefined,
                                movementVfx,
                            );
                        }
                    }
                    break;
                }

                if (groundTarget && plan.targetTile !== undefined) {
                    if (plan.createsGroundEffect && plan.groundKind === 'occupant') {
                        result = layOccupantTile(
                            paySpendPoison({ ...me, chakra: Math.max(0, me.chakra - jChakraCost), stamina: Math.max(0, me.stamina - jStaminaCost) }),
                            plan.targetTile,
                        );
                        break;
                    }
                    if (plan.createsGroundEffect) {
                        let groundEffect: PvpGroundEffect = {
                            ...createCanonicalGroundEffect({
                                id: `${jutsu.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                owner: role,
                                name: jutsu.name,
                                plan,
                                bloodlineRank: jutsu.bloodlineRank,
                            }),
                            activeRound: session.round + 1,
                        };
                        const paidSelf = paySpendPoison({ ...me, chakra: Math.max(0, me.chakra - jChakraCost), stamina: Math.max(0, me.stamina - jStaminaCost) });
                        lines.push(`${jutsu.name} creates a ground effect for 2 rounds.`);
                        // Same order as the spiral branch above: opening hit, then pulse.
                        const fieldHit = plan.hitsOpponent && paidSelf.hp > 0 ? groundFieldOpeningHit(jutsu) : null;
                        const fieldStrike = fieldHit ? applyJutsu(paidSelf, opp, fieldHit, jWMult, biome, session.round) : null;
                        if (fieldStrike) lines.push(`${jutsu.name} catches ${opp.name}!`, ...fieldStrike.lines);
                        const fieldSelf = fieldStrike?.self ?? paidSelf;
                        const fieldTarget = fieldStrike?.opponent ?? opp;
                        const instantGround = role === roundOpenerFor(session) && fieldTarget.hp > 0
                            ? applyGroundEffectToFighter(fieldTarget, groundEffect, session.round, true)
                            : null;
                        groundEffect = {
                            ...groundEffect,
                            castPulseConsumed: instantGround !== null && groundEffect.tiles.includes(fieldTarget.pos),
                        };
                        if (instantGround) lines.push(...instantGround.lines);
                        result = commit(
                            fieldSelf,
                            instantGround?.fighter ?? fieldStrike?.opponent ?? null,
                            apCost,
                            cd,
                            { groundEffects: [...(session.groundEffects ?? []), groundEffect] },
                            fieldStrike?.fx,
                            [
                                vfxForJutsu(jutsu, fieldSelf, instantGround?.fighter ?? fieldTarget, fieldStrike?.fx, { ground: true, tiles: plan.footprint, persistent: true, ko: fieldTarget.hp <= 0, who: 'opp' }),
                                ...(fieldStrike ? reactionVfx(opp, fieldStrike.opponent, fieldStrike.fx) : []),
                                ...spendPoisonVfx,
                            ],
                        );
                        break;
                    }
                    const catchesOpponent = jutsuMethod === 'AOE_CIRCLE' && plan.hitsOpponent;
                    const paidSelf = paySpendPoison({ ...me, chakra: Math.max(0, me.chakra - jChakraCost), stamina: Math.max(0, me.stamina - jStaminaCost) });
                    if (catchesOpponent) {
                        const jr = applyJutsu(paidSelf, opp, jutsu, jWMult, biome, session.round);
                        lines.push(`Area burst catches ${opp.name}!`);
                        lines.push(...jr.lines);
                        result = commit(
                            jr.self,
                            jr.opponent,
                            apCost,
                            cd,
                            undefined,
                            jr.fx,
                            [
                                vfxForJutsu(jutsu, jr.self, jr.opponent, jr.fx, { area: true, tiles: plan.footprint, ko: jr.opponent.hp <= 0, who: 'opp' }),
                                ...reactionVfx(opp, jr.opponent, jr.fx),
                                ...spendPoisonVfx,
                            ],
                        );
                    } else {
                        lines.push(`${opp.name} is outside the impact area.`);
                        result = commit(
                            paidSelf,
                            null,
                            apCost,
                            cd,
                            undefined,
                            undefined,
                            [
                                vfxForJutsu(jutsu, paidSelf, opp, undefined, { area: jutsuMethod === 'AOE_CIRCLE', tiles: plan.footprint, who: 'opp' }),
                                ...spendPoisonVfx,
                            ],
                        );
                    }
                    break;
                }

                const jr = applyJutsu(me, opp, jutsu, jWMult, biome, session.round);
                const jUpdatedSelf = paySpendPoison({
                    ...jr.self,
                    chakra: Math.max(0, jr.self.chakra - jChakraCost),
                    stamina: Math.max(0, jr.self.stamina - jStaminaCost),
                });
                lines.push(...jr.lines);
                result = commit(
                    jUpdatedSelf,
                    jr.opponent,
                    apCost,
                    cd,
                    undefined,
                    jr.fx,
                    [
                        vfxForJutsu(jutsu, jUpdatedSelf, jr.opponent, jr.fx, { ko: jr.opponent.hp <= 0 }),
                        ...reactionVfx(opp, jr.opponent, jr.fx),
                        ...spendPoisonVfx,
                    ],
                );
                break;
            }

            case 'weapon': {
                const serverItem = equippedPvpItem(me, itemId, itemName);
                if (!serverItem || !['hand', 'thrown'].includes(normalizeEquipmentSlot(serverItem.slot))) {
                    await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
                    return res.status(400).json({ error: 'Weapon is not equipped for this fighter' });
                }
                // Receipt metadata from the SERVER's equipped item, not the
                // client's itemName (which equippedPvpItem only uses to look up).
                receiptAction.id = String(serverItem.id ?? 'weapon');
                receiptAction.name = String(serverItem.name ?? 'Weapon Attack');
                receiptAction.category = 'weapon';
                receiptAction.element = serverItem.weaponElement ? String(serverItem.weaponElement) : undefined;
                const wSlot = normalizeEquipmentSlot(serverItem.slot);
                const weapRange = serverItem.weaponRange ?? (wSlot === 'thrown' ? 4 : 1);
                const wApCost = serverItem.apCost ?? 40;
                if (!canAct(wApCost)) return finish(withRejected(session, `Not enough AP or actions left for ${serverItem.name ?? 'that weapon'}.`));
                if (distance(me.pos, opp.pos) > weapRange) {
                    return finish(await rejectWithLog(`${me.name}: ${itemName ?? 'Weapon'} is out of range (need ≤${weapRange}).`));
                }
                // Cooldown enforcement — both thrown weapons AND named melee (hand)
                // weapons cool down between uses server-side. The case above already
                // guarantees wSlot ∈ {hand, thrown}. Catalog weapons set weaponCooldown
                // explicitly (CD 5); forged "named weapons", forged hand-slot gauntlets,
                // and older admin weapons can omit it — so a missing cooldown falls back
                // to the standard 5 rounds (covers weapons already crafted into saves)
                // rather than 0, which let them strike every turn (the spam vector). An
                // explicit 0 is honoured (?? only fills null/undefined). Keep the default
                // in sync with PvE (shinobij.client Arena.tsx). Keyed by item id (falls
                // back to name) and ticked by tickCooldowns exactly like jutsu cooldowns.
                // 'weapon:' prefixed so a weapon id can never collide with a jutsu id
                // (jutsu cooldowns share this same session.cooldowns.p1/p2 map, keyed
                // raw by jutsu.id) or with an 'item:'-prefixed combat item — mirror any
                // change here in PvpBattleScreen.tsx / pvp-action-affordability.ts.
                const wCdKey = `weapon:${serverItem.id ?? serverItem.name ?? 'weapon'}`;
                const wCdTurns = Math.max(0, Math.floor(Number(serverItem.weaponCooldown ?? 5)));
                if (wCdTurns > 0 && (myCooldowns[wCdKey] ?? 0) > 0) {
                    return finish(withRejected(session, `${serverItem.name ?? 'That weapon'} is on cooldown (${myCooldowns[wCdKey]} turn(s) left).`));
                }
                // Thrown weapons are spent from inventory on each throw; melee
                // (hand) weapons are reusable and never sealed.
                let wChargePatch: Partial<PvpSession> = {};
                if (wSlot === 'thrown') {
                    const wSpend = spendItemCharge(serverItem.id ?? '');
                    if (!wSpend.ok) return finish(await rejectWithLog(`${me.name}: out of ${serverItem.name ?? 'that weapon'}.`));
                    wChargePatch = wSpend.patch;
                }
                const wTags: JutsuTag[] = [...(serverItem.weaponTags ?? [])];
                if (serverItem.weaponEffect && !wTags.find(t => t.name === serverItem.weaponEffect)) {
                    wTags.push({ name: serverItem.weaponEffect, percent: serverItem.weaponEffectValue ?? 0 });
                }
                const weaponJutsu: Jutsu = {
                    id: 'weapon',
                    name: serverItem.name ?? 'Weapon Attack',
                    type: 'Bukijutsu',
                    // A weapon attack deals damage from its weaponEp — it is NOT a
                    // zero-damage utility. Hand weapons omit apCost, so wApCost
                    // defaults to 40; without this flag the synthesized jutsu (id
                    // 'weapon', ap 40) would trip the legacy 40-AP utility rule
                    // (isZeroDamageFortyApJutsu) and deal ZERO base damage in PvP.
                    // PvE is already exempt (its weapon synth uses an 'item-' id).
                    isUtility: false,
                    weaponSwing: true,
                    namedWeaponSwing: isForgedNamedWeaponId(serverItem.id),
                    catalogWeaponFlat: catalogWeaponFlatTags(serverItem.id, serverItem),
                    effectPower: serverItem.weaponEp ?? 15,
                    ap: wApCost,
                    range: weapRange,
                    // Elemental-weapon gate: this swing rides the wielder's bloodline
                    // damage multiplier ONLY when the weapon's element is one the
                    // wielder has awakened. No element (every base weapon today) → no
                    // boost. An elemental shard/core stamps serverItem.weaponElement.
                    suppressBloodline: !characterOwnsElement(me.character, serverItem.weaponElement),
                    tags: wTags,
                };
                lines.push(`${me.name} uses ${weaponJutsu.name}:`);
                const wWMult = weatherMultiplier(serverItem.weaponElement, weatherPositiveElement, weatherNegativeElement);
                const wr = applyJutsu(me, opp, weaponJutsu, wWMult, biome, session.round);
                lines.push(...wr.lines);
                const wCd = wCdTurns > 0 ? { [wCdKey]: wCdTurns } : undefined;
                const wIntensity = intensityFromHit(wr.fx, wr.self, wr.opponent, wr.opponent.hp <= 0);
                const namedWeapon = wSlot === 'hand' && (Boolean(serverItem.weaponEffect) || (serverItem.weaponTags?.length ?? 0) > 0);
                const wVisualKey: CombatVfxKey =
                    wIntensity === 'finisher' ? 'ko' :
                    wSlot === 'thrown' ? 'throwable' :
                    namedWeapon ? 'namedWeapon' :
                    wIntensity === 'heavy' ? 'heavy' :
                    'weapon';
                const wEffectVfx = wIntensity === 'finisher' ? [] : vfxForTagEffect(wTags, 'minor');
                result = commit(
                    wr.self,
                    wr.opponent,
                    wApCost,
                    wCd,
                    wChargePatch,
                    wr.fx,
                    [
                        vfxEvent('opp', wVisualKey, 'target', wIntensity),
                        ...wEffectVfx,
                        ...reactionVfx(opp, wr.opponent, wr.fx),
                    ],
                );
                break;
            }

            case 'item': {
                const serverItem = equippedPvpItem(me, itemId, itemName);
                if (!serverItem || ['hand', 'thrown'].includes(normalizeEquipmentSlot(serverItem.slot))) {
                    await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
                    return res.status(400).json({ error: 'Item is not equipped for this fighter' });
                }
                // Receipt metadata from the SERVER's equipped item (see weapon).
                receiptAction.id = String(serverItem.id ?? 'item');
                receiptAction.name = String(serverItem.name ?? 'Item');
                receiptAction.category = 'item';
                receiptAction.element = serverItem.weaponElement ? String(serverItem.weaponElement) : undefined;
                const iApCost = serverItem.apCost ?? 35;
                if (!canAct(iApCost)) return finish(withRejected(session, `Not enough AP or actions left for ${serverItem.name ?? 'that item'}.`));
                // Cooldown enforcement — combat items (pills / smoke bomb) honour
                // their catalog weaponCooldown so they can't be spammed every turn
                // (the server previously ignored it). Restore-only potions carry no
                // weaponCooldown → iCdTurns 0 → unaffected (they keep the separate
                // 2/fight charge cap). Checked before spending a charge.
                // 'item:' prefixed — see the matching note on wCdKey above.
                const iCdKey = `item:${serverItem.id ?? serverItem.name ?? 'item'}`;
                const iCdTurns = Math.max(0, Math.floor(Number(serverItem.weaponCooldown ?? 0)));
                if (iCdTurns > 0 && (myCooldowns[iCdKey] ?? 0) > 0) {
                    return finish(withRejected(session, `${serverItem.name ?? 'That item'} is on cooldown (${myCooldowns[iCdKey]} turn(s) left).`));
                }
                const iCd = iCdTurns > 0 ? { [iCdKey]: iCdTurns } : undefined;
                // Spend from the sealed supply (the potion's 2/fight cap is the
                // sealed starting charge, so this also enforces it).
                const iSpend = spendItemCharge(serverItem.id ?? '');
                if (!iSpend.ok) return finish(await rejectWithLog(`${me.name}: out of ${serverItem.name ?? 'that item'}.`));
                // Restore-only potions (Rejuvenation Potion): refill chakra/stamina
                // directly and skip the jutsu synth so they never heal HP via the
                // default Heal tag.
                const iRestoreCk = Math.max(0, Number(serverItem.restoreChakra) || 0);
                const iRestoreSt = Math.max(0, Number(serverItem.restoreStamina) || 0);
                if ((iRestoreCk > 0 || iRestoreSt > 0) && !serverItem.weaponEffect && !serverItem.weaponTags?.length) {
                    const restoredMe: PvpFighter = {
                        ...me,
                        chakra: Math.min(me.maxChakra, me.chakra + iRestoreCk),
                        stamina: Math.min(me.maxStamina, me.stamina + iRestoreSt),
                    };
                    lines.push(`${me.name} uses ${serverItem.name ?? 'Potion'}: restores ${restoredMe.chakra - me.chakra} chakra and ${restoredMe.stamina - me.stamina} stamina.`);
                    result = commit(restoredMe, null, iApCost, iCd, iSpend.patch, undefined, [vfxEvent('self', 'buff', 'caster')]);
                    break;
                }
                // The ranked neutral combat kit is pure utility. Resolve its
                // advertised percentages directly rather than feeding them
                // through jutsu mastery and the generic soft-capped tag pools.
                // The source also lets the damage resolver keep Pierce exempt.
                if (serverItem.id === 'item-attack-pill' || serverItem.id === 'item-defense-pill' || serverItem.id === 'item-smoke-bomb') {
                    const id = serverItem.id;
                    const pct = id === 'item-smoke-bomb' ? 100 : 15;
                    // Like every other tag, the effect starts next round. Round
                    // ticks age both fighters together, so a next-round status
                    // covers the same whole rounds whichever seat used it; an
                    // instant status covered one opponent turn fewer for the
                    // round closer than for the opener.
                    const activeRound = session.round + 1;
                    const status: PvpStatus = id === 'item-attack-pill'
                        ? { name: 'Increase Damage Given', source: id, rounds: 2, percent: pct, kind: 'positive', activeRound }
                        : id === 'item-defense-pill'
                            ? { name: 'Decrease Damage Taken', source: id, rounds: 2, percent: pct, kind: 'positive', activeRound }
                            : { name: 'Decrease Damage Given', source: id, rounds: 1, percent: pct, kind: 'negative', activeRound };
                    const affectedMe = addStatus(me, status, session.round);
                    const affectedOpp = id === 'item-smoke-bomb' ? addStatus(opp, status, session.round) : opp;
                    lines.push(`${me.name} uses ${serverItem.name ?? 'Item'}: ${id === 'item-smoke-bomb'
                        ? 'next round, both fighters deal 0 direct-hit damage.'
                        : id === 'item-attack-pill'
                            ? 'deals 15% more damage for 2 rounds, starting next round.'
                            : 'takes 15% less direct-hit damage for 2 rounds, starting next round.'}`);
                    result = commit(
                        affectedMe, affectedOpp, iApCost, iCd, iSpend.patch, undefined,
                        id === 'item-smoke-bomb'
                            ? [vfxEvent('opp', 'debuff', 'target'), vfxEvent('self', 'debuff', 'caster', 'minor')]
                            : [vfxEvent('self', 'buff', 'caster')],
                    );
                    break;
                }
                const iTags: JutsuTag[] = serverItem.weaponTags?.length
                    ? serverItem.weaponTags
                    : serverItem.weaponEffect
                        ? [{ name: serverItem.weaponEffect, percent: serverItem.weaponEffectValue ?? 0 }]
                        : [{ name: 'Heal' }];
                const itemJutsu: Jutsu = {
                    id: 'item',
                    name: serverItem.name ?? 'Item',
                    type: 'Ninjutsu',
                    target: 'SELF',
                    isUtility: true,
                    effectPower: serverItem.weaponEp ?? 10,
                    ap: iApCost,
                    range: 0,
                    // Same fix as the weapon synth above: a combat item has no
                    // jutsuMastery entry either (id 'item' never matches a stored
                    // row), so its percent-based tags (Poison/Absorb/Reflect/...)
                    // were silently resolving at mastery 0 — the full ~10-point
                    // low-mastery ramp docked off the value printed on the item.
                    // weaponSwing routes tag percents through JUTSU_MAX_LEVEL under
                    // WEAPON_AMP_TAG_CAP/WEAPON_POISON_TAG_CAP instead, same as a
                    // weapon swing. Heal/Shield magnitude deliberately keeps real
                    // (0) mastery, matching the weapon swing's own documented rule.
                    weaponSwing: true,
                    tags: iTags,
                };
                lines.push(`${me.name} uses ${itemJutsu.name}:`);
                const ir = applyJutsu(me, opp, itemJutsu, 1, biome, session.round);
                // For "both" target items (e.g. Smoke Bomb): also apply the effect to the caster
                let irSelf = ir.self;
                if (serverItem.weaponEffectTarget === 'both' && serverItem.weaponEffect === 'Decrease Damage Given') {
                    const ddgPct = serverItem.weaponEffectValue ?? 0;
                    irSelf = addStatus(irSelf, { name: 'Decrease Damage Given', rounds: 1, percent: ddgPct, kind: 'negative' });
                    ir.lines.push(`Smoke: ${irSelf.name} also deals ${ddgPct}% less damage for 1 round.`);
                }
                lines.push(...ir.lines);
                const iVisualTags = vfxTagNames(iTags);
                const iVisualKey = semanticKeyForJutsuTags(iVisualTags, false) ?? 'buff';
                const iIntensity = intensityFromHit(ir.fx, irSelf, ir.opponent, ir.opponent.hp <= 0);
                const iKey: CombatVfxKey = iIntensity === 'finisher' ? 'ko' : iVisualKey;
                const iVisualSelf = VFX_CASTER_WARD_KEYS.has(iVisualKey);
                const iBothTargetVfx = serverItem.weaponEffectTarget === 'both' && !iVisualSelf && iKey !== 'ko'
                    ? [vfxEvent('self', iVisualKey, 'caster', 'minor')]
                    : [];
                result = commit(
                    irSelf,
                    ir.opponent,
                    iApCost,
                    iCd,
                    iSpend.patch,
                    ir.fx,
                    [
                        vfxEvent(iVisualSelf ? 'self' : 'opp', iKey, iVisualSelf ? 'caster' : 'target', iIntensity),
                        ...iBothTargetVfx,
                        ...reactionVfx(opp, ir.opponent, ir.fx),
                    ],
                );
                break;
            }

            case 'flee': {
                if (!canAct(100)) return finish(withRejected(session, 'Cannot flee: out of AP or actions this turn.'));
                const hpCost = Math.max(1, Math.floor(me.maxHp * 0.1));
                // Crypto-random 50% (1-in-2) — consistent with the session coin-flip;
                // V8's Math.random is seeded/predictable and shouldn't gate an outcome.
                const escaped = randomInt(2) === 0;
                const updatedMe = { ...me, hp: Math.max(0, me.hp - hpCost) };
                if (escaped) {
                    lines.push(`${me.name} fled the battle, losing ${hpCost} HP.`);
                    result = commit(updatedMe, null, 100, undefined, {
                        status: 'done',
                        winner: role === 'p1' ? 'p2' : 'p1',
                        fleedBy: role,
                    });
                } else {
                    lines.push(`${me.name} tried to flee, lost ${hpCost} HP, but failed.`);
                    result = commit(updatedMe, null, 100);
                }
                break;
            }

            default:
                await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
                return res.status(400).json({ error: `Unknown action: ${action}` });
        }

        // Publish the combat projection before any terminal or receipt side
        // effect. The exact pre-move row, not the expiring lease, is authority.
        const receiptCandidate = withPvpActionReceiptReplay(session, result, {
            role,
            actionId: receiptAction.id,
            actionName: receiptAction.name,
            actionType: action,
            display: {
                label: receiptAction.name,
                category: receiptAction.category,
                element: receiptAction.element,
                discipline: receiptAction.discipline,
                imageRef: receiptAction.imageRef,
            },
            moveToken,
        });
        const write = await commitPvpSessionMutation(kv, key, session, receiptCandidate, {
            moveToken,
            ttlSeconds: SESSION_TTL,
        });
        if (write.status === 'conflict') {
            await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
            const current = isPvpSessionRow(write.session, battleId) ? write.session : null;
            if (!current || current.rankedCloseFence) {
                return res.status(409).json({ error: 'This ranked match ended as a season-close no-contest.' });
            }
            // Terminal replay materializes this same action receipt. Avoid a
            // duplicate durable read before the final result can be returned.
            if (current.status !== 'done') await replayCommittedPvpActionReceipt(kv, current);
            await helpCommittedTerminal(current);
            return res.status(200).json(withRejected(current, 'The battle advanced before this action committed. Please retry.'));
        }
        const persisted = write.session;
        await kv.delIfEqual(lockKey, lockToken).catch(() => undefined);
        // The receipt body uses a deterministic revision-derived key and is
        // recoverable from the committed capsule. Propagate a transient failure:
        // the same-token retry repairs it before returning current combat state.
        // The terminal helper includes action-receipt replay; doing it here as
        // well adds an extra KV round trip to every finishing move.
        if (persisted.status !== 'done') await replayCommittedPvpActionReceipt(kv, persisted);
        await helpCommittedTerminal(persisted);
        return res.status(200).json(persisted);
    } catch (err) {
        console.error('[pvp/move]', err);
        // Token-checked, so it never removes a lock another request now holds.
        if (heldMoveLock) await kv.delIfEqual(heldMoveLock.key, heldMoveLock.token).catch(() => undefined);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
