/*
 * Pet Showdown — server-authoritative turn engine.
 *
 * This engine exists ONLY on the server (there is no client mirror, no parity
 * generator, no input-log replay). Each round the handler feeds it the player's
 * validated commands plus the AI's commands and it returns the TURN SCRIPT
 * (ShowdownEvent[]) the client plays back. All combat numbers originate here.
 *
 * Determinism: pure function of (session state, commands). Randomness comes
 * only from the session's own mulberry32 rng state, which advances inside the
 * session object — so a persisted session replays identically after a crash,
 * and no Math.random/Date ever runs in combat.
 *
 * Terminology: "the reference model" / "the classic monster battler" are defined
 * in shared/pet-showdown-contract.ts — the calibration targets these numbers came
 * from, deliberately unnamed because this repository is public.
 */

import { paceShowdownTechniqueDamage, paceLegacyShowdownTechniqueDamage, paceProgressionTechniqueDamage } from './damage-pacing.js';
import { petBattleTechniques } from '../../shared/pet-battle-loadout.js';
import { resolvePetAbilityProgression, petAbilitySpeciesId, type ProgressionPetAbility, type AuthoredPetAbility } from '../../shared/pet-ability-progression.js';
import { petBattleChannels, petBattleStamina } from '../../shared/pet-battle-stats.js';
import { petSignatureMastery, petSignatureMasteryDescription } from '../../shared/pet-ability-mastery.js';
import {
    SHOWDOWN_COST_BASIC,
    SHOWDOWN_COST_CONTROL_FLOOR,
    SHOWDOWN_COST_MAX,
    SHOWDOWN_COST_MIN,
    SHOWDOWN_COST_PER_POWER,
    SHOWDOWN_COST_SUSTAIN_FLOOR,
    SHOWDOWN_HEAVY_COST_PREMIUM,
    SHOWDOWN_HEAVY_PROMOTE_MULT,
    SHOWDOWN_ELEMENT_ADVANTAGE,
    SHOWDOWN_ELEMENT_BEATS,
    SHOWDOWN_ELEMENT_DISADVANTAGE,
    SHOWDOWN_FORMAT_SIZE,
    SHOWDOWN_GUARD_COST,
    SHOWDOWN_GUARD_MULT,
    SHOWDOWN_HOLD_HEAVY,
    SHOWDOWN_HOLD_SUPER,
    SHOWDOWN_MAX_TEAM_ANY,
    showdownAttritionPct,
    showdownHealScale,
    SHOWDOWN_ATTRITION_START,
    SHOWDOWN_OVERDRAFT_HP_PER_POINT,
    SHOWDOWN_PRIORITY_GUARD,
    SHOWDOWN_PRIORITY_HEAVY,
    SHOWDOWN_PRIORITY_LIGHT,
    SHOWDOWN_PRIORITY_NORMAL,
    SHOWDOWN_PRIORITY_REST,
    SHOWDOWN_PRIORITY_SUPER,
    SHOWDOWN_METER_MAX,
    SHOWDOWN_METER_FIRST_ROUND,
    SHOWDOWN_METER_ON_GUARDED_HIT,
    SHOWDOWN_METER_ON_HIT_DEALT,
    SHOWDOWN_METER_ON_HIT_TAKEN,
    SHOWDOWN_REST_FLAT,
    SHOWDOWN_REST_PCT,
    SHOWDOWN_STAMINA_POOL_SCALE,
    SHOWDOWN_STAMINA_REGEN_FLAT,
    SHOWDOWN_STAMINA_REGEN_PCT,
    SHOWDOWN_SUPER_POWER_MULT,
    SHOWDOWN_SUPER_SPLASH_SCALE,
    SHOWDOWN_SYNERGY_MULT,
    JOURNEY_CRIT_MULT,
    SHOWDOWN_PARTNER_BULWARK_TAKEN_MULT,
    SHOWDOWN_PARTNER_HUNT_MARK_MULT,
    SHOWDOWN_PARTNER_SANCTUARY_MULT,
    SHOWDOWN_STAB_MULT,
    SHOWDOWN_MAX_STATUSES,
    SHOWDOWN_WEATHER_ROUNDS,
    SHOWDOWN_WEATHER_BOOST,
    SHOWDOWN_WEATHER_DAMPEN,
    SHOWDOWN_PROTECT_ROUNDS,
    SHOWDOWN_UTILITY_POWER_FLOOR,
    SHOWDOWN_ROTATION_NO_BENCH_STAMINA,
    SHOWDOWN_COST_POOL_FRACTION,
    type ShowdownWeather,
    SHOWDOWN_STATUS_CANCELS,
    SHOWDOWN_TURN_CAP,
    type ShowdownJudgeReason,
    type ShowdownMoveClass,
    type ShowdownCommand,
    type ShowdownEvent,
    type ShowdownFormat,
    type ShowdownOutcome,
    type PetConsumableEffectName,
    type ShowdownPetView,
    type ShowdownStateView,
    type ShowdownTier,
} from '../../shared/pet-showdown-contract.js';
import { petJutsuPowerCeil, petStatCeil } from '../_pet-stat-ceil.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { previousPetSpeciesTemplate } from '../pet/_species-balance-v1.js';
import {
    applyPetPvpGear,
    petConsumableById,
    petConsumableCharges,
    petPvpGearById,
    PET_CONSUMABLE_LIFELINE_THRESHOLD_PCT,
} from '../_pet-sim/pet-config.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import { normalizePetGrowth } from '../pet/_growth.js';

// ─── Internal state ──────────────────────────────────────────────────────────

export interface ShowdownStatus {
    expiresAfterRound?: number;
    kind: string;
    rounds: number;
    /** Multiplier magnitude for buffs/debuffs, absorb pool for shields. */
    magnitude: number;
    /** Round the status was applied — it must survive its birth round's upkeep
     *  so a stun/freeze landed mid-round still costs the target its NEXT turn. */
    bornRound: number;
}

export interface ShowdownMove {
    abilityId?: string;
    unlockLevel?: number;
    upgrade?: string;
    reuseRounds?: number;
    availableAtRound?: number;
    name: string;
    power: number;
    kind: string;
    cost: number;
    signature: boolean;
    /** reference-style turn-order multiplier for the round this move is chosen. */
    priority: number;
    /** Rounds in battle required before this move fires (hold rounds).
     *  NO COOLDOWNS — stamina and hold are the only gates (the reference stamina model). */
    hold: number;
    /** The technique's OWN element. Kit/signature moves carry the pet's;
     *  the universal basic is "None" (no STAB, wheel-neutral both ways). */
    element: string;
    /** Tackle rides ATK vs DEF; elemental attacks ride the role-derived
     *  special axis; the tactical slot is status. */
    cls: ShowdownMoveClass;
    /** Ally element that empowers this technique (ally synergy). */
    synergyElement?: string;
}

/** Combat procs carried from equipped PvP gear (pet-config.ts definitions). */
export interface ShowdownGear {
    name: string;
    shieldStartPctOfHp?: number;
    dotOnHitPctOfAtk?: number;
    dotRounds?: number;
    executeBelowPct?: number;
    executeBonusPct?: number;
    lastStandBelowPct?: number;
    lastStandReductionPct?: number;
    lifestealPctOfDamage?: number;
}

/*
 * Reactive charges from the equipped battle consumable (pet-config.ts
 * `petConsumables`). Sealed off the loadout alongside the PvP gear, and unlike
 * gear these are STATE: each field is spent down as its trigger fires, so a
 * charge is single-use inside the battle. `dodge`/`endure`/`cleanse` are
 * counts; `mitigate`/`thorns`/`lifeline` carry the item's percentage and zero
 * out once used.
 */
export interface ShowdownConsumable {
    id: string;
    name: string;
    dodge: number;
    mitigate: number;
    endure: number;
    thorns: number;
    lifeline: number;
    cleanse: number;
}

export interface ShowdownPet {
    rulesetVersion?: 'progression-v3' | 'legacy-v2';
    id: string;
    name: string;
    element: string;
    role: string;
    rarity: string;
    templateId?: string;
    level: number;
    hp: number;
    maxHp: number;
    attack: number;
    defense: number;
    /** Special axis (a special attack/defence axis), DERIVED at seal from the physical
     *  pair by role lean — sages cast harder than they swing, assassins the
     *  reverse — so the split exists with zero catalog or storage changes. */
    spAttack: number;
    spDefense: number;
    speed: number;
    stamina: number;
    /** Per-pet stamina pool — a stat derived from bulk (~85-120). */
    maxStamina: number;
    meter: number;
    /** First-cast charge ends permanently after execution, including a miss.
     * Optional for sessions sealed before this field was introduced. */
    signatureUsed?: boolean;
    ko: boolean;
    guarding: boolean;
    /** On the bench: cannot act or be targeted; statuses are frozen. */
    benched: boolean;
    winded: boolean;
    /** Rounds this pet has been in the battle — holds tick everywhere. */
    readiness: number;
    /** Trait riding into combat — in-combat effect applied by the engine. */
    trait?: string;
    /** Equipped PvP gear procs. */
    gear?: ShowdownGear;
    /** Equipped battle consumable's remaining reactive charges. */
    consumable?: ShowdownConsumable;
    /** The one-use item is burned by this battle and must be struck from the
     *  save. Only reward-eligible sessions commit it — see createShowdownSession
     *  and showdownConsumableSpends. */
    consumableSpent?: boolean;
    statuses: ShowdownStatus[];
    moves: ShowdownMove[];
    /** The full-meter finisher — excluded from the normal move list. */
    signatureMove: ShowdownMove;
    /** Live Pet Arena only: the owner's collar and palette, sealed from the
     *  save so the opponent sees the real companion. Absent everywhere else. */
    appearance?: { collarId?: string; paletteVariantId?: string };
}

export interface ShowdownSession {
    rulesetVersion?: 'progression-v3' | 'legacy-v2';
    participationIds?: string[];
    commandFeedback?: string[];
    /** Absent on pre-cutover sessions; their numeric authority stays legacy. */
    damageRules?: 'legacy-v1' | 'response-v2';
    sessionId: string;
    playerName: string;
    format: ShowdownFormat;
    tier: ShowdownTier;
    round: number;
    rng: number;
    finished: boolean;
    outcome: ShowdownOutcome | null;
    /** Reward magnitude sealed at start — the opponent actually fought. */
    sealedOpponentLevel: number;
    /** Whether a win here may pay at all. Sealed at start; see
     *  createShowdownSession. False for the hand-picked-AI practice entry. */
    rewardEligible: boolean;
    /** Server-only parent marker. The public state projection never exposes it;
     * it lets the endpoint renew only the sidecar this session actually owns. */
    bindingKind?: 'hollow-gate' | 'world-crisis-80' | 'first-pact' | 'journey';
    journeyEncounterId?: string;
    wickMoment?: import('../../shared/first-pact-journey.js').WickMoment;
    keeperMoment?: import('../../shared/first-pact-journey.js').KeeperMoment;
    /** Road signals survive a reload between the warning and the next order. */
    journeyLampTarget?: string;
    journeyIncomingId?: string;
    /** Sealed at start: a live player-vs-player session. Turns the endpoint's
     *  45s command timer on (SHOWDOWN_PVP_TURN_SECONDS) — the engine itself
     *  never reads a clock, so the deadline bookkeeping lives endpoint-side
     *  (`turnDeadlineAt` below). True for Pet Arena rooms
     *  (api/_pet-tactics/arena-showdown.ts); false for every AI entry. */
    pvp: boolean;
    /** Sealed at start on live fights from 2026-10-26: the role partner bonds
     *  (SHOWDOWN_PARTNER_BONDS) apply, and the AI also values ally element
     *  synergy. Absent on older sessions and on stored-input war duels, which
     *  therefore resolve and replay exactly as before. */
    partnerRules?: boolean;
    /** Sealed at start by the Academy ambush only (api/story/academy-ambush.ts):
     *  the player's pets cannot fall below 1 HP, so a new player's first pet
     *  fight cannot be lost. Absent everywhere else, which resolve as before. */
    playerCannotFall?: true;
    /** Sealed at start by First Pact wild party fights: a fallen companion's
     *  place stays empty until the player picks who comes in, and the turn-cap
     *  judge weighs only the pets on the field. Absent everywhere else, which
     *  resolve as before. */
    playerChoosesReserve?: true;
    /** Sealed at start by First Pact wild road fights: late-round attrition does
     *  not apply, and an animal still standing after SHOWDOWN_TURN_CAP leaves
     *  instead of being judged. Otherwise a party could win by standing still.
     *  Absent everywhere else, which resolve as before. */
    animalSlipsAway?: true;
    /** The animal left that way. `outcome` stays 'loss' because the contract has
     *  no third value; nothing is won, lost or paid. */
    slippedAway?: true;
    /** Sealed at start by First Pact fights only (api/first-pact/_journey-crit.ts):
     *  the player's companions can land critical hits. `rng` is its own dice, so
     *  the ordinary sequence never moves, and it must never reach the client.
     *  Absent everywhere else, which resolve as before. */
    journeyCrit?: {
        rng: number;
        /** By the player's pet id. */
        chance: Record<string, number>;
        /** The extra damage of a critical hit never knocks out the wild animal. */
        spareWild?: true;
        /** The last round a critical hit landed on the wild animal. Nothing can
         *  knock it out for the rest of that round, so a seal can still be thrown. */
        sparedRound?: number;
    };
    /** Live PvP only: both teams fell in the same tick. `outcome` stays
     *  'loss' (the contract has no draw); the Pet Arena room reads this flag
     *  and records a draw. Never set outside `pvp`. */
    pvpDraw?: boolean;
    /** Live PvP only: the enemy seat's "technique unavailable" notes, kept
     *  apart from `commandFeedback` (the player seat's) so neither player
     *  reads the other's. */
    enemyCommandFeedback?: string[];
    /** Endpoint-maintained epoch-ms deadline for the CURRENT round's orders.
     *  Only meaningful while `pvp`; the engine ignores it entirely. */
    turnDeadlineAt?: number;
    /** Standing arena weather — set by a weather technique, overwritten by
     *  the next one, expired at the top of the round after . */
    weather?: ShowdownWeather;
    enemyTeamName: string;
    player: ShowdownPet[];
    enemy: ShowdownPet[];
    createdAt: number;
}

// ─── Seeded rng (integer-only mulberry32) ────────────────────────────────────
// Exported so ai.ts draws from the SAME implementation — a second copy of a
// determinism-critical PRNG is a silent-desync foot-gun.

export function nextRand(session: { rng: number }): number {
    let t = (session.rng += 0x6d2b79f5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    session.rng = session.rng | 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ─── Pet sealing ─────────────────────────────────────────────────────────────

const clampInt = (n: unknown, lo: number, hi: number, fallback: number): number => {
    const v = Math.floor(Number(n));
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
};

/*
 * Pet identity arrives from player saves, so every string that indexes a
 * lookup table is untrusted. `??` does NOT protect these: an id/role/trait of
 * 'constructor' or '__proto__' resolves to an inherited Object.prototype
 * member — non-nullish, non-numeric — which propagated NaN through the damage
 * math until `hp <= 0` could never be true (an unkillable pet on a reward
 * path). Every table read goes through hasOwn/mult, and every identity field
 * is allowlisted below.
 */
const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

/** Own-property numeric table read; anything else falls back. */
const tableMult = (table: Record<string, number>, key: string, fallback = 1): number => {
    if (!hasOwn(table, key)) return fallback;
    const n = table[key];
    return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
};

/** The move list to seal from: an override kit, else the pet's own jutsus. */
function jutsuList(
    override: Array<{ name: string; power: number; kind: string; signature?: boolean }> | undefined,
    rawJutsus: unknown,
): Array<{ name?: unknown; power?: unknown; kind?: unknown; signature?: unknown }> {
    if (override) return override;
    if (!Array.isArray(rawJutsus)) return [];
    return rawJutsus.filter((j) => j && typeof j.name === 'string');
}

const ELEMENT_OK: ReadonlySet<string> = new Set([...Object.keys(SHOWDOWN_ELEMENT_BEATS), 'None']);

/** Turn-denial kinds: without cooldowns these chain into perma-lock, so they
 *  pay heavy stamina, carry a hold, and their victims gain brief immunity. */
const CONTROL_KINDS = new Set(['stun', 'freeze', 'confuse']);
/** Sustain kinds: an every-round heal is unbreakable (the genre's stall trap —
 *  an attacker under ~33%/turn never breaks a healer), so healing is priced
 *  near a haymaker and held one round. */
const SUSTAIN_KINDS = new Set(['heal']);

export function moveStaminaCost(power: number, kind = 'damage'): number {
    // Linear in power: damage-per-stamina stays flat across the whole ladder,
    // so an expensive move is never MORE efficient than a cheap one — it is
    // only more immediate. You buy tempo and you pay for it next round.
    const base = Math.max(
        SHOWDOWN_COST_MIN,
        Math.min(SHOWDOWN_COST_MAX, Math.round(power * SHOWDOWN_COST_PER_POWER)),
    );
    // Control and sustain are priced like haymakers no matter their listed
    // power — a stolen turn or an undone round of damage outvalues most hits.
    if (CONTROL_KINDS.has(kind)) return Math.max(base, SHOWDOWN_COST_CONTROL_FLOOR);
    if (SUSTAIN_KINDS.has(kind)) return Math.max(base, SHOWDOWN_COST_SUSTAIN_FLOOR);
    // A blocked round is a round of damage undone — priced with control.
    if (kind === 'protect') return Math.max(base, SHOWDOWN_COST_CONTROL_FLOOR);
    return base;
}

/** Kinds that can carry a kit's haymaker slot — only those whose value IS the
 *  immediate hit. Utility kinds are excluded because promoting a `slow` or a
 *  `taunt` would price a move that deals almost no damage like a finisher.
 *  `burn`/`dot` are excluded for the opposite reason: their value is spread
 *  over later rounds, so the haymaker framing does not fit and the round-one
 *  hold would be strictly bad — you want the burn ticking EARLY. */
const HEAVY_ELIGIBLE_KINDS = new Set(['damage', 'crush', 'wound', 'lifesteal']);

const KNOWN_KINDS = new Set([
    'damage', 'buff', 'heal', 'debuff', 'dot', 'move', 'barrier', 'movelock', 'lifesteal',
    'shield', 'absorb', 'burn', 'freeze', 'confuse', 'stun', 'crush', 'wound', 'mark',
    'slow', 'haste', 'taunt', 'push', 'pull', 'pivot',
    // The variety pass: the arena-state setter and the hard block.
    'weather', 'protect', 'cleanse',
]);

/*
 * KIND_FX — the single source of truth for what a move kind DOES.
 *
 * `mult` is the fraction of the listed power that lands as immediate damage.
 * This was previously a pile of inline literals in the resolution switch,
 * invisible to the player: a 168-power stun lands 84 damage while a 138-power
 * strike lands 138 — 39% less damage for 37% more stamina, with nothing on
 * screen explaining why. `blurb` is rendered on the move button so the
 * trade-off is legible. `store` is the status kind actually written (several
 * kinds are stored under a different name — see storedStatusKind).
 */
interface KindFx { mult: number; rounds: number; store?: string; blurb: string }
export const KIND_FX: Record<string, KindFx> = {
    damage:    { mult: 1.0,  rounds: 0, blurb: 'Straight damage' },
    crush:     { mult: 1.1,  rounds: 2, blurb: 'Heavy hit, lowers DEF 2 rounds' },
    lifesteal: { mult: 1.0,  rounds: 0, blurb: 'Heals you for half the damage' },
    // Forced rotation. Damage is priced well under a plain strike because the
    // SWAP is the payload — see SHOWDOWN_ROTATION_NO_BENCH_STAMINA. push trades
    // control for damage (random reserve), pull trades damage for control
    // (attacker picks the wounded one).
    push:      { mult: 0.62, rounds: 0, blurb: 'Forces the target out and brings in a random reserve. With no reserve, the target loses stamina instead' },
    pull:      { mult: 0.45, rounds: 0, blurb: 'Brings in the enemy reserve with the lowest HP percentage. With no reserve, the target loses stamina instead' },
    // The third rotation: push and pull move the FOE, pivot moves YOU. Hits and
    // withdraws behind a fresh reserve — the frail attacker's way to trade and
    // leave before the answer lands (switch-on-attack moves).
    pivot:     { mult: 0.32, rounds: 0, blurb: 'Strikes, then withdraws behind a reserve' },
    dot:       { mult: 0.82, rounds: 2, store: 'burn', blurb: 'Burns for 2 more rounds' },
    burn:      { mult: 0.82, rounds: 2, blurb: 'Burns for 2 more rounds' },
    wound:     { mult: 0.82, rounds: 2, blurb: 'Bleeds and halves foe healing' },
    stun:      { mult: 0.5,  rounds: 1, blurb: 'Steals the foe\'s next action' },
    freeze:    { mult: 0.6,  rounds: 1, blurb: 'Foe may lose its next action' },
    confuse:   { mult: 0.6,  rounds: 2, blurb: 'Foe may hit itself, 2 rounds' },
    debuff:    { mult: 0.4,  rounds: 2, blurb: 'Weakens foe ATK 2 rounds' },
    mark:      { mult: 0.4,  rounds: 3, blurb: 'Next hit on the foe hits harder' },
    slow:      { mult: 0.4,  rounds: 2, blurb: 'Slows the foe 2 rounds' },
    // A TRAP, not a second slow. See the resolution branch: `movelock` was an
    // alias of `slow` down to the identical blurb, so a root read as a duller
    // copy of a move the game already had.
    movelock:  { mult: 0.4,  rounds: 2, blurb: 'Traps the foe — it cannot switch out' },
    buff:      { mult: 0,    rounds: 2, blurb: 'Raises your ATK' },
    haste:     { mult: 0,    rounds: 2, blurb: 'Raises your speed' },
    move:      { mult: 0,    rounds: 2, store: 'haste', blurb: 'Raises your speed' },
    shield:    { mult: 0,    rounds: 2, blurb: 'Absorbs incoming damage' },
    barrier:   { mult: 0,    rounds: 2, store: 'shield', blurb: 'Absorbs incoming damage' },
    absorb:    { mult: 0,    rounds: 2, store: 'shield', blurb: 'Absorbs incoming damage' },
    taunt:     { mult: 0,    rounds: 1, blurb: 'Draws enemy attacks to you in team battles. In 1v1, strengthens your defense instead' },
    heal:      { mult: 0,    rounds: 0, blurb: 'Restores HP' },
    cleanse:   { mult: 0,    rounds: 0, blurb: 'Removes harmful conditions from an ally' },
    // Arena-state setter: no damage, no condition — it rewrites the board.
    weather:   { mult: 0,    rounds: 0, blurb: 'Turns the arena to your element' },
    // The hard block. Its 'protect' condition is consumed by the first hit it
    // eats; leaning on it two rounds running simply fails.
    protect:   { mult: 0,    rounds: 1, blurb: 'Blocks direct hits for the rest of this round' },
};


/**
 * The status kind a move actually STORES. Several kinds are written under a
 * different name (barrier/absorb -> shield, dot -> burn, move -> haste,
 * movelock -> slow), and taunt degenerates to a self-guard in solo formats.
 * Both the engine and the AI read this, so they cannot drift apart — the AI
 * previously checked for a 'barrier' status that the engine never writes,
 * which made its "already applied" penalty dead and turned barrier into 24.8%
 * of all its commands.
 */
export function storedStatusKind(kind: string, format?: ShowdownFormat, foeCount = 2): string {
    if (kind === 'taunt') return (foeCount > 1 || format !== '1v1') ? 'taunt' : 'tauntGuard';
    return (hasOwn(KIND_FX, kind) && KIND_FX[kind].store) || kind;
}

/** Server-authored effect line for the move button. Never computed client-side. */
export function moveEffectText(kind: string, power: number, element?: string): string {
    if (!hasOwn(KIND_FX, kind)) return 'Straight damage';
    const fx = KIND_FX[kind];
    if (kind === 'heal') return 'Restores up to 30% of your or an ally\'s max HP. The amount depends on move power, role bonuses, and the late-battle healing penalty.';
    if (kind === 'weather') {
        const counter = element ? elementCounteredBy(element) : undefined;
        const boost = Math.round((SHOWDOWN_WEATHER_BOOST - 1) * 100);
        const dampen = Math.round((1 - SHOWDOWN_WEATHER_DAMPEN) * 100);
        return element && counter
            ? `${element} damage +${boost}%; ${counter} damage -${dampen}% for ${SHOWDOWN_WEATHER_ROUNDS} rounds. Replaces current weather.`
            : `Boosts your element by ${boost}% and weakens its counter by ${dampen}% for ${SHOWDOWN_WEATHER_ROUNDS} rounds.`;
    }
    if (kind === 'shield' || kind === 'barrier' || kind === 'absorb') {
        return `Absorbs ${Math.max(40, Math.round(power * 1.05))} damage for up to 2 rounds.`;
    }
    if (kind === 'protect') return 'Blocks direct hits for the rest of this round. Fails if used in consecutive rounds.';
    if (fx.mult === 0) return fx.blurb;
    if (fx.mult === 1) return fx.blurb;
    return `${fx.blurb}. Direct damage: ${Math.round(fx.mult * 100)}% of a normal hit.`;
}

/** Input-only historical proofs include their original tooltip bytes. Keep
 * that presentation frozen with the legacy ruleset; new entries use the clearer
 * progression descriptions without rewriting a retained proof or its verdict. */
function legacyMoveEffectText(kind: string, power: number, element?: string): string {
    if (!hasOwn(KIND_FX, kind)) return 'Straight damage';
    if (kind === 'heal') return `Restores ~${Math.round(Math.min(0.3, Math.max(60, power) / 700) * 100)}% max HP`;
    if (kind === 'protect') return 'Blocks all damage this round. Fails if used in consecutive rounds.';
    if (kind === 'weather' || kind === 'shield' || kind === 'barrier' || kind === 'absorb') return moveEffectText(kind, power, element);
    const originalBlurbs: Record<string, string> = {
        push: 'Smashes the foe out; a random reserve is forced in',
        pull: 'Hooks the foe’s weakest reserve into the fight',
        taunt: 'Draws the foes\' attacks to you',
    };
    const fx = KIND_FX[kind], blurb = originalBlurbs[kind] ?? fx.blurb;
    return fx.mult === 0 || fx.mult === 1 ? blurb : `${blurb} · ${Math.round(fx.mult * 100)}% hit`;
}

/*
 * Species stat-budget normalization. Same-rarity catalog species differ by up
 * to ~65% in raw stat budget (Black Cat 297hp/37atk vs Frost Cub 515hp/65atk,
 * both "standard") — the continuous sims priced that with behavior levers
 * (kiting ranges, moveRange, positioning) that a turn-based duel doesn't have,
 * so raw budget would simply decide fights. At seal time each pet's combat
 * stats are scaled by (rarityMedianBudget / speciesBudget)^BUDGET_DAMPING
 * computed from its CATALOG TEMPLATE — the damping keeps species personality
 * (fast-vs-tanky spreads survive) while compressing the innate budget gap, and
 * because the correction uses the template rather than the live stats, a
 * player's TRAINING gains keep their full value on top. Pets with no
 * resolvable template (admin-authored customs) are left untouched.
 *
 * RAISED 0.6 -> 0.78 on 2026-08-11, when the balance ratchet first simulated
 * legendary and mythic and first checked PER-SPECIES win rates: Armored Polar
 * Bear (1.33x its tier's median budget) beat its own-rarity peers 89.7% of the
 * time. Aggregate role/element numbers had looked fine the whole time, because
 * a species that dominates its tier is invisible once you average over the
 * tier. Raising the exponent is the blunt lever; the residual is still visible
 * (see the per-species band in scripts/showdown-balance.test.ts) and closing it
 * further needs per-species kit work rather than more damping, since damping
 * hard enough to erase it also erases what makes species differ at all.
 */
const BUDGET_DAMPING = 0.78;

function speciesBudget(stats: { hp: number; attack: number; defense: number; speed: number }): number {
    // Weighted to the RATIO damage model's marginal values: atk, def, and hp
    // are all elasticity ±1 (damage ∝ atk/def, durability ∝ hp·def), so a
    // point's worth is proportional to 1/typical-magnitude — atk and def
    // points are priced equally relative to their scales, hp per-point is
    // cheap because the pool is large, and speed only buys turn order.
    return stats.hp / 8 + stats.attack + stats.defense * 1.3 + stats.speed * 0.5;
}

const previousNormalizationCatalog = Object.fromEntries(Object.entries(PET_CATALOG)
    .map(([id, template]) => [id, previousPetSpeciesTemplate(template)]));
const normalizationCatalog = (speciesBalanceVersion: number) => speciesBalanceVersion >= 1 ? PET_CATALOG : previousNormalizationCatalog;
const rarityMedianBudgets = new Map<boolean, Map<string, number>>();
function medianBudgetFor(rarity: string, speciesBalanceVersion: number): number | null {
    let rarityMedianBudget = rarityMedianBudgets.get(speciesBalanceVersion >= 1);
    if (!rarityMedianBudget) {
        const byRarity = new Map<string, number[]>();
        for (const tpl of Object.values(normalizationCatalog(speciesBalanceVersion))) {
            const r = String(tpl.rarity ?? '');
            if (!r) continue;
            const budget = speciesBudget({
                hp: Number(tpl.hp) || 0, attack: Number(tpl.attack) || 0,
                defense: Number(tpl.defense) || 0, speed: Number(tpl.speed) || 0,
            });
            if (budget > 0) (byRarity.get(r) ?? byRarity.set(r, []).get(r)!).push(budget);
        }
        rarityMedianBudget = new Map();
        const all: number[] = [];
        for (const [r, list] of byRarity) {
            list.sort((a, b) => a - b);
            rarityMedianBudget.set(r, list[Math.floor(list.length / 2)]);
            all.push(...list);
        }
        all.sort((a, b) => a - b);
        if (all.length) rarityMedianBudget.set('__all__', all[Math.floor(all.length / 2)]);
        rarityMedianBudgets.set(speciesBalanceVersion >= 1, rarityMedianBudget);
    }
    return rarityMedianBudget.get(rarity) ?? null;
}

/** Kit-POWER normalization — the stat budget's sibling. Same-rarity kits vary
 *  wildly in authored move power (three mythic assassins carry 92-100-power
 *  kits in a 450-cap bracket and sat at 5-11% win rate), and power multiplies
 *  damage linearly. Each pet's moves scale toward its rarity's median kit
 *  power (cross-tier blended like the stat budget), damped and clamped so
 *  authored kit personality survives. */
const rarityMedianKitPowers = new Map<boolean, Map<string, number>>();
function medianKitPowerFor(rarity: string, speciesBalanceVersion: number): number | null {
    let rarityMedianKitPower = rarityMedianKitPowers.get(speciesBalanceVersion >= 1);
    if (!rarityMedianKitPower) {
        const byRarity = new Map<string, number[]>();
        const all: number[] = [];
        for (const tpl of Object.values(normalizationCatalog(speciesBalanceVersion))) {
            const r = String(tpl.rarity ?? '');
            if (!r || !Array.isArray(tpl.jutsus)) continue;
            const powers = (tpl.jutsus as Array<{ power?: unknown }>)
                .map((j) => Number(j.power) || 0)
                .filter((p) => p > 0);
            if (!powers.length) continue;
            const avg = powers.reduce((s, p) => s + p, 0) / powers.length;
            (byRarity.get(r) ?? byRarity.set(r, []).get(r)!).push(avg);
            all.push(avg);
        }
        rarityMedianKitPower = new Map();
        for (const [r, list] of byRarity) {
            list.sort((a, b) => a - b);
            rarityMedianKitPower.set(r, list[Math.floor(list.length / 2)]);
        }
        all.sort((a, b) => a - b);
        if (all.length) rarityMedianKitPower.set('__all__', all[Math.floor(all.length / 2)]);
        rarityMedianKitPowers.set(speciesBalanceVersion >= 1, rarityMedianKitPower);
    }
    return rarityMedianKitPower.get(rarity) ?? null;
}

export function kitPowerNormalizationMult(templateId: string | undefined, petId: string, rarity: string, speciesBalanceVersion = 1): number {
    const canonical = String(templateId || petId).replace(/-\d{10,}$/, '').split(':')[0];
    const tpl = normalizationCatalog(speciesBalanceVersion)[canonical];
    // Own-rarity reference ONLY — no cross-tier blend here. Blending dragged
    // the mythic reference down toward the global median, which neutralized
    // the very fix this exists for (mythics with standard-power kits).
    // Cross-tier compression is the STAT blend's job.
    const median = medianKitPowerFor(rarity, speciesBalanceVersion);
    if (!tpl || !median || String(tpl.rarity) !== rarity || !Array.isArray(tpl.jutsus)) return 1;
    const powers = (tpl.jutsus as Array<{ power?: unknown }>)
        .map((j) => Number(j.power) || 0)
        .filter((p) => p > 0);
    if (!powers.length) return 1;
    const avg = powers.reduce((s, p) => s + p, 0) / powers.length;
    return Math.max(0.8, Math.min(1.35, Math.pow(median / avg, 0.6)));
}

/** Cross-tier blend: the reference budget each pet is normalized toward is
 *  mostly its OWN rarity's median, pulled this fraction toward the global
 *  median. Compresses the standard→rare cliff (raw catalog gap gave rare a
 *  95% stomp rate over standard) toward the 65-80% ladder the other tier
 *  steps already sit at, while preserving the rarity progression. */
const CROSS_TIER_BLEND = 0.3;

/** Narrow, measured residual corrections after budget normalization. These are
 * Showdown-only and keyed by immutable template id; player Growth Points and
 * gear still scale normally on top. Keep this table small and backed by the
 * full-roster analyzer rather than globally flattening species identity. */
const SHOWDOWN_SPECIES_TUNING: Readonly<Record<string, number>> = Object.freeze({
    // September audit: 35,160 duel matches, plus 17,625 in each team format.
    // Small residual corrections keep each kit and its role intact; validate
    // with held-out seeds and level 1/100, not just the fitting sample.
    'standard-0': 1.06, // Red Fox: 33.2% in duels, 40.8% in doubles
    'standard-11': 0.94, // Sand Snake: 73.5% in duels
    'standard-28': 1.08, // Scorch Skink: 28.6% in duels
    'rare-2': 1.05,     // Night Panther: 34.7% / 38.1% / 39.8%
    'rare-3': 1.10,     // Sky Falcon: 31.3% / 30.6% / 41.2%
    'rare-4': 1.06,     // Tide Otter: 35.7% in duels and doubles
    'rare-45': 0.96,   // Granite Wombat: 69.9% in duels, 62.2% in triples
    'legendary-0': 1.10, // Glacier Wolf: 29.6% / 32.2% / 37.9%
    'legendary-4': 0.95, // Ironfang Tiger: 71.8% / 66.7% / 61.5%
    'legendary-18': 1.06, // Tidelord Leviathan: 32.5% in duels
    'legendary-28': 1.04, // Granite Gargoyle: 22.4% at level 1 before this pass
    'mythic-3': 0.94,   // Solar Stag: strong across formats and level bands
    'standard-7': 0.98,  // Ashen Crow: 75.5% at level 50 in the real bench format
    'standard-19': 0.98, // Mud Toad: 75.5% after kit surgery
    'standard-23': 0.92, // Rock Badger: 83.7% after sustain-kit surgery
    'standard-47': 0.94, // Dune Armadillo: 76.5% after first correction
    'rare-21': 0.94,     // Frostbite Cub: 83.7%
});

// These old residuals compensated for complete legacy kits. Their earned kits
// reverse that pressure, so new entries use the regular species budget.
const PROGRESSION_RETIRED_SPECIES_TUNING = new Set(['standard-28', 'rare-45', 'legendary-0', 'legendary-28']);

// The bounded species bases retire two former low-budget buffs and one old
// sustain penalty. Small kit corrections keep the full-roster duel spread
// inside the same release bands; retained inputs keep their original tuning.
const SPECIES_BALANCE_V1_TUNING: Readonly<Record<string, number>> = Object.freeze({
    'standard-0': 1,
    'rare-3': 1,
    'rare-18': 1.04,
    'rare-21': 1,
    'rare-24': 0.96,
    'rare-46': 1.08,
    'legendary-1': 1.04,
    'legendary-8': 0.96,
    'mythic-4': 1.05,
});

export function speciesNormalizationMult(templateId: string | undefined, petId: string, rarity: string, rulesetVersion?: ShowdownSession['rulesetVersion'], speciesBalanceVersion = 1): number {
    const canonical = String(templateId || petId).replace(/-\d{10,}$/, '').split(':')[0];
    const tpl = normalizationCatalog(speciesBalanceVersion)[canonical];
    const median = medianBudgetFor(rarity, speciesBalanceVersion);
    const globalMedian = medianBudgetFor('__all__', speciesBalanceVersion);
    if (!tpl || !median || String(tpl.rarity) !== rarity) return 1;
    const budget = speciesBudget({
        hp: Number(tpl.hp) || 0, attack: Number(tpl.attack) || 0,
        defense: Number(tpl.defense) || 0, speed: Number(tpl.speed) || 0,
    });
    if (!(budget > 0)) return 1;
    const reference = globalMedian
        ? median * (1 - CROSS_TIER_BLEND) + globalMedian * CROSS_TIER_BLEND
        : median;
    const originalResidual = rulesetVersion === 'progression-v3' && PROGRESSION_RETIRED_SPECIES_TUNING.has(canonical)
        ? 1 : SHOWDOWN_SPECIES_TUNING[canonical] ?? 1;
    const residual = speciesBalanceVersion >= 1 ? SPECIES_BALANCE_V1_TUNING[canonical] ?? originalResidual : originalResidual;
    return Math.pow(reference / budget, BUDGET_DAMPING) * residual;
}

/** reference-style per-move pacing: quick jabs resolve early, haymakers swing
 *  late and need a HOLD round before they come online. */
export function movePriority(power: number, kind: string): number {
    if (kind === 'guard') return SHOWDOWN_PRIORITY_GUARD;
    if (kind === 'rest') return SHOWDOWN_PRIORITY_REST;
    // A block that resolved AFTER the hit it was meant to eat would be a
    // dead turn — Protect takes the guard bracket, like every game that has
    // one. Weather is ordinary setup tempo and takes no bracket at all.
    if (kind === 'protect') return SHOWDOWN_PRIORITY_GUARD;
    if (power > 220) return SHOWDOWN_PRIORITY_HEAVY;
    if (power > 0 && power <= 80) return SHOWDOWN_PRIORITY_LIGHT;
    return SHOWDOWN_PRIORITY_NORMAL;
}

export function moveHold(power: number, kind = 'damage'): number {
    if (CONTROL_KINDS.has(kind) || SUSTAIN_KINDS.has(kind)) return SHOWDOWN_HOLD_HEAVY;
    return power > 220 ? SHOWDOWN_HOLD_HEAVY : 0;
}

/** Every kit's biggest damage move becomes that pet's haymaker: raised to the
 *  heavy band so it swings last, holds a round, and costs a real fraction of
 *  the pool. Without this a kit is four interchangeable pokes — measured across
 *  the catalog, the strongest kit move was also the CHEAPEST-tier and therefore
 *  the most efficient, so nothing else was ever worth casting. */
export function promoteHeavy(moves: ShowdownMove[], rarity: string): ShowdownMove[] {
    let bestIdx = -1;
    // Start at 1: the universal Tackle at index 0 is NEVER promoted. It is
    // defined as the play you can always afford, and promoting it would give it
    // a round-one hold and heavy pricing. Three catalog species (the whole Water
    // starter line) carry kits of barrier + heal only, so they have no eligible
    // kit move — before this guard their basic was promoted and they opened
    // every battle with no attack available at all.
    let eligible = 0;
    for (let i = 1; i < moves.length; i++) {
        const m = moves[i];
        if (!HEAVY_ELIGIBLE_KINDS.has(m.kind) || m.power <= 0) continue;
        eligible += 1;
        if (bestIdx < 0 || m.power > moves[bestIdx].power) bestIdx = i;
    }
    if (bestIdx < 0) return moves;
    // A kit needs a LIVE attack, not only a held one. Most catalog species
    // carry exactly one damaging technique, and promoting it left 119 of 140
    // species opening every fight with nothing but the neutral jab — the
    // Tempest Pegasus disease, at roster scale. the genre's battlers both give
    // a mon several live attacking options and reserve the charge for one of
    // them; the haymaker is only promoted when something else can still swing
    // this round.
    if (eligible < 2) return moves;
    const top = moves[bestIdx];
    const power = Math.min(
        petJutsuPowerCeil(rarity),
        Math.round(top.power * SHOWDOWN_HEAVY_PROMOTE_MULT),
    );
    const next = moves.slice();
    next[bestIdx] = {
        ...top,
        power,
        cost: Math.min(
            SHOWDOWN_COST_MAX,
            Math.round(moveStaminaCost(power, top.kind) * SHOWDOWN_HEAVY_COST_PREMIUM),
        ),
        // Flagged explicitly rather than inferred from a power threshold: the
        // haymaker is defined by its ROLE in the kit, not by clearing an
        // absolute number the authored content may never reach.
        priority: SHOWDOWN_PRIORITY_HEAVY,
        hold: SHOWDOWN_HOLD_HEAVY,
    };
    return next;
}

/** Universal cheap opener every pet gets, so low stamina never means no play. */
/** Role lean for the derived special axis. The physical numbers stay exactly
 *  the sealed attack/defense (so every prior tuning still describes the
 *  physical game); the special pair scales off them. A sage's casts outhit its
 *  swings, an assassin's blades outhit its bolts, defenders are even — and
 *  because a pet's KIT decides which axis each technique rolls, the split
 *  creates in-kit texture rather than a flat relabel. */
const ROLE_SPECIAL_LEAN: Record<string, { atk: number; def: number }> = {
    sage: { atk: 1.16, def: 1.08 },
    assassin: { atk: 0.94, def: 0.94 },
    tracker: { atk: 0.96, def: 1.0 },
    defender: { atk: 1.0, def: 1.02 },
};

/** Default technique class for moves outside the sealed four-slot kit. The
 *  regular elemental slots explicitly use the special axis; Tackle and the
 *  tactical slot keep their physical/status roles. */
const PHYSICAL_KINDS = new Set(['crush', 'wound', 'push', 'pull', 'pivot', 'lifesteal']);
const SPECIAL_KINDS = new Set(['damage', 'burn', 'dot', 'freeze']);
/** The two regular elemental slots are the moves whose KIND_FX resolves an
 *  immediate hit. Their combat class is sealed as special, even when the
 *  catalog's move kind normally rides the physical axis. */
const ELEMENTAL_ATTACK_KINDS = new Set([
    'damage', 'crush', 'wound', 'push', 'pull', 'pivot', 'lifesteal',
    'dot', 'burn', 'freeze', 'confuse', 'stun', 'debuff', 'mark', 'slow', 'movelock',
]);
/** One non-basic move slot is reserved for a tactical action. */
const TACTICAL_KINDS = new Set([
    'buff', 'heal', 'debuff', 'mark', 'slow', 'barrier', 'shield', 'absorb', 'weather', 'protect', 'haste', 'taunt',
]);
const TACTICAL_PREFERENCE: Readonly<Record<string, readonly string[]>> = Object.freeze({
    defender: ['protect', 'barrier', 'shield', 'absorb', 'buff', 'heal', 'taunt', 'weather', 'debuff', 'haste'],
    sage: ['weather', 'buff', 'barrier', 'shield', 'absorb', 'protect', 'heal', 'haste', 'debuff', 'taunt'],
    assassin: ['buff', 'haste', 'mark', 'debuff', 'slow', 'weather', 'barrier', 'shield', 'protect'],
    tracker: ['debuff', 'slow', 'mark', 'buff', 'haste', 'weather', 'barrier', 'shield', 'protect', 'heal', 'taunt'],
});
const ELEMENTAL_ATTACK_NAMES: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
    Fire: ['Ember Lash', 'Inferno Pulse'],
    Water: ['Tidal Rush', 'Riptide Surge'],
    Wind: ['Gale Cut', 'Skyward Cyclone'],
    Earth: ['Faultline Drive', 'Stonewave Burst'],
    Lightning: ['Arc Flash', 'Thunderclap'],
    None: ['Spirit Strike', 'Spirit Burst'],
});
function moveClass(kind: string): ShowdownMoveClass {
    if (PHYSICAL_KINDS.has(kind)) return 'physical';
    if (SPECIAL_KINDS.has(kind)) return 'special';
    return 'status';
}

/** ally synergy partner for a technique: the element this move's element
 *  BEATS — wind fans the fire, fire boils the water line dry. Deterministic,
 *  and it turns team COMPOSITION into a damage lever the lobby can plan. */
function synergyPartnerOf(element: string, cls: ShowdownMoveClass): string | undefined {
    if (cls === 'status' || element === 'None') return undefined;
    return SHOWDOWN_ELEMENT_BEATS[element];
}

function basicStrike(): ShowdownMove {
    return {
        name: 'Tackle',
        power: 34,
        kind: 'damage',
        cost: SHOWDOWN_COST_BASIC,
        signature: false,
        priority: SHOWDOWN_PRIORITY_LIGHT,
        hold: 0,
        // Sealed NEUTRAL and PHYSICAL on purpose: no STAB, no wheel either
        // way. This is the cheap, always-ready physical opener.
        element: 'None',
        cls: 'physical',
    };
}

function synthesizedSignature(pet: { element?: string; name?: string }, rarity: string): ShowdownMove {
    const el = String(pet.element ?? 'None');
    return {
        name: el !== 'None' && el ? `${el} Overdrive` : 'Spirit Overdrive',
        // Scales with rarity (30% of the tier's jutsu-power cap = 96/108/122/135)
        // so a mythic's finisher outclasses a standard one.
        //
        // Was 72%, which made the signature deal ~177% of a full HP bar —
        // measured across the catalog, 159 of 160 species ONE-SHOT a full-health
        // mirror. That is not an ultimate, it is the win condition: it made the
        // first five rounds a loading bar for the meter and reduced every lever
        // the stamina ladder ships (the cost curve, the haymaker, its premium,
        // its hold, its late swing) to chip damage worth 15-45% of a bar while
        // one button dealt 177%. At 30% the signature lands ~74% of a bar —
        // 1.7x the haymaker, decisive but survivable from full, so it WINS a
        // fight you have already worked for instead of replacing it.
        power: Math.round(petJutsuPowerCeil(rarity) * 0.30),
        kind: 'damage',
        cost: 0,
        signature: true,
        priority: SHOWDOWN_PRIORITY_SUPER,
        hold: SHOWDOWN_HOLD_SUPER,
        element: el,
        cls: 'special',
        ...(el !== 'None' ? { synergyElement: SHOWDOWN_ELEMENT_BEATS[el] } : {}),
    };
}

/*
 * Showdown-side KIT OVERRIDES for catalog species whose authored move sets are
 * structurally broken for turn-based play. The shared catalog feeds the legacy
 * modes, so kits are corrected HERE at seal time rather than in the source
 * data. Each entry replaces the species' jutsu list wholesale (power values
 * still pass through kit normalization + rarity ceilings). Current entries:
 * the three mythic assassins that shipped standard-power kits (5-17% win rate
 * in the all-catalog sim) get proper mythic assassin kits — burst, mark
 * setups, and a lifesteal sustain valve.
 */
const SHOWDOWN_KIT_OVERRIDES: Record<string, Array<{ name: string; power: number; kind: string; signature?: boolean }>> = {
    /*
     * Authored kits, re-cut for the round-44 variety rule (2026-08-14).
     *
     * Two structural facts drove this pass. First, every pet — override kits
     * included — is now handed one DERIVED utility and the authored list is
     * sliced to THREE, so a fourth authored technique was being silently
     * dropped: both Lightning mythics were quietly losing their 168-172 power
     * stun finisher, which is exactly why they measured 29.6% and 37.0%.
     * Second, several kits now duplicated their own derived utility (a
     * legendary/mythic assassin already gets `mark`, so an authored mark was a
     * wasted slot). Each kit is therefore cut to three techniques that do not
     * overlap the utility its role receives.
     *
     * Measured before this pass: Worldstorm Dragon 29.6 · Stormgod Raijin 37.0
     * · Storm Roc 52.9 · Storm Lion 54.0 · Armored Polar Bear 62.1 · Storm
     * Wyvern 62.1 · Tempest Pegasus 63.2 · Abyssal Oni Hound 85.2.
     */
    'mythic-0': [   // Eclipse Kitsune — Wind sage, the flagship kitsune and the
                    // only mythic the catalog never gave an authored kit. It
                    // fielded ONE 92-power attack behind three setup slots
                    // (buff, barrier, derived weather) on the thinnest stamina
                    // pool of its tier and measured 14.8% — under the hard
                    // band. It keeps its identity (the aegis, the sage's sky)
                    // and gains a second live blade so it can actually close.
        // Both blades are `damage` ON PURPOSE: the kind decides the class, and
        // this is a SPECIAL attacker (spAtk 80 vs atk 69). A `wound` second
        // blade read thematically but rolled the physical axis at a 0.82
        // multiplier — the wrong stat and a penalty on top, which is how a
        // 148/126 kit measured WORSE (3.7%) than the 92-power kit it replaced.
        { name: 'Eclipse Fang', power: 132, kind: 'damage' },
        { name: 'Moonfire Lash', power: 104, kind: 'damage' },
        { name: 'Lunar Aegis', power: 96, kind: 'barrier' },
        { name: 'Lunar Eclipse: Ninetail Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-1': [   // Worldstorm Dragon — Lightning assassin. Its stun is the
                    // finisher the tier is built around; the authored mark was
                    // dropped because the derived assassin utility IS a mark.
        { name: 'Stormfang Dive', power: 138, kind: 'crush' },
        { name: 'Skybreaker Bolt', power: 168, kind: 'stun' },
        { name: 'Thunderhead Rake', power: 124, kind: 'damage' },
        { name: 'Worldstorm Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-3': [   // Solar Stag — Fire tracker. Measured 23.8% in the bench
                    // format. Two problems compounding: it carries the highest
                    // raw budget of its tier (226 against a 188 median), so the
                    // species normalization scales it DOWN ~14%, and every
                    // damage move it owned was kind `damage` — which always
                    // rolls SPECIAL — while the pet is a physical attacker
                    // (atk 58, spAtk 56). It was hitting on its weaker axis
                    // with a normalized-down statline behind it.
                    //
                    // Same repair as Turtle Duck, which has the identical stat
                    // pair: the haymaker moves to the PHYSICAL axis, and the
                    // solar burn it always carried becomes a real slot instead
                    // of a second setup turn. Priced under Turtle Duck's 152
                    // because that one already sits near the top of comfort.
        { name: 'Sunfall Judgment', power: 130, kind: 'crush' },
        { name: 'Radiant Horn', power: 110, kind: 'damage' },
        { name: 'Solar Flare', power: 96, kind: 'burn' },
        { name: 'Supernova: Solar Communion', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-4': [   // Abyssal Oni Hound — Earth assassin, 85.2% and the only
                    // species over the hard band. Two heavy crushes on a mythic
                    // assassin frame was simply the best kit in the game; the
                    // pair comes down and the third slot becomes sustain rather
                    // than a third way to hit.
        { name: 'Abyssal Rend', power: 118, kind: 'crush' },
        { name: 'Graveearth Jaws', power: 112, kind: 'damage' },
        { name: 'Hungering Maw', power: 104, kind: 'lifesteal' },
        { name: 'Oni Gate Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-7': [   // Turtle Duck — Wind tracker. A mythic carrying legendary
                    // stats (698 hp / 86 atk against Storm Roc's 715 / 87) AND
                    // a weaker kit than that legendary: its best technique was
                    // 132 power to the Roc's 149, so in a bracket of mythics it
                    // measured 22.2%. Its catalog list is deep and thematic —
                    // the tempest crush at the bottom of it is the technique
                    // this species should have been fielding all along.
        { name: 'Heavenfall: Crow Tempest', power: 152, kind: 'crush' },
        { name: 'Gale Slash', power: 118, kind: 'damage' },
        { name: "Heaven's Vortex", power: 96, kind: 'confuse' },
        { name: 'Tengu Sky Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-8': [   // Stormgod Raijin — Lightning assassin, same repair as its
                    // sibling, priced DOWN from it: restoring the piercer at
                    // its authored 172/140 took Raijin to 74.1% against
                    // Worldstorm Dragon's 55.6% on a near-identical kit, so the
                    // statline underneath is doing more work. Its numbers sit
                    // below the Dragon's to land the pair together.
        { name: 'Raijin Claw', power: 126, kind: 'crush' },
        { name: 'Heavenly Piercer', power: 152, kind: 'stun' },
        { name: 'Thundergod Arc', power: 112, kind: 'damage' },
        { name: 'Stormgod Judgement', power: 300, kind: 'damage', signature: true },
    ],

    /*
     * The legendary comfort-band outliers (first surgery 2026-08-12). The four
     * HIGH species shared one engine: a power-0 `slow` that priced at the 10-EN
     * cost floor — persistent control at jab price — spammed from a 480-511 HP
     * statline. That surgery held; these kits are only re-cut to three so the
     * derived utility no longer displaces an authored technique.
     */
    'legendary-8': [    // Storm Lion — Lightning defender. Keeps wall + lash;
                        // the derived utility is Protect, so the barrier stays
                        // as its cheap between-rounds cover.
        { name: 'Storm Lion Maul', power: 118, kind: 'crush' },
        { name: 'Static Lash', power: 96, kind: 'damage' },
        { name: 'Roaring Bulwark', power: 90, kind: 'barrier' },
        { name: "Heaven's Sundering", power: 300, kind: 'damage', signature: true },
    ],
    'legendary-13': [   // Armored Polar Bear — Fire tracker. The plate is a
                        // moment of cover, not a second health bar (second-pass
                        // finding); the derived tracker utility is the slow.
        { name: 'Ember Claw', power: 96, kind: 'damage' },
        { name: 'Pyre Burst', power: 68, kind: 'burn' },
        { name: 'Glacier Guard', power: 58, kind: 'shield' },
        { name: 'Inferno Communion', power: 300, kind: 'damage', signature: true },
    ],
    'legendary-21': [   // Storm Roc — Wind tracker, talons over shackles.
        { name: 'Gale Talons', power: 110, kind: 'damage' },
        { name: 'Skyshear', power: 85, kind: 'wound' },
        { name: 'Roc Screech', power: 70, kind: 'debuff' },
        { name: 'Skytalon: Tempest Dive', power: 300, kind: 'damage', signature: true },
    ],
    'legendary-22': [   // Tempest Pegasus — Wind assassin. Death Mark retired:
                        // a legendary assassin's derived utility is already a
                        // mark, so the slot goes back to the blade that fixed
                        // its round-one problem in the first place.
        { name: 'Wind Slash', power: 96, kind: 'damage' },
        { name: 'Skydance Blades', power: 118, kind: 'damage' },
        { name: 'Lacerate', power: 87, kind: 'wound' },
        { name: 'Skydancer: Gale Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'legendary-25': [   // Storm Wyvern — Lightning tracker: the storm burns, it
                        // does not stall.
        { name: 'Arc Fang', power: 104, kind: 'damage' },
        { name: 'Storm Coil', power: 80, kind: 'dot' },
        { name: 'Force Pulse', power: 89, kind: 'push' },
        { name: "Heaven's Sundering", power: 300, kind: 'damage', signature: true },
    ],
    'standard-19': [ // Mud Toad — Earth sage. The catalog's heal + crush +
                     // lifesteal package let a high-bulk standard stall through
                     // an entire bench team. Keep the patient mud-sage identity,
                     // but make weather/debuff turns cost real finishing tempo.
        { name: 'Mire Bolt', power: 72, kind: 'damage' },
        { name: 'Bog Hex', power: 62, kind: 'debuff' },
        { name: 'Heavy Stone', power: 36, kind: 'crush' },
        { name: "Gaia's Feast", power: 90, kind: 'damage', signature: true },
    ],
    'standard-23': [ // Rock Badger — the strongest species in the full sweep.
                     // Its top-tier bulk no longer also carries two independent
                     // sustain loops; it wins by steady pressure and disruption.
        { name: 'Burrow Breaker', power: 68, kind: 'damage' },
        { name: 'Faultline Feint', power: 58, kind: 'debuff' },
        { name: 'Stone Rake', power: 34, kind: 'crush' },
        { name: "Gaia's Feast", power: 90, kind: 'damage', signature: true },
    ],
    'standard-36': [ // Dust Swift — its original barrier + confuse + derived
                     // Protect gave a defender three setup turns and one weak
                     // attack. Preserve a single brace and restore live pressure.
        { name: 'Dustwing Strike', power: 82, kind: 'damage' },
        { name: 'Gale Peck', power: 58, kind: 'crush' },
        { name: 'Iron Feather', power: 58, kind: 'barrier' },
        { name: 'Gale Render', power: 90, kind: 'damage', signature: true },
    ],
    'standard-47': [ // Dune Armadillo — same sustain stack on almost the same
                     // stat frame as Rock Badger. Sand Shell is tactical cover,
                     // not another full heal layered over weather control.
        { name: 'Dune Roll', power: 70, kind: 'damage' },
        { name: 'Sand Scour', power: 60, kind: 'debuff' },
        { name: 'Shell Ram', power: 35, kind: 'crush' },
        { name: "Gaia's Feast", power: 90, kind: 'damage', signature: true },
    ],
    'rare-21': [    // Frostbite Cub — Water tracker, 79.6% and the strongest
                    // species in the bench format. It stacks three forms of
                    // attrition (a wound haymaker on its better physical axis,
                    // plus slow AND debuff) which compounds over a ~19-round
                    // team fight in a way it never could in the old one-pet
                    // shape. It keeps the identity — the freezing bite that
                    // wears you down — with the haymaker priced back and one of
                    // the two control slots given up for a live blade, so it
                    // has to spend turns killing rather than only grinding.
        { name: 'Riptide Rend', power: 86, kind: 'wound' },
        { name: 'Frostbite Cub Strike', power: 78, kind: 'damage' },
        { name: 'Icefang Rake', power: 70, kind: 'damage' },
        { name: 'Glacier Breaker', power: 240, kind: 'damage', signature: true },
    ],
    'rare-38': [    // Squall Plover — a fragile assassin whose catalog spent
                    // two of three live slots setting up marks/debuffs. Give it
                    // physical finishers on its better axis; the role-derived
                    // pivot still supplies the tactical escape turn.
        { name: 'Squall Dive', power: 118, kind: 'crush' },
        { name: 'Galecut Talons', power: 98, kind: 'wound' },
        { name: 'Crosswind Slash', power: 88, kind: 'damage' },
        { name: 'Cyclone Render', power: 240, kind: 'damage', signature: true },
    ],
};

/** Seal one save/catalog pet into showdown combat form, ceilings applied. */
export function sealShowdownPet(rawInput: Pet, rulesetVersion: ShowdownSession['rulesetVersion'] = 'legacy-v2'): ShowdownPet {
    const selectedTechniques = petBattleTechniques(rawInput, { ruleset: 'competitive-tactics' });
    // Equipped PvP gear stat mods apply to the LIVE stats before sealing —
    // an earned bonus the species normalization must not wash out (it
    // normalizes against the template, so the gear percentage survives).
    // Recalculate from immutable base + committed points at the combat boundary.
    // Stored display stats are server-owned too, but deriving here guarantees a
    // stale snapshot can never enter the ranked engine with impossible numbers.
    const grown = normalizePetGrowth(rawInput as unknown as Record<string, unknown>) as unknown as Pet;
    const raw = applyPetPvpGear(grown);
    const gearDef = petPvpGearById(raw.loadout?.pvp);
    // Reactive charges come from the SAME loadout, through pet-config's own
    // helper — the legacy sims read it at fighter-build time for exactly this
    // reason, and re-deriving the per-effect values here would let the two
    // drift the moment an item is repriced.
    const consumableDef = petConsumableById(raw.loadout?.consumable);
    const rarity = ['standard', 'rare', 'legendary', 'mythic'].includes(String(raw.rarity)) ? String(raw.rarity) : 'standard';
    const level = clampInt(raw.level, 1, 100, 1);
    // Sanitized ONCE here: sealMove stamps it onto every kit technique (per-
    // move elements are what make STAB and synergy real), and the pet record
    // below reuses the same value.
    const element = ELEMENT_OK.has(String(raw.element)) ? String(raw.element) : 'None';
    const formId = rulesetVersion === 'progression-v3' ? petAbilitySpeciesId(raw) ?? raw.templateId : raw.templateId;
    const speciesBalanceVersion = Number(raw.speciesBalanceVersion) || 0;
    const norm = speciesNormalizationMult(formId, String(raw.id), rarity, rulesetVersion, speciesBalanceVersion);
    const overrideKeyEarly = String(formId || raw.id).replace(/-\d{10,}$/, '').split(':')[0];
    // hasOwnProperty, NOT a bare index: a pet id of 'constructor' or
    // '__proto__' otherwise resolves to an inherited Object.prototype member,
    // which reached `.filter` as a function and 500'd the start endpoint.
    const kitOverride = hasOwn(SHOWDOWN_KIT_OVERRIDES, overrideKeyEarly)
        ? SHOWDOWN_KIT_OVERRIDES[overrideKeyEarly]
        : undefined;
    // Overridden kits are authored at correct tier power — normalizing them
    // against the species' OLD broken catalog kit would double-correct.
    const kitNorm = selectedTechniques || kitOverride ? 1 : kitPowerNormalizationMult(raw.templateId, String(raw.id), rarity, speciesBalanceVersion);
    const scaled = (value: unknown, fallback: number) => Math.max(1, Math.round((Number(value) || fallback) * norm));
    const maxHp = clampInt(scaled(raw.hp, 320), 1, petStatCeil(rarity, 'hp'), 320);
    const powerCeil = petJutsuPowerCeil(rarity);

    const sealMove = (j: { name?: unknown; power?: unknown; kind?: unknown; signature?: unknown; element?: unknown; cls?: ShowdownMoveClass }, forcedClass?: ShowdownMoveClass): ShowdownMove => {
        const kindRaw = KNOWN_KINDS.has(String(j.kind)) ? String(j.kind) : 'damage';
        const authored = Number(j.power) || 0;
        // A control/utility technique authored at power 0 prices at the 10-EN
        // stamina floor — persistent disruption for the cost of a breath. That
        // was the engine behind the four HIGH legendaries (round 28) and it is
        // still live on 51 species; on a fragile frame the same slot is simply
        // dead weight. The reference model prices control at real stamina, so an unpriced
        // utility gets a floor before anything else is derived from it.
        const powerIn = authored <= 0 && kindRaw !== 'damage' ? SHOWDOWN_UTILITY_POWER_FLOOR : authored;
        const power = clampInt(Math.round(powerIn * kitNorm), 0, powerCeil, 0);
        const kind = kindRaw;
        const cls = forcedClass ?? j.cls ?? moveClass(kind);
        // Kit techniques are the pet's own element (catalog jutsus carry
        // none of their own) — which is what makes STAB and the synergy
        // partner real properties rather than universal constants.
        const moveElement = ELEMENT_OK.has(String(j.element)) ? String(j.element) : element;
        return {
            name: String(j.name).slice(0, 48),
            power,
            kind,
            cost: moveStaminaCost(power, kind),
            signature: j.signature === true,
            priority: movePriority(power, kind),
            hold: moveHold(power, kind),
            element: moveElement,
            cls,
            ...(synergyPartnerOf(moveElement, cls) ? { synergyElement: synergyPartnerOf(moveElement, cls) } : {}),
        };
    };

    // The authored signature is found on the FULL named list, never on a
    // sliced one: _catalog.ts authors the signature LAST, so an early
    // slice(0,5) silently dropped it for 87 of 140 species and replaced their
    // named finisher ("Lunar Eclipse: Ninetail Requiem") with a generic
    // "<Element> Overdrive".
    const named = jutsuList(kitOverride, raw.jutsus);
    const sigRaw = named.find((j) => j.signature === true);
    // Every pet's battle loadout has the same tactical grammar: a cheap
    // physical Tackle, one support/control move, two elemental attack moves,
    // and the separate signature ultimate. This is derived here so shared
    // catalog moves used by other modes are not rewritten.
    const signatureName = String(sigRaw?.name ?? '');
    const authoredMoves = named.filter((j) => j !== sigRaw && String(j.kind) !== 'move'
        && String(j.name) !== signatureName && String(j.name) !== 'Tackle');
    const role = ROLE_OK.has(String(raw.role)) ? String(raw.role) : 'defender';
    const roleUtility = derivedUtilityFor(role, rarity, element)
        ?? { name: 'Steady Guard', power: 90, kind: 'protect' };
    const tacticalOrder = TACTICAL_PREFERENCE[role] ?? TACTICAL_PREFERENCE.defender;
    const tactical = [...authoredMoves]
        .filter((j) => TACTICAL_KINDS.has(String(j.kind)))
        .sort((a, b) => {
            const rankA = tacticalOrder.indexOf(String(a.kind));
            const rankB = tacticalOrder.indexOf(String(b.kind));
            return (rankA < 0 ? 999 : rankA) - (rankB < 0 ? 999 : rankB);
        })[0] ?? roleUtility;
    const attackMoves = authoredMoves
        .filter((j) => ELEMENTAL_ATTACK_KINDS.has(String(j.kind)) && j !== tactical)
        .sort((a, b) => (Number(b.power) || 0) - (Number(a.power) || 0));
    const pickedAttacks = attackMoves.slice(0, 2);
    const generatedNames = ELEMENTAL_ATTACK_NAMES[element] ?? ELEMENTAL_ATTACK_NAMES.None;
    const usedMoveNames = new Set(authoredMoves.map((j) => String(j.name)));
    while (pickedAttacks.length < 2) {
        const generatedIndex = pickedAttacks.length;
        let name = generatedNames[generatedIndex];
        let suffix = 2;
        while (usedMoveNames.has(name)) name = `${generatedNames[generatedIndex]} ${suffix++}`;
        usedMoveNames.add(name);
        const attackBase = attackMoves.length
            ? Math.min(220, (Number(attackMoves[0].power) || 0) * 0.66)
            : powerCeil * (generatedIndex === 0 ? 0.13 : 0.18);
        pickedAttacks.push({
            name,
            power: Math.max(24, Math.min(powerCeil, Math.round(attackBase))),
            kind: 'damage',
            signature: false,
        });
    }
    const kit = [
        sealMove(tactical),
        ...pickedAttacks.map((move) => sealMove(move, 'special')),
    ];

    const synth = synthesizedSignature({ element: raw.element, name: raw.name }, rarity);
    const signatureMove: ShowdownMove = selectedTechniques
        ? { ...sealMove(selectedTechniques[4]), signature: true, priority: SHOWDOWN_PRIORITY_SUPER, hold: SHOWDOWN_HOLD_SUPER }
        : sigRaw
        ? {
            ...sealMove(sigRaw),
            // Signature power is TIER-DERIVED, full stop; the authored move
            // contributes its NAME (and its element flavour), not its number.
            // This was written as max(authored, synth) back when synth was
            // 230-324 and every authored raw (90-152) sat below it — the max
            // never bound, and the comment said so. Once the synth value came
            // down, the max inverted the intent: authored raws started binding
            // and produced a tail of species whose signature still one-shot a
            // full-HP mirror while everyone else's did not.
            power: synth.power,
            kind: 'damage',
            signature: true,
            priority: SHOWDOWN_PRIORITY_SUPER,
            hold: SHOWDOWN_HOLD_SUPER,
        }
        : synth;

    const defense = clampInt(scaled(raw.defense, 28), 1, petStatCeil(rarity, 'defense'), 28);
    // The stamina pool is a STAT (the reference stamina model): bulk buys endurance.
    // ~65 for a glass cannon, ~78 mid, ~90 for a war tortoise.
    //
    // Resized from an 80-125 band. At the old size a mid-tier technique (26 EN)
    // bought FIVE consecutive casts against a 6.5-round fight — you could throw
    // your best affordable move every single round and only run dry on the last
    // one, which is the definition of a resource that does not bind. At this
    // size the same move buys three, the haymaker buys one at ~63% of the pool
    // (the reference haymaker is 33 STA against a ~50 pool), and the jab stays
    // effectively unlimited because being always-affordable is its entire job.
    // Scaling the ORIGINAL curve (rather than inventing new divisors) keeps the
    // relative spread between a glass cannon and a war tortoise exactly as tuned.
    const maxStamina = Math.round(
        Math.max(80, Math.min(125, 55 + maxHp / 16 + defense / 6)) * SHOWDOWN_STAMINA_POOL_SCALE,
    );
    const promotedMoves = affordable(promoteHeavy([basicStrike(), ...kit], rarity), maxStamina);
    const moves = selectedTechniques ? affordable(selectedTechniques.slice(0, 4).map(move => sealMove({
        ...move, ...(move.kind === 'redirect' ? { kind: 'taunt' } : {}),
    })), maxStamina) : [
        ...promotedMoves.slice(0, 2),
        ...promotedMoves.slice(2).sort((a, b) => (a.hold - b.hold) || (a.cost - b.cost) || (a.power - b.power)),
    ];

    const sealed: ShowdownPet = {
        id: String(raw.id),
        name: String(raw.nickname || raw.name || 'Companion').slice(0, 32),
        ...(typeof raw.templateId === 'string' && raw.templateId ? { templateId: raw.templateId } : {}),
        element,
        role: ROLE_OK.has(String(raw.role)) ? String(raw.role) : 'defender',
        rarity,
        level,
        hp: maxHp,
        maxHp,
        attack: clampInt(scaled(raw.attack, 40), 1, petStatCeil(rarity, 'attack'), 40),
        defense,
        spAttack: Math.max(1, Math.round(clampInt(scaled(raw.attack, 40), 1, petStatCeil(rarity, 'attack'), 40)
            * (ROLE_SPECIAL_LEAN[ROLE_OK.has(String(raw.role)) ? String(raw.role) : 'defender']?.atk ?? 1))),
        spDefense: Math.max(1, Math.round(defense
            * (ROLE_SPECIAL_LEAN[ROLE_OK.has(String(raw.role)) ? String(raw.role) : 'defender']?.def ?? 1))),
        speed: clampInt(scaled(raw.speed, 30), 1, petStatCeil(rarity, 'speed'), 30),
        stamina: maxStamina,
        maxStamina,
        // Battleborn pets enter the arena with meter already burning.
        meter: tableMult(TRAIT_FX.startMeter, String(raw.trait ?? ''), 0),
        ko: false,
        guarding: false,
        benched: false,
        winded: false,
        readiness: 0,
        ...(TRAIT_OK.has(String(raw.trait)) ? { trait: String(raw.trait) } : {}),
        ...(gearDef ? {
            gear: {
                name: gearDef.name,
                ...(gearDef.shieldStartPctOfHp ? { shieldStartPctOfHp: gearDef.shieldStartPctOfHp } : {}),
                ...(gearDef.dotOnHitPctOfAtk ? { dotOnHitPctOfAtk: gearDef.dotOnHitPctOfAtk, dotRounds: gearDef.dotOnHitRounds ?? 2 } : {}),
                ...(gearDef.executeBelowPct ? { executeBelowPct: gearDef.executeBelowPct, executeBonusPct: gearDef.executeBonusPct ?? 0 } : {}),
                ...(gearDef.lastStandBelowPct ? { lastStandBelowPct: gearDef.lastStandBelowPct, lastStandReductionPct: gearDef.lastStandReductionPct ?? 0 } : {}),
                ...(gearDef.lifestealPctOfDamage ? { lifestealPctOfDamage: gearDef.lifestealPctOfDamage } : {}),
            },
        } : {}),
        ...(consumableDef ? {
            consumable: { id: consumableDef.id, name: consumableDef.name, ...petConsumableCharges(raw) },
        } : {}),
        statuses: [],
        // Costs are clamped against THIS pet's own pool. Cost scales with
        // power while the stamina pool scales with BULK, so a glass caster can
        // be handed a technique it can never afford: Eclipse Kitsune (pool 66)
        // carried a promoted haymaker costing 78 — unusable except by
        // overdrafting into the HP chip and a winded round, every single time.
        // It measured 3.7%. SHOWDOWN_COST_MAX assumed the smallest pool in the
        // catalog was 88, which the pool-scale pass made stale. Nothing in a
        // kit may cost more than SHOWDOWN_COST_POOL_FRACTION of a full pool.
        moves,
        signatureMove: { ...signatureMove, cost: 0 },
    };
    return rulesetVersion === 'progression-v3' ? sealProgressionKit(sealed, grown, named) : sealed;
}

/** New entries use authored identities before any legacy kit sorting. */
function sealProgressionKit(pet: ShowdownPet, raw: Pet, authored: Array<{ name?: unknown; power?: unknown; kind?: unknown; signature?: unknown }>): ShowdownPet {
    const saved = petBattleTechniques(raw, { forceProgression: true });
    const progression = resolvePetAbilityProgression<AuthoredPetAbility>({ ...raw, abilities: authored });
    pet.rulesetVersion = 'progression-v3';
    if (progression.speciesId) pet.templateId = progression.speciesId;
    pet.role = progression.role;
    Object.assign(pet, petBattleChannels(pet));
    pet.stamina = pet.maxStamina = petBattleStamina({ role: pet.role, level: pet.level, growthAllocation: (raw as unknown as { growthAllocation?: { guard?: number } }).growthAllocation });
    const rarityScale = ({ standard: 1, rare: 1.05, legendary: 1.1, mythic: 1.1 } as Record<string, number>)[pet.rarity] ?? 1;
    const seal = (ability: ProgressionPetAbility): ShowdownMove => {
        const tier = ability.tier;
        const kind = ability.kind === 'redirect' ? 'taunt' : KNOWN_KINDS.has(ability.kind) ? ability.kind : 'damage';
        const damaging = (KIND_FX[kind]?.mult ?? 1) > 0;
        // A restrained art delivers a clean hit; the full rider is learned later.
        const resolvedKind = tier === 'basic' && damaging ? 'damage' : kind;
        const basePower = tier === 'basic' ? 34 : tier === 'advanced' ? 47 : tier === 'signature' ? 64 : 28;
        const authoredPower = Number(ability.power);
        const authoredLean = Math.max(.9, Math.min(1.1, (authoredPower || 100) / 110));
        const mastery = ability.upgrade === 'offense-mastery' ? 1.08 : 1;
        const power = Math.round(basePower * rarityScale * authoredLean * mastery);
        const support = !damaging || tier === 'utility' || CONTROL_KINDS.has(kind);
        const cost = tier === 'signature' ? 0 : tier === 'basic' ? 18 : tier === 'advanced' ? 32 + (ability.upgrade ? 4 : 0)
            : (kind === 'heal' || CONTROL_KINDS.has(kind) || kind === 'protect' ? 36 : 28) - (ability.upgrade ? 4 : 0);
        const projection = ability as AuthoredPetAbility & { element?: string; cls?: ShowdownMoveClass };
        const moveElement = saved && ELEMENT_OK.has(String(projection.element)) ? String(projection.element) : pet.element;
        const cls = saved && ['physical', 'special', 'status'].includes(String(projection.cls)) ? projection.cls! : moveClass(resolvedKind);
        return {
            name: ability.name, abilityId: ability.abilityId, unlockLevel: ability.unlockLevel,
            ...(ability.upgrade ? { upgrade: ability.upgrade } : {}),
            power, kind: resolvedKind, cost: Math.min(pet.maxStamina, cost), signature: tier === 'signature',
            priority: tier === 'signature' ? SHOWDOWN_PRIORITY_SUPER : tier === 'advanced' ? SHOWDOWN_PRIORITY_HEAVY : movePriority(power, resolvedKind),
            hold: tier === 'signature' ? SHOWDOWN_HOLD_SUPER : 0,
            reuseRounds: support ? 3 : 0, availableAtRound: 0,
            element: moveElement, cls,
            ...(synergyPartnerOf(moveElement, cls) ? { synergyElement: synergyPartnerOf(moveElement, cls) } : {}),
        };
    };
    pet.moves = [{ ...basicStrike(), abilityId: 'universal:tackle', unlockLevel: 1, power: Math.round(22 * rarityScale) },
        ...(saved ?? progression.abilities).filter(ability => !ability.signature).map(ability => seal(ability as ProgressionPetAbility))];
    const signature = progression.allAbilities.filter(ability => ability.signature && ability.unlockLevel <= Math.max(20, pet.level)).at(-1);
    pet.signatureMove = signature ? seal(signature) : { ...pet.signatureMove, abilityId: 'unavailable:signature', unlockLevel: 20 };
    return pet;
}

/** Clamp every technique's cost so a full pool can pay for it. */
function affordable(moves: ShowdownMove[], maxStamina: number): ShowdownMove[] {
    const ceiling = Math.max(SHOWDOWN_COST_MIN, Math.round(maxStamina * SHOWDOWN_COST_POOL_FRACTION));
    return moves.map((m) => (m.cost > ceiling ? { ...m, cost: ceiling } : m));
}

/** Seal one team: the first `format`-size pets field, the rest bench. Live
 *  Pet Arena seals each seat's team on its own (the creator's before the
 *  challenger arrives), so this is exported apart from createShowdownSession. */
export function sealShowdownTeam(
    pets: Pet[],
    format: ShowdownFormat,
    rulesetVersion: NonNullable<ShowdownSession['rulesetVersion']>,
    commitConsumables: boolean,
    journeyPartySize?: 6,
): ShowdownPet[] {
    const size = SHOWDOWN_FORMAT_SIZE[format];
    return pets.slice(0, journeyPartySize ?? SHOWDOWN_MAX_TEAM_ANY).map((raw, i) => {
        const sealed = { ...sealShowdownPet(raw, rulesetVersion), benched: i >= size };
        // Gear proc: Aegis-style start shields raise before round one.
        if (sealed.gear?.shieldStartPctOfHp) {
            sealed.statuses = [{
                kind: 'shield', rounds: 99, bornRound: 0,
                magnitude: Math.round(sealed.maxHp * sealed.gear.shieldStartPctOfHp / 100),
            }];
        }
        // Entering a fight that can PAY commits the one-use item, the same
        // way summoning into a PvE fight does (api/pet/_progress.ts). A
        // practice fight keeps it: the charges still fire, so a build can
        // be tested, but burning a 1,600-ryo item for a mode that pays
        // nothing would make equipping one strictly irrational.
        if (commitConsumables && sealed.consumable) sealed.consumableSpent = true;
        return sealed;
    });
}

export function createShowdownSession(input: {
    sessionId: string;
    playerName: string;
    format: ShowdownFormat;
    tier: ShowdownTier;
    seed: number;
    playerPets: Pet[];
    enemyPets: Pet[];
    journeyPartySize?: 6;
    enemyTeamName: string;
    /** Whether a WIN from this session may pay. Sealed here at start so the
     *  payout can never be argued from anything the client sends later. The
     *  paid Coliseum entry (`arena` in api/pet/showdown.ts) passes true and
     *  burns the items this commits (showdownConsumableSpends); practice,
     *  Hollow Gate, wanderer and the other unpaid entries pass false. */
    rewardEligible: boolean;
    /** Live player-vs-player. Arms the endpoint's 45s command timer. Pet Arena
     *  rooms pass true; AI entries omit it. */
    pvp?: boolean;
    damageRules?: ShowdownSession['damageRules'];
    rulesetVersion?: ShowdownSession['rulesetVersion'];
    /** Live entries pass true. Stored-input replays never do, so their
     *  re-derived fights stay byte-identical. Ignored outside progression-v3. */
    partnerRules?: boolean;
    playerChoosesReserve?: true;
    animalSlipsAway?: true;
}): ShowdownSession {
    const rulesetVersion = input.rulesetVersion ?? (input.damageRules === 'legacy-v1' ? 'legacy-v2' : 'progression-v3');
    const sealTeam = (pets: Pet[], commitConsumables: boolean): ShowdownPet[] =>
        sealShowdownTeam(pets, input.format, rulesetVersion, commitConsumables);
    return {
        sessionId: input.sessionId,
        damageRules: input.damageRules ?? 'response-v2',
        rulesetVersion,
        ...(rulesetVersion === 'progression-v3' ? { participationIds: [] } : {}),
        ...(rulesetVersion === 'progression-v3' && input.partnerRules === true ? { partnerRules: true } : {}),
        ...(input.playerChoosesReserve === true ? { playerChoosesReserve: true as const } : {}),
        ...(input.animalSlipsAway === true ? { animalSlipsAway: true as const } : {}),
        playerName: input.playerName,
        format: input.format,
        tier: input.tier,
        round: 0,
        rng: input.seed | 0,
        finished: false,
        outcome: null,
        sealedOpponentLevel: clampInt(Math.max(1, ...input.enemyPets.map((p) => Number(p.level) || 1)), 1, 100, 1),
        rewardEligible: input.rewardEligible === true,
        pvp: input.pvp === true,
        enemyTeamName: input.enemyTeamName,
        player: input.journeyPartySize && !input.rewardEligible
            ? sealShowdownTeam(input.playerPets,input.format,rulesetVersion,false,input.journeyPartySize)
            : sealTeam(input.playerPets, input.rewardEligible === true),
        // AI pets are built from the catalog, not from a save, so there is no
        // inventory behind their loadout and nothing to burn.
        // A journey trainer may also bring six. Paid fights keep the usual cap.
        enemy: input.journeyPartySize && !input.rewardEligible
            ? sealShowdownTeam(input.enemyPets, input.format, rulesetVersion, false, input.journeyPartySize)
            : sealTeam(input.enemyPets, false),
        createdAt: Date.now(),
    };
}

/**
 * The player-side battle consumables this session COMMITTED — the pets whose
 * `loadout.consumable` must be struck from the save, exactly as
 * applyPetSummonCost does it for the PvE summon path (`delete
 * loadout.consumable`, reporting which id was spent).
 *
 * The engine is pure and never writes a save; the endpoint that owns the save
 * lock calls this and does the delete. The paid Coliseum entry does so at
 * admission (api/pet/_showdown-admission.ts spendShowdownConsumables); an unpaid
 * session seals rewardEligible=false and this returns EMPTY.
 */
export function showdownConsumableSpends(session: ShowdownSession): Array<{ petId: string; consumableId: string }> {
    return session.player
        .filter((pet): pet is ShowdownPet & { consumable: ShowdownConsumable } =>
            pet.consumableSpent === true && !!pet.consumable)
        .map((pet) => ({ petId: pet.id, consumableId: pet.consumable.id }));
}

// ─── Effective stats ─────────────────────────────────────────────────────────

function statusMult(pet: ShowdownPet, kinds: Record<string, number>): number {
    let mult = 1;
    for (const s of pet.statuses) {
        const m = kinds[s.kind];
        if (m !== undefined) mult *= pet.rulesetVersion === 'progression-v3' && ['buff', 'haste', 'tauntGuard'].includes(s.kind)
            && Number.isFinite(s.magnitude) ? Math.max(1, Math.min(1.3, s.magnitude)) : m;
    }
    return mult;
}

/*
 * In-combat TRAIT effects. Trait stat bonuses are already baked into stored
 * stats at acquisition (applyOwnedPetTrait); these are the live-combat
 * behaviors on top — deterministic, one identity beat per trait. Ultras
 * (Fateweaver / Hollowborn / Boonbringer) get the bigger swings.
 */
const TRAIT_FX = {
    damageOut: { Aggressive: 1.06, Fateweaver: 1.08 } as Record<string, number>,
    meterGain: { Loyal: 1.2, Fateweaver: 1.1 } as Record<string, number>,
    speed: { Swift: 1.08 } as Record<string, number>,
    /** Guardian blocks harder than the standard guard. */
    guardMult: { Guardian: 0.42 } as Record<string, number>,
    /** Lucky shifts the damage roll window upward (+3%). */
    varianceShift: { Lucky: 0.03 } as Record<string, number>,
    /** Battleborn enters the arena with meter already burning. */
    startMeter: { Battleborn: 25 } as Record<string, number>,
    /** Hollowborn drinks a slice of every hit it lands. */
    lifedrainPct: { Hollowborn: 0.08 } as Record<string, number>,
    /** Boonbringer amplifies the ally-synergy bonus it benefits from. */
    synergyMult: { Boonbringer: 1.2 } as Record<string, number>,
};
/** Every trait the engine recognizes — the seal allowlist. */
const TRAIT_OK: ReadonlySet<string> = new Set(
    Object.values(TRAIT_FX).flatMap((table) => Object.keys(table)),
);
/** Roles come from the shared role taxonomy, never a hardcoded list. */
const ROLE_OK: ReadonlySet<string> = new Set(['defender', 'tracker', 'assassin', 'sage']);
const traitOf = (p: ShowdownPet): string => p.trait ?? '';

const effAttack = (p: ShowdownPet) => p.attack * statusMult(p, { buff: 1.25, debuff: 0.8, burn: 0.9 });
const effDefense = (p: ShowdownPet) => p.defense * statusMult(p, { crush: 0.8, tauntGuard: 1.2 });
// The special axis wears the same combat modifiers — buffs, burns and armour
// shred are whole-pet conditions here, not per-axis ones. Older sealed
// sessions (mid-flight across a deploy) predate the fields; fall back to the
// physical pair so a live fight never divides by undefined.
const effSpAttack = (p: ShowdownPet) => (p.spAttack || p.attack) * statusMult(p, { buff: 1.25, debuff: 0.8, burn: 0.9 });
const effSpDefense = (p: ShowdownPet) => (p.spDefense || p.defense) * statusMult(p, { crush: 0.8, tauntGuard: 1.2 });
const effSpeed = (p: ShowdownPet) => p.speed * statusMult(p, { haste: 1.25, slow: 0.75, movelock: 0.7 }) * tableMult(TRAIT_FX.speed, traitOf(p));
export const showdownPetSpeed = (pet: ShowdownPet): number => effSpeed(pet);

function elementMult(attacker: string, defender: string): number {
    if (SHOWDOWN_ELEMENT_BEATS[attacker] === defender) return SHOWDOWN_ELEMENT_ADVANTAGE;
    if (SHOWDOWN_ELEMENT_BEATS[defender] === attacker) return SHOWDOWN_ELEMENT_DISADVANTAGE;
    return 1;
}

/** The element that COUNTERS this one (the K where K beats E) — the wheel run
 *  backwards. Sun boosts Fire and weakens Water because Water counters Fire;
 *  our weather uses the same relationship. */
export function elementCounteredBy(element: string): string | undefined {
    for (const [beater, beaten] of Object.entries(SHOWDOWN_ELEMENT_BEATS)) {
        if (beaten === element) return beater;
    }
    return undefined;
}

/** Weather's damage multiplier for a move of `offenseElement`. Neutral moves
 *  (the basic jab) are deliberately weather-proof — the same safe out they are
 *  against the wheel. */
export function weatherDamageMult(weather: ShowdownWeather | undefined, offenseElement: string): number {
    if (!weather || offenseElement === 'None') return 1;
    if (offenseElement === weather.element) return SHOWDOWN_WEATHER_BOOST;
    if (offenseElement === elementCounteredBy(weather.element)) return SHOWDOWN_WEATHER_DAMPEN;
    return 1;
}

/** Per-element weather names — the flavour the banner and the deck show. */
export const WEATHER_NAME: Readonly<Record<string, string>> = Object.freeze({
    Fire: 'Heat Haze',
    Water: 'Downpour',
    Wind: 'Gale Front',
    Earth: 'Duststorm',
    Lightning: 'Thunderhead',
});

/*
 * ── The variety pass ────────────────────────────────────────────────────────
 * The catalog is damage-heavy by construction, while many individual species
 * have incomplete battle kits. Fights therefore need one deliberate tactical
 * option as well as two clearly elemental attacks.
 *
 * Rather than rewrite 145 catalog kits — the standing rule is DERIVE AT SEAL,
 * because those same jutsus drive the arena, Hollow Gate and the war modes —
 * every pet is handed ONE tactical technique keyed to its role, named
 * for its element and priced for its rarity. Authored support moves are kept
 * when they fit the role; missing tactical or attack slots are derived at seal.
 *
 * Role reading: defenders block, sages command the sky, assassins prepare,
 * trackers cripple. Legendary and mythic tiers graduate to the harder version
 * of their family (mark instead of buff, slow instead of debuff), so rarity
 * shows up as a tactical upgrade rather than only a bigger number.
 */
const UTILITY_NAMES: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
    protect: { Fire: 'Ember Bulwark', Water: 'Tidewall', Wind: 'Gale Bulwark', Earth: 'Stonewall', Lightning: 'Storm Bulwark' },
    buff: { Fire: 'Kindle', Water: 'Swell', Wind: 'Updraft', Earth: 'Bedrock Stance', Lightning: 'Overcharge' },
    mark: { Fire: 'Cinder Mark', Water: 'Deepmark', Wind: 'Windmark', Earth: 'Fault Line', Lightning: 'Arc Mark' },
    debuff: { Fire: 'Searing Glare', Water: 'Undertow', Wind: 'Windshear', Earth: 'Sandblind', Lightning: 'Static Snare' },
    slow: { Fire: 'Ashfall', Water: 'Mire', Wind: 'Dead Air', Earth: 'Quagmire', Lightning: 'Grounding Field' },
    barrier: { Fire: 'Ember Ward', Water: 'Tide Ward', Wind: 'Gale Ward', Earth: 'Stone Ward', Lightning: 'Storm Ward' },
    heal: { Fire: 'Warm Mend', Water: 'Tidal Mend', Wind: 'Zephyr Mend', Earth: 'Deeproot Mend', Lightning: 'Charge Mend' },
    haste: { Fire: 'Emberstep', Water: 'Tidestep', Wind: 'Windstep', Earth: 'Stonestep', Lightning: 'Arcstep' },
    wound: { Fire: 'Scorch Rend', Water: 'Riptide Rend', Wind: 'Galecut', Earth: 'Gravel Rend', Lightning: 'Arc Rend' },
    pivot: { Fire: 'Ember Feint', Water: 'Undertow Feint', Wind: 'Slipstream', Earth: 'Duststep', Lightning: 'Flashfeint' },
});

const HIGH_TIERS: ReadonlySet<string> = new Set(['legendary', 'mythic']);

/** The derived tactical move for a pet: its kind, its flavour name and power. */
export function derivedUtilityFor(role: string, rarity: string, element: string, authoredKinds: readonly string[] = []): { name: string; kind: string; power: number } | null {
    if (element === 'None' || !hasOwn(WEATHER_NAME, element)) return null;
    const high = HIGH_TIERS.has(rarity);
    let kind = role === 'defender' ? 'protect'
        : role === 'sage' ? 'weather'
        : role === 'assassin' ? (high ? 'mark' : 'buff')
        : (high ? 'slow' : 'debuff');
    // Never hand a pet a second copy of something it already carries: an
    // authored mark plus a derived mark is a wasted slot (25 species did
    // exactly this). Fall back through the same role's other family, then to
    // the universally useful ones.
    if (authoredKinds.includes(kind)) {
        const alternates = role === 'defender' ? ['barrier', 'protect', 'buff']
            : role === 'sage' ? ['heal', 'weather', 'buff']
            : role === 'assassin' ? (high ? ['mark', 'buff', 'haste'] : ['buff', 'mark', 'haste'])
            : (high ? ['debuff', 'slow', 'wound'] : ['slow', 'debuff', 'wound']);
        kind = alternates.find((k) => !authoredKinds.includes(k)) ?? kind;
    }
    const name = kind === 'weather'
        ? WEATHER_NAME[element]
        : (UTILITY_NAMES[kind]?.[element] ?? 'Focus');
    // Power on a status technique buys its stamina cost and its magnitude, not
    // a hit. Kept modest so a utility turn is a real tempo trade.
    const power = kind === 'pivot' ? 100
        : kind === 'protect' ? 90
        : kind === 'weather' ? 70
        : kind === 'mark' ? 95
        : kind === 'slow' ? 105
        : kind === 'buff' ? 120
        : kind === 'barrier' ? 100
        : kind === 'heal' ? 110
        : kind === 'haste' ? 105
        : kind === 'wound' ? 100
        : 110;
    return { name, kind, power };
}

// ─── Round resolution ────────────────────────────────────────────────────────

type Side = 'player' | 'enemy';


/** Living FIELD pets — the ones who can act and be targeted. */
function sideOfPet(session: ShowdownSession, pet: ShowdownPet): Side {
    return session.player.some(p => p.id === pet.id) ? 'player' : 'enemy';
}

/** Whether `pet` has a living, fielded ally of `partnerRole` under sealed
 *  partner rules. Matched by id, so the AI's cloned forecasts agree with the
 *  engine. Exported for the AI's support scoring. */
export function showdownPartnerBondActive(session: ShowdownSession, pet: ShowdownPet, partnerRole: string): boolean {
    if (!session.partnerRules || pet.ko || pet.benched) return false;
    return livingOf(session, sideOfPet(session, pet)).some(ally => ally.id !== pet.id && ally.role === partnerRole);
}

function livingOf(session: ShowdownSession, side: Side): ShowdownPet[] {
    return (side === 'player' ? session.player : session.enemy).filter((p) => !p.ko && !p.benched);
}

/** Living team members including the bench — the defeat check counts these. */
function livingTeam(session: ShowdownSession, side: Side): ShowdownPet[] {
    return (side === 'player' ? session.player : session.enemy).filter((p) => !p.ko);
}

function hasStatus(pet: ShowdownPet, kind: string): boolean {
    return pet.statuses.some((s) => s.kind === kind);
}

const sideOf = (session: ShowdownSession, pet: ShowdownPet): Side =>
    session.player.includes(pet) ? 'player' : 'enemy';

/*
 * Reactive-charge beats. These are pushed into a REACTIONS list rather than
 * straight into the script, because the trigger's own event (the action, the
 * dot tick, the confusion hit) is written after its numbers are known — a
 * charge appended eagerly would narrate the save before the blow that needed
 * saving from. Every call site drains its reactions immediately after the beat
 * that produced them.
 */
function pushConsumableEvent(
    session: ShowdownSession,
    pet: ShowdownPet,
    effect: PetConsumableEffectName,
    reactions: ShowdownEvent[] | undefined,
    landed: { targetId?: string; damage?: number; heal?: number; ko?: boolean } = {},
): void {
    if (!reactions || !pet.consumable) return;
    reactions.push({
        t: 'consumable',
        petId: pet.id,
        side: sideOf(session, pet),
        effect,
        itemName: pet.consumable.name,
        targetId: landed.targetId ?? pet.id,
        damage: landed.damage ?? 0,
        heal: landed.heal ?? 0,
        ko: landed.ko === true,
        spent: pet.consumableSpent === true,
    });
}

/** What a Cleansing Incense answers: the poisons and burns, and the three
 *  turn-denial effects. Buffs and the steadfast immunity are untouched — the
 *  charge is a panic button, not a board wipe. */
const CLEANSABLE_STATUS = new Set(['burn', 'wound', 'freeze', 'confuse', 'stun']);

export function addStatus(
    session: ShowdownSession,
    pet: ShowdownPet,
    kind: string,
    rounds: number,
    magnitude: number,
    reactions?: ShowdownEvent[],
): void {
    const progression = session.rulesetVersion === 'progression-v3';
    if (progression && CONTROL_KINDS.has(kind) && pet.statuses.some(s => s.kind === 'steadfast' || CONTROL_KINDS.has(s.kind))) return;
    // CLEANSE charge: the first poison or control effect that would land is
    // burned off along with everything already stuck to the pet, and never
    // applies at all.
    const charges = pet.consumable;
    if (charges && charges.cleanse > 0 && CLEANSABLE_STATUS.has(kind)) {
        charges.cleanse -= 1;
        pet.statuses = pet.statuses.filter((s) => !CLEANSABLE_STATUS.has(s.kind));
        pushConsumableEvent(session, pet, 'cleanse', reactions);
        return;
    }
    // Reference status interactions: fire thaws, frost smothers, a burst of speed
    // shakes the slow off. Runs BEFORE the condition cap so a thaw never
    // evicts an unrelated condition to make room for the burn that caused it.
    const cancels = SHOWDOWN_STATUS_CANCELS[kind];
    if (cancels?.length) {
        pet.statuses = pet.statuses.filter((s) => !cancels.includes(s.kind));
    }
    const existing = pet.statuses.find((s) => s.kind === kind);
    if (existing) {
        existing.rounds = progression && kind === 'shield' ? rounds : Math.max(existing.rounds, rounds);
        existing.magnitude = progression && kind === 'shield' ? magnitude : Math.max(existing.magnitude, magnitude);
        existing.bornRound = session.round;
        if (progression && kind === 'shield') existing.expiresAfterRound = session.round + 1;
        return;
    }
    pet.statuses.push({ kind, rounds, magnitude, bornRound: session.round, ...(progression && kind === 'shield' ? { expiresAfterRound: session.round + 1 } : {}) });
    if (progression && CONTROL_KINDS.has(kind)) pet.statuses.push({ kind: 'steadfast', rounds: 3, magnitude: 1, bornRound: session.round });
    // The reference two-condition rule: a third CONDITION evicts the oldest. The
    // absorb pools (shield/barrier/absorb) and the taunt bookkeeping are board
    // state, not conditions, and never count against or fall to the cap —
    // The reference model itself puts barriers outside the status system.
    const isCondition = (s: { kind: string }) =>
        s.kind !== 'shield' && s.kind !== 'barrier' && s.kind !== 'absorb' && s.kind !== 'tauntGuard' && !(progression && s.kind === 'steadfast');
    const conditions = pet.statuses.filter(isCondition);
    if (conditions.length > SHOWDOWN_MAX_STATUSES) {
        const oldest = conditions.reduce((a, b) => (b.bornRound < a.bornRound ? b : a));
        pet.statuses = pet.statuses.filter((s) => s !== oldest);
    }
}

function gainMeter(pet: ShowdownPet, amount: number): void {
    if (pet.ko) return;
    const traitMult = tableMult(TRAIT_FX.meterGain, traitOf(pet));
    pet.meter = Math.min(SHOWDOWN_METER_MAX, Math.round(pet.meter + amount * traitMult));
}

/** Absorb pools (shield/barrier/absorb) soak damage first. Returns unabsorbed. */
function soakThroughShields(pet: ShowdownPet, damage: number): number {
    let remaining = damage;
    for (const s of pet.statuses) {
        if (remaining <= 0) break;
        if (s.kind === 'shield' || s.kind === 'barrier' || s.kind === 'absorb') {
            const soaked = Math.min(s.magnitude, remaining);
            s.magnitude -= soaked;
            remaining -= soaked;
        }
    }
    pet.statuses = pet.statuses.filter((s) => !((s.kind === 'shield' || s.kind === 'barrier' || s.kind === 'absorb') && s.magnitude <= 0));
    return remaining;
}

/** Whether `damage` would knock the pet out once its absorb pools have soaked it. */
function wouldFall(pet: ShowdownPet, damage: number): boolean {
    const pool = pet.statuses.reduce((sum, s) => s.kind === 'shield' || s.kind === 'barrier' || s.kind === 'absorb' ? sum + s.magnitude : sum, 0);
    return Math.round(Math.max(0, damage - pool)) >= pet.hp;
}

function applyDamage(
    session: ShowdownSession,
    target: ShowdownPet,
    amount: number,
    grantMeter = true,
    reactions?: ShowdownEvent[],
): { dealt: number; ko: boolean } {
    if (amount > 0 && !target.benched) markParticipation(session, target);
    const soaked = soakThroughShields(target, Number.isFinite(amount) ? amount : 0);
    let dealt = Number.isFinite(soaked) ? Math.max(0, Math.round(soaked)) : 0;
    const charges = target.consumable;
    // ENDURE charge: one otherwise-lethal blow leaves the pet standing at 1 HP.
    // Sits AFTER the shield soak (a hit the shield ate was never lethal) and
    // trims `dealt` itself, so the figure on the wire is the figure the client
    // subtracts off the bar.
    if (charges && charges.endure > 0 && dealt >= target.hp && target.hp > 1) {
        dealt = target.hp - 1;
        charges.endure -= 1;
        pushConsumableEvent(session, target, 'endure', reactions);
    }
    // The Academy ambush's tutorial fight: the player's side holds at 1 HP.
    if (session.playerCannotFall === true && dealt >= target.hp && session.player.includes(target)) {
        dealt = Math.max(0, target.hp - 1);
    }
    // First Pact wild fights: an animal that took a critical hit this round holds
    // at 1 HP, against that hit and against any burn, wound or self-hit after it.
    if (session.journeyCrit?.sparedRound === session.round && dealt >= target.hp && session.enemy.includes(target)) {
        dealt = Math.max(0, target.hp - 1);
    }
    target.hp = Math.max(0, target.hp - dealt);
    if (target.hp <= 0 && !target.ko) {
        target.ko = true;
        target.statuses = [];
        target.guarding = false;
    }
    // Self-inflicted overdraft chips pass grantMeter=false — bleeding by
    // choice must not FARM the super meter.
    if (dealt > 0 && grantMeter) {
        gainMeter(target, target.guarding ? SHOWDOWN_METER_ON_GUARDED_HIT : SHOWDOWN_METER_ON_HIT_TAKEN);
    }
    // LIFELINE charge: the first drop under the threshold pulls the pet back
    // up. Routed through applyHeal so the late-fight healing decay still binds
    // — an item that ignored attrition would reopen the stall it closes.
    if (charges && charges.lifeline > 0 && !target.ko
        && (target.hp / target.maxHp) * 100 < PET_CONSUMABLE_LIFELINE_THRESHOLD_PCT) {
        const healed = applyHeal(target, target.maxHp * charges.lifeline / 100, attritionRound(session));
        charges.lifeline = 0;
        pushConsumableEvent(session, target, 'lifeline', reactions, { heal: healed });
    }
    return { dealt, ko: target.ko };
}

function markParticipation(session: ShowdownSession, pet: ShowdownPet): void {
    if (session.rulesetVersion !== 'progression-v3' || !session.player.includes(pet)) return;
    session.participationIds ??= [];
    if (!session.participationIds.includes(pet.id)) session.participationIds.push(pet.id);
}

/** The round attrition counts from. A fight without attrition never reaches it. */
function attritionRound(session: ShowdownSession): number {
    return session.animalSlipsAway ? 0 : session.round;
}

function applyHeal(target: ShowdownPet, amount: number, round = 0): number {
    if (target.ko) return 0;
    // Attrition damps healing toward zero. Without this the fight has no
    // termination guarantee at all: two pets that both Rest are a fixed point,
    // and a high-HP pet holding a heal move out-sustains any damage the game
    // can produce. Damage escalation alone does not close that — the heal has
    // to stop.
    const scaled = (Number.isFinite(amount) ? amount : 0) * showdownHealScale(round);
    const safe = scaled;
    const halved = hasStatus(target, 'wound') ? Math.round(safe * 0.5) : safe;
    const healed = Math.min(target.maxHp - target.hp, Math.max(0, Math.round(halved)));
    target.hp += healed;
    return healed;
}

/** Global damage pace. Tuned with scripts/showdown-balance.mjs: at 1.0 the
 * average same-rarity duel ran 12+ rounds and 56% of games timed out unresolved
 * (attrition meta — burst roles starved, chip roles dominated; this era had a
 * round-cap judge, since deleted). 2.2 lands the typical KO in 6-9 rounds. */
// Damage magnitude for the A/D RATIO formula below. History: the original
// atk²/(atk+def) shape gave attack ~3x the marginal value of defense, which
// made defense TRAINING a bad buy — switched to the classic monster battler's pure-ratio shape
// (damage ∝ atk/def) where attack, defense, and hp all carry equal marginal
// weight, so every training focus is a real choice. REF_DEF anchors the
// magnitude so a typical mid-game hit lands in the same range as before.
const DAMAGE_SCALE = 4.8;
const REF_DEF = 52;
/** Assassin execute instinct: bonus damage against bloodied targets — the
 * burst identity the role's glass-cannon statline pays for. */
const ASSASSIN_EXECUTE_HP = 0.4;
const ASSASSIN_EXECUTE_MULT = 1.15;

/** Role identity pricing. The catalog statlines were balanced for the
 * continuous sims, where a tracker paid for its superior hp/atk/speed with
 * kiting-range behavior and an assassin earned burst through positioning.
 * Turn-based combat has neither, so the engine restores the price mechanically:
 * trackers hit lighter per action, assassins hit far harder (plus the execute
 * below), sages swing harder and heal stronger (sageHealMult). Tuned against
 * scripts/showdown-balance.mjs until every role sits in the 40-60% band. */
// Re-fitted for the sealed Tackle + tactical + two elemental-attack kit. With
// two of three regular attacks on the role-derived special axis, the previous
// attack-only tuning left defender at 33% and pushed sage above 60%. These
// multipliers price that fixed combat mix; do not tune them against the older
// three-authored-attack kit.
const ROLE_DAMAGE_MULT: Record<string, number> = {
    tracker: 0.91,
    assassin: 1.02,
    sage: 1.14,
    defender: 1.23,
};
const SAGE_HEAL_MULT = 1.15;

/** Element identity pricing, same reasoning as the role table: the catalog's
 * Earth/Lightning species carry ~15% higher statlines than Fire/Water (paid
 * for in the continuous sims by mechanics that no longer exist), and the
 * atk²-scaled formula amplifies the gap. Fire burns hotter, stone hits duller.
 * Tuned against scripts/showdown-balance.mjs. */
/** Explicit rarity-tier damage ladder. The RATIO damage formula cancels
 *  uniform stat inflation (a mythic's +11% to both atk and def leaves atk/def
 *  unchanged), so cross-tier superiority must be granted deliberately — this
 *  is the progression knob that keeps a mythic feeling mythic. */
const RARITY_DAMAGE_TIER: Record<string, number> = {
    standard: 1,
    rare: 1.06,
    legendary: 1.09,
    mythic: 1.18,
};

/* RE-FITTED 2026-08-11 from measured win rates, on the same reasoning as the
 * role table above: these are statline normalizations, and after the signature
 * nerf, the pool resize and the removal of the timing multiplier they were
 * pricing a game that no longer exists. Expressed as concrete values rather
 * than a compression factor so the next re-fit starts from what is actually
 * running.
 *
 * RE-FITTED AGAIN 2026-08-11 after BUDGET_DAMPING moved 0.6 -> 0.78: that
 * constant rescales every species' statline, so a table fitted against the old
 * damping was pricing the wrong stats and Fire came out at 60.6%. This pass
 * moved BOTH sides, because holding the taken side fixed is what let Fire
 * accumulate a double advantage in the first place — it had the highest damage
 * multiplier AND the lowest damage taken, so it hit hardest and was hit least.
 * Result: elements now span 47.6-53.4% (was 44.0-60.6%). */
const ELEMENT_DAMAGE_MULT: Record<string, number> = {
    // Re-fitted for the three-pet bench format. An element inherits whatever
    // ROLES its species are built from, and the catalog is not evenly split:
    // 17 of Wind's 28 species are sage or assassin — the two lowest-attack
    // roles — while Water is stacked with trackers. That put Wind at 38.4% and
    // Water at 57.8% once matches got long enough for the difference to
    // compound. The wheel itself (1.5/0.75) and the weather numbers are
    // untouched; this is the identity-pricing table doing what it exists for.
    Fire: 1.07,
    Water: 1.00,
    Wind: 1.20,
    Earth: 0.95,
    Lightning: 0.95,
};
/** Durability side of the same normalization — Fire/Water species carry the
 * lowest hp/def/speed lines, so out-damage alone can't level them. */
const ELEMENT_TAKEN_MULT: Record<string, number> = {
    Fire: 0.95,
    Water: 1.0,
    Wind: 1.01,
    Earth: 1.01,
    Lightning: 0.97,
};

function rawDamage(session: ShowdownSession, attacker: ShowdownPet, defender: ShowdownPet, power: number, extraMult = 1, procs?: string[], move?: { element: string; cls: ShowdownMoveClass }, superCast = false): number {
    // The physical/special split: contact techniques roll ATK vs DEF, casts
    // roll the role-derived special pair. DoT ticks and reflects arrive with
    // no move and keep the physical axis, matching their pre-split numbers.
    const special = move?.cls === 'special';
    const atk = special ? effSpAttack(attacker) : effAttack(attacker);
    const def = special ? effSpDefense(defender) : effDefense(defender);
    const progression = session.rulesetVersion === 'progression-v3';
    const levelScale = progression ? 1 + (attacker.level - 1) * .01 : 1;
    const base = (progression ? 3.2 : DAMAGE_SCALE) * (power / 100) * REF_DEF * (atk / Math.max(1, def)) * levelScale;
    // ±8% in 16 discrete steps — the genre-proven roll (the classic monster battler's 85-100 band):
    // wide enough that lethal isn't fully solvable, narrow enough to plan around.
    // Lucky shifts the whole window up.
    const variance = 0.92 + tableMult(TRAIT_FX.varianceShift, traitOf(attacker), 0) + Math.floor(nextRand(session) * 16) * 0.01;
    // The wheel keys off the MOVE's element, not the pet's — which is what
    // makes the neutral basic a real out in a resisted matchup. STAB rides the
    // same property: an own-element technique hits harder.
    const offenseElement = move?.element ?? attacker.element;
    const stab = offenseElement !== 'None' && offenseElement === attacker.element ? SHOWDOWN_STAB_MULT : 1;
    if (stab !== 1) procs?.push('STAB');
    // WEATHER: the standing arena state favours its own element and dampens
    // the element that counters it (sun boosts Fire, weakens Water). Keys off
    // the MOVE's element like the wheel and STAB, so a neutral basic is
    // weather-proof — the same "safe out" the jab already is.
    const weatherMult = weatherDamageMult(session.weather, offenseElement);
    if (weatherMult > 1) procs?.push('WEATHER');
    else if (weatherMult < 1) procs?.push('WEATHERED');
    let mult = elementMult(offenseElement, defender.element) * stab * weatherMult * variance * extraMult
        * tableMult(ROLE_DAMAGE_MULT, attacker.role)
        * tableMult(ELEMENT_DAMAGE_MULT, attacker.element)
        * tableMult(ELEMENT_TAKEN_MULT, defender.element)
        * tableMult(TRAIT_FX.damageOut, traitOf(attacker))
        * tableMult(RARITY_DAMAGE_TIER, attacker.rarity) / tableMult(RARITY_DAMAGE_TIER, defender.rarity);
    // Every named multiplier below is ATTRIBUTED into `procs` so the client can
    // say WHY a number was unusual instead of silently mutating it.
    if (attacker.role === 'assassin' && defender.hp / defender.maxHp < ASSASSIN_EXECUTE_HP) {
        mult *= ASSASSIN_EXECUTE_MULT;
        procs?.push('Execute');
    }
    if (tableMult(TRAIT_FX.damageOut, traitOf(attacker)) !== 1) procs?.push(traitOf(attacker));
    // Gear procs: execute bonus below the line; last-stand damage reduction.
    const gearA = attacker.gear;
    if (gearA?.executeBelowPct && gearA.executeBonusPct
        && defender.hp / defender.maxHp < gearA.executeBelowPct / 100) {
        mult *= 1 + gearA.executeBonusPct / 100;
        procs?.push(gearA.name);
    }
    const gearD = defender.gear;
    if (gearD?.lastStandBelowPct && gearD.lastStandReductionPct
        && defender.hp / defender.maxHp < gearD.lastStandBelowPct / 100) {
        mult *= 1 - gearD.lastStandReductionPct / 100;
        procs?.push(gearD.name);
    }
    // Mark: the stored bonus hit is consumed by the first damage that lands.
    const mark = defender.statuses.find((s) => s.kind === 'mark');
    if (mark) {
        // Hunt (partner rules): an Assassin beside a Tracker cashes it harder.
        const hunt = attacker.role === 'assassin' && showdownPartnerBondActive(session, attacker, 'tracker');
        mult *= hunt ? SHOWDOWN_PARTNER_HUNT_MARK_MULT : 1.25;
        defender.statuses = defender.statuses.filter((s) => s !== mark);
        procs?.push('Mark');
        if (hunt) procs?.push('Partner: Hunt');
    }
    // Bulwark (partner rules): a guarding Defender covers its Assassin partner
    // against direct techniques. Ticks and reflects carry no move and are not covered.
    if (move && defender.role === 'assassin' && session.partnerRules && !defender.ko && !defender.benched
        && livingOf(session, sideOfPet(session, defender)).some(ally => ally.id !== defender.id && ally.role === 'defender' && ally.guarding)) {
        mult *= SHOWDOWN_PARTNER_BULWARK_TAKEN_MULT;
        procs?.push('Partner: Bulwark');
    }
    // Price extreme low-level bursts and all-level ultimates before Guard,
    // so a healthy opponent gets a response and guarding still halves the
    // same hit. The random draw sequence stays intact; the sealed rules choose
    // whether ordinary high-level damage receives the response curve.
    const prepared = !!mark || attacker.statuses.some(status => status.kind === 'buff') || weatherMult > 1;
    if (progression && superCast && prepared && attacker.signatureMove.upgrade === 'signature-mastery') mult *= 1.15;
    const unguarded = base * mult;
    const pace = progression ? paceProgressionTechniqueDamage : session.damageRules === 'response-v2' ? paceShowdownTechniqueDamage : paceLegacyShowdownTechniqueDamage;
    const paced = move ? pace(unguarded, defender.maxHp, attacker.level, defender.level, superCast, prepared) : unguarded;
    // Guardian pets block harder than the standard guard.
    let guard = 1;
    if (defender.guarding) {
        guard = tableMult(TRAIT_FX.guardMult, traitOf(defender), SHOWDOWN_GUARD_MULT);
        if (tableMult(TRAIT_FX.guardMult, traitOf(defender), SHOWDOWN_GUARD_MULT) !== SHOWDOWN_GUARD_MULT) {
            procs?.push(traitOf(defender));
        }
    }
    const out = Math.round(paced * guard);
    // Final NaN backstop: a non-finite result would make hp <= 0 unreachable.
    return Number.isFinite(out) ? Math.max(power > 0 ? 1 : 0, out) : 0;
}

/** Read-only damage forecast for decisions. Cloned state protects RNG, marks,
 * shields and charges from being consumed while considering a move. */
export function estimateShowdownMoveDamage(session: ShowdownSession, attacker: ShowdownPet, defender: ShowdownPet, move: ShowdownMove, superCast = false): number {
    if (SELF_KINDS.has(move.kind) || ['heal', 'weather', 'protect', 'cleanse'].includes(move.kind)) return 0;
    const actor = structuredClone(attacker), target = structuredClone(defender);
    if (session.rulesetVersion === 'progression-v3') {
        // Decisions run before round advancement. Match the next opening's
        // exact status lease and Protect cleanup, retaining every pool or
        // modifier that is still valid during the upcoming action round.
        const retained = (status: ShowdownStatus) => status.kind !== 'protect'
            && (status.expiresAfterRound === undefined || session.round + 1 <= status.expiresAfterRound);
        actor.statuses = actor.statuses.filter(retained);
        target.statuses = target.statuses.filter(retained);
    }
    if (target.statuses.some(status => status.kind === 'protect') || (target.consumable?.dodge ?? 0) > 0) return 0;
    const forecast = { ...session, rng: 0 };
    const factor = KIND_FX[move.kind]?.mult ?? 1;
    const power = Math.round(move.power * factor * (superCast && session.rulesetVersion !== 'progression-v3' ? SHOWDOWN_SUPER_POWER_MULT : 1));
    // Under partner rules the AI also sees the ally element synergy the real
    // hit will get (older sessions keep their original, synergy-blind choices).
    const synergy = session.partnerRules && !!move.synergyElement && livingOf(session, sideOfPet(session, attacker))
        .some(ally => ally.id !== attacker.id && ally.element === move.synergyElement);
    const raw = rawDamage(forecast, actor, target, power, synergy ? tableMult(TRAIT_FX.synergyMult, traitOf(attacker), SHOWDOWN_SYNERGY_MULT) : 1, undefined, move, superCast);
    const shield = target.statuses.filter(s => s.kind === 'shield').reduce((sum, s) => sum + s.magnitude, 0);
    return Math.max(0, Math.round(raw * (1 - (target.consumable?.mitigate ?? 0) / 100)) - shield);
}

/** Retarget through taunt: 2v2+ taunters drag single-target hostiles onto themselves. */
function resolveTarget(session: ShowdownSession, actorSide: Side, requestedId: string): ShowdownPet | null {
    const foes = livingOf(session, actorSide === 'player' ? 'enemy' : 'player');
    if (!foes.length) return null;
    const taunter = foes.find((p) => hasStatus(p, 'taunt'));
    if (taunter) return taunter;
    return foes.find((p) => p.id === requestedId) ?? foes[0];
}

function resolveAllyTarget(session: ShowdownSession, actorSide: Side, requestedId: string, actor: ShowdownPet): ShowdownPet {
    const allies = livingOf(session, actorSide);
    return allies.find((p) => p.id === requestedId) ?? actor;
}

/** Kinds whose status lands on the ACTOR, not the target. Exported so the AI
 *  checks the same pet the engine writes to. */
export const SELF_KINDS = new Set(['buff', 'haste', 'move', 'shield', 'barrier', 'absorb', 'taunt']);
const ALLY_KINDS = new Set(['heal', 'cleanse']);

/** How the action is STAGED — a charge into contact, or a cast from where the
 *  pet stands. Follows the MOVE, not the pet (owner note: "don't have every
 *  attack be a charge — use your logic"): contact kinds close the distance,
 *  elemental casts throw. All offensive signatures cover the enemy formation
 *  and cast in place, even when their damage uses physical stats. Single-target
 *  physical moves and the neutral jab retain contact travel. */
function deliveryFor(move: Pick<ShowdownMove, 'kind' | 'cls' | 'element'>, superCast: boolean): 'melee' | 'ranged' | 'self' {
    // Weather and Protect land on the caster and the board, never across the
    // lane — they stage in place like every other self cast. (The fighter also
    // refuses to dash at a target that is itself, so this is the wire being
    // honest rather than a bug fix.)
    if (move.kind === 'weather' || move.kind === 'protect') return 'self';
    if (SELF_KINDS.has(move.kind) || ALLY_KINDS.has(move.kind)) return 'self';
    // Intent is authoritative even in 1v1 or when every splash victim dodges.
    if (superCast) return 'ranged';
    if (move.cls === 'physical' || move.element === 'None') return 'melee';
    return 'ranged';
}

interface ExecutedAction {
    move: ShowdownMove;
    superCast: boolean;
    targetId: string;
}

function executeMove(
    session: ShowdownSession,
    actor: ShowdownPet,
    actorSide: Side,
    action: ExecutedAction,
    events: ShowdownEvent[],
): void {
    const { move, superCast } = action;
    const kind = move.kind;
    const progression = session.rulesetVersion === 'progression-v3';
    const power = superCast ? Math.round(move.power * (progression ? 1 : SHOWDOWN_SUPER_POWER_MULT)) : move.power;
    const signatureHitScale = KIND_FX[kind]?.mult ?? 1;
    const mastery = petSignatureMastery(move, progression && superCast);
    if (progression && move.reuseRounds) move.availableAtRound = session.round + move.reuseRounds;
    // Reactive-item beats produced anywhere in this resolution, drained after
    // the action event so the script reads blow-then-save.
    const reactions: ShowdownEvent[] = [];
    const teamBudget = progression && superCast ? 1 / (1 + Math.max(0, livingOf(session, actorSide === 'player' ? 'enemy' : 'player').length - 1) * .35) : 1;
    // Sanctuary (partner rules): a Sage's heal and own shield beside a Defender.
    const sanctuary = actor.role === 'sage' && showdownPartnerBondActive(session, actor, 'defender');
    let drainRemaining = actor.maxHp * .1;
    const healFromHit = (amount: number) => {
        const healed = applyHeal(actor, progression ? Math.min(drainRemaining, amount) : amount, attritionRound(session));
        drainRemaining = Math.max(0, drainRemaining - healed);
        return healed;
    };

    // Costs and cooldowns — overexertion is allowed and priced the reference way:
    // the move fires, the pet pays HP for the deficit, and it is winded next
    // round. Push your luck, bleed for it.
    let overexerted = false;
    let overexertDamage = 0;
    if (superCast) {
        actor.meter = 0;
        actor.signatureUsed = true;
    } else {
        if (actor.stamina < move.cost) {
            overexerted = true;
            actor.winded = true;
            const deficit = move.cost - actor.stamina;
            actor.stamina = 0;
            // The chip can KO — overdrafting on your last legs is a real
            // gamble — but it never charges the actor's own super meter.
            //
            // Report what was DEALT, not what was rolled: applyDamage soaks
            // through shields first, so the raw figure was landing on the wire
            // whenever the actor had a barrier up. The client subtracts this
            // straight off the HP bar and derives a KO from it, so a shielded
            // overdraft used to drain the bar by damage that never happened and
            // fire the full KO treatment until the end-of-script reconcile
            // silently undid it. Every other number in this event is the dealt
            // amount; this one is now too.
            overexertDamage = applyDamage(
                session,
                actor,
                Math.round(deficit * SHOWDOWN_OVERDRAFT_HP_PER_POINT),
                false,
                reactions,
            ).dealt;
        } else {
            actor.stamina -= move.cost;
        }
    }
    actor.guarding = false;

    const targets: Extract<ShowdownEvent, { t: 'action' }>['targets'] = [];
    let targetId: string | undefined = actor.id;

    /** Returns false when the blow never landed, so the caller skips the
     *  on-hit rider (a dodged crush must not still lower DEF). */
    const applyOffensiveHit = (target: ShowdownPet, powerScale: number, applied?: string, splash = false): boolean => {
        const charges = target.consumable;
        // DODGE charge: the attack is negated outright — no damage, no rider,
        // and NO target entry, so the client paints the slip from the
        // consumable beat instead of narrating an absorbed hit that never was.
        if (charges && charges.dodge > 0) {
            charges.dodge -= 1;
            pushConsumableEvent(session, target, 'dodge', reactions);
            return false;
        }
        // PROTECT: the block eats the hit whole — no damage, no rider, and the
        // shield holds for the rest of the round (it is a turn-long block, not
        // a one-hit parry, so a 2v2 focus cannot burn through it with the
        // first attacker). Reported as a guarded zero so the client narrates
        // the block instead of silently swallowing the beat.
        if (target.statuses.some((s) => s.kind === 'protect')) {
            targets.push({
                id: target.id, damage: 0, heal: 0, effectiveness: 'neutral',
                guarded: true, ko: false, applied: 'protect',
                ...(splash ? { splash: true } : {}),
            });
            return false;
        }
        const guarded = target.guarding;
        // ally synergy, the real thing: the TECHNIQUE declares its partner
        // element (sealed at derivation — the element it beats; wind fans the
        // fire), and a LIVING fielded ally of that element empowers the cast.
        // Partner-driven, not target-driven, so the lobby can BUILD for it —
        // which is the entire point of synergy in a 2v2. Boonbringers amplify
        // it further; solo formats have no ally, so no bonus.
        const synergy = !!move.synergyElement && livingOf(session, actorSide)
            .some((ally) => ally !== actor && ally.element === move.synergyElement);
        const synergyMult = synergy ? tableMult(TRAIT_FX.synergyMult, traitOf(actor), SHOWDOWN_SYNERGY_MULT) : 1;
        let procs: string[] = [];
        const hitPower = Math.round(power * (progression && superCast ? signatureHitScale : powerScale));
        // First Pact critical hits. Guard, Protect and a dodge all stop them.
        const crit = session.journeyCrit;
        const critChance = crit && actorSide === 'player' && !superCast && !splash && !guarded && hitPower > 0
            ? tableMult(crit.chance, actor.id, 0) : 0;
        const critical = !!crit && critChance > 0 && nextRand(crit) < critChance;
        const diceBefore = session.rng, statusesBefore = target.statuses;
        let dmg = rawDamage(session, actor, target, hitPower, critical ? synergyMult * JOURNEY_CRIT_MULT : synergyMult, procs, move, superCast);
        if (critical) {
            let landed = true;
            if (crit.spareWild && wouldFall(target, dmg)) {
                // Work out the same hit without the critical. rawDamage spends a
                // die and the target's Mark, so both go back first.
                session.rng = diceBefore;
                target.statuses = statusesBefore;
                const plainProcs: string[] = [];
                const plain = rawDamage(session, actor, target, hitPower, synergyMult, plainProcs, move, superCast);
                if (wouldFall(target, plain)) {
                    dmg = plain;
                    procs = plainProcs;
                    landed = false;
                }
            }
            if (landed) {
                procs.push('Critical');
                if (crit.spareWild) crit.sparedRound = session.round;
            }
        }
        if (progression && superCast) dmg = Math.round(dmg * (splash ? .35 : 1) * teamBudget);
        // MITIGATE charge: one softened blow. Applied to the finished roll (so
        // it discounts guard, element and every proc alike) and spent whether
        // or not the hit would have hurt.
        if (charges && charges.mitigate > 0) {
            dmg = Math.max(1, Math.round(dmg * (1 - charges.mitigate / 100)));
            charges.mitigate = 0;
            pushConsumableEvent(session, target, 'mitigate', reactions);
        }
        const { dealt, ko } = applyDamage(session, target, dmg, true, reactions);
        if (dealt > 0) gainMeter(actor, SHOWDOWN_METER_ON_HIT_DEALT);
        // Hollowborn drinks a slice of every hit it lands.
        const drain = tableMult(TRAIT_FX.lifedrainPct, traitOf(actor), 0);
        if (dealt > 0 && drain > 0) {
            healFromHit(dealt * drain);
            procs.push(traitOf(actor));
        }
        // Gear procs on plain strikes: on-hit poison and gear lifesteal.
        const gear = actor.gear;
        if (dealt > 0 && !target.ko && gear?.dotOnHitPctOfAtk && kind === 'damage') {
            const tick = Math.max(1, Math.round(effAttack(actor) * gear.dotOnHitPctOfAtk / 100));
            addStatus(session, target, 'wound', gear.dotRounds ?? 2, progression ? Math.min(Math.round(target.maxHp * .05), tick) : tick, reactions);
            procs.push(gear.name);
        }
        if (dealt > 0 && gear?.lifestealPctOfDamage && kind === 'damage') {
            healFromHit(dealt * gear.lifestealPctOfDamage / 100);
            procs.push(gear.name);
        }
        // THORNS charge: a slice of the blow comes straight back at whoever
        // threw it. Priced off what actually landed, not what was rolled.
        if (dealt > 0 && charges && charges.thorns > 0 && !actor.ko) {
            const reflect = Math.max(1, Math.round(dealt * charges.thorns / 100));
            charges.thorns = 0;
            const back = applyDamage(session, actor, reflect, false, reactions);
            pushConsumableEvent(session, target, 'thorns', reactions, {
                targetId: actor.id, damage: back.dealt, ko: back.ko,
            });
        }
        // The label follows the MOVE's element, same as the roll — a neutral
        // basic must never announce "super effective".
        const eff = elementMult(move.element ?? actor.element, target.element);
        targets.push({
            id: target.id,
            damage: dealt,
            heal: 0,
            effectiveness: eff > 1 ? 'super' : eff < 1 ? 'weak' : 'neutral',
            guarded,
            ko,
            ...(applied ? { applied } : {}),
            ...(synergy && dealt > 0 ? { synergy: true } : {}),
            ...(splash ? { splash: true } : {}),
            ...(procs.length && dealt > 0 ? { procs: [...new Set(procs.filter(Boolean))] } : {}),
        });
        return true;
    };

    if (kind === 'weather') {
        // The board-state setter: the arena takes the caster's element for the
        // next few rounds, overwriting whatever stood before (VGC's rule — the
        // most recent setter wins). No damage, no condition; the whole value is
        // the standing multiplier it leaves behind.
        session.weather = { element: actor.element, until: session.round + SHOWDOWN_WEATHER_ROUNDS - 1 + mastery.weatherExtraRounds };
        targets.push({ id: actor.id, damage: 0, heal: 0, effectiveness: 'neutral', guarded: false, ko: false, applied: 'weather' });
    } else if (kind === 'protect') {
        // The hard block. Leaning on it fails: a pet that protected LAST round
        // gets nothing this round, so it can't be chained into a stall.
        const chained = actor.statuses.some((s) => s.kind === 'protectSpent');
        if (!chained) {
            addStatus(session, actor, 'protect', SHOWDOWN_PROTECT_ROUNDS, 1);
            targets.push({ id: actor.id, damage: 0, heal: 0, effectiveness: 'neutral', guarded: false, ko: false, applied: 'protect' });
        } else {
            targets.push({ id: actor.id, damage: 0, heal: 0, effectiveness: 'neutral', guarded: false, ko: false, applied: 'failed' });
        }
    } else if (kind === 'cleanse') {
        const ally = resolveAllyTarget(session, actorSide, action.targetId ?? actor.id, actor);
        targetId = ally.id;
        const harmful = new Set([...CLEANSABLE_STATUS, 'mark', 'slow', 'debuff', 'root', 'taunt']);
        ally.statuses = ally.statuses.filter(status => !harmful.has(status.kind));
        if (mastery.cleanseResistRounds) addStatus(session, ally, 'steadfast', mastery.cleanseResistRounds, 1);
        targets.push({ id: ally.id, damage: 0, heal: 0, effectiveness: 'neutral', guarded: false, ko: false, applied: 'cleanse' });
    } else if (SELF_KINDS.has(kind)) {
        // Self moves: apply the status to the actor. The stored kind comes
        // from storedStatusKind so the engine and the AI cannot disagree.
        const foes = livingOf(session, actorSide === 'player' ? 'enemy' : 'player');
        const stored = storedStatusKind(kind, session.format, foes.length);
        switch (stored) {
            case 'buff': addStatus(session, actor, 'buff', move.power > 150 ? 3 : 2, mastery.buffMult); break;
            case 'haste': addStatus(session, actor, 'haste', 2, mastery.buffMult); break;
            case 'shield': addStatus(session, actor, 'shield', 2, progression ? Math.round(actor.maxHp * mastery.shieldPct * (sanctuary ? SHOWDOWN_PARTNER_SANCTUARY_MULT : 1)) : Math.max(40, Math.round(power * 1.05))); break;
            case 'taunt': addStatus(session, actor, 'taunt', mastery.tauntRounds, 1); break;
            case 'tauntGuard': addStatus(session, actor, 'tauntGuard', mastery.tauntRounds, mastery.tauntGuardMult); break;
        }
        targets.push({ id: actor.id, damage: 0, heal: 0, effectiveness: 'neutral', guarded: false, ko: false, applied: stored,
            ...(sanctuary && stored === 'shield' && progression ? { procs: ['Partner: Sanctuary'] } : {}) });
    } else if (kind === 'heal') {
        const ally = resolveAllyTarget(session, actorSide, action.targetId, actor);
        targetId = ally.id;
        // power 120 ≈ 17% maxHp, capped at 30% — meaningful against the damage
        // pace without enabling heal-stall (attrition decays this to zero in
        // long fights; see applyHeal). Re-pricing this against the raised
        // DAMAGE_SCALE was tried and reverted: it moved the heal-heavy sage by
        // 0.7pt while pushing judged matches 5.3% -> 8.0%, so sustain is not
        // what holds that role back — its 43 attack is (see ROLE_DAMAGE_MULT).
        const sageBonus = actor.role === 'sage' ? SAGE_HEAL_MULT : 1;
        const healed = applyHeal(ally, ally.maxHp * (progression ? mastery.healPct : Math.min(0.3, (Math.max(60, power) / 700) * sageBonus)) * (sanctuary ? SHOWDOWN_PARTNER_SANCTUARY_MULT : 1), attritionRound(session));
        targets.push({ id: ally.id, damage: 0, heal: healed, effectiveness: 'neutral', guarded: false, ko: false, applied: 'heal',
            ...(sanctuary && healed > 0 ? { procs: ['Partner: Sanctuary'] } : {}) });
    } else {
        const target = resolveTarget(session, actorSide, action.targetId);
        targetId = target?.id;
        if (target) {
            // Signature splash: in team formats the super also washes over every
            // OTHER living foe — collected before the primary hit can KO them.
            const splashTargets = superCast
                ? livingOf(session, actorSide === 'player' ? 'enemy' : 'player').filter((foe) => foe !== target)
                : [];
            switch (kind) {
                case 'damage':
                    applyOffensiveHit(target, 1);
                    break;
                case 'crush':
                    if (applyOffensiveHit(target, 1.1, 'crush') && !target.ko) {
                        addStatus(session, target, 'crush', 2, 0.8, reactions);
                    }
                    break;
                case 'lifesteal': {
                    const before = targets.length;
                    applyOffensiveHit(target, 1, 'lifesteal');
                    const dealt = targets[before]?.damage ?? 0;
                    const healed = healFromHit(dealt * (progression ? .25 : .5));
                    if (healed > 0) targets.push({ id: actor.id, damage: 0, heal: healed, effectiveness: 'neutral', guarded: false, ko: false });
                    break;
                }
                case 'dot':
                case 'burn':
                case 'wound': {
                    // 0.82 initial + 2 ticks of 24% ≈ 130% of a plain hit's power
                    // over three rounds — the kind-carrier analysis showed the
                    // old 0.75/0.20 premium still under-paid for the delay (dot
                    // carriers at ~30% win rate, burn ~43%).
                    if (applyOffensiveHit(target, 0.82, kind) && !target.ko) {
                        addStatus(session, target, storedStatusKind(kind), 2, progression ? Math.min(Math.round(target.maxHp * .05), Math.max(1, Math.round(effAttack(actor) * .22))) : Math.round(power * 0.24), reactions);
                    }
                    break;
                }
                case 'stun':
                    if (applyOffensiveHit(target, 0.5, 'stun') && !target.ko && !hasStatus(target, 'steadfast')) {
                        addStatus(session, target, 'stun', 1, 1, reactions);
                    }
                    break;
                case 'freeze':
                    if (applyOffensiveHit(target, 0.6, 'freeze') && !target.ko && !hasStatus(target, 'steadfast')) {
                        addStatus(session, target, 'freeze', 1, 1, reactions);
                    }
                    break;
                case 'confuse':
                    if (applyOffensiveHit(target, 0.6, 'confuse') && !target.ko && !hasStatus(target, 'steadfast')) {
                        addStatus(session, target, 'confuse', 2, 1, reactions);
                    }
                    break;
                case 'debuff':
                    if (applyOffensiveHit(target, 0.4, 'debuff') && !target.ko) {
                        addStatus(session, target, 'debuff', 2, 0.8, reactions);
                    }
                    break;
                case 'mark':
                    if (applyOffensiveHit(target, 0.4, 'mark') && !target.ko) {
                        addStatus(session, target, 'mark', 3, 1.25, reactions);
                    }
                    break;
                case 'slow':
                    if (applyOffensiveHit(target, KIND_FX.slow.mult, 'slow') && !target.ko) {
                        addStatus(session, target, storedStatusKind(kind), KIND_FX.slow.rounds, 0.75, reactions);
                    }
                    break;
                case 'movelock':
                    // A ROOT. It used to be an alias of `slow` — same power,
                    // same duration, same blurb — so twelve species carried a
                    // "movelock" that was a duller copy of a move the game
                    // already had, and the client's own status table noted the
                    // kind was unreachable because the engine renamed it away.
                    // A root is positional in origin, but unlike push/pull it
                    // has an exact slot-game meaning: you cannot leave. That
                    // only became worth having once push/pull made the bench a
                    // real resource — now the two answer each other, and a trap
                    // denies the rotation a cornered pet is counting on.
                    // Deliberately does NOT stop a FORCED rotation: being
                    // trapped means you cannot walk away, not that you cannot
                    // be thrown.
                    if (applyOffensiveHit(target, KIND_FX.movelock.mult, 'movelock') && !target.ko) {
                        addStatus(session, target, 'movelock', KIND_FX.movelock.rounds, 1, reactions);
                    }
                    break;
                case 'pivot': {
                    // HIT AND RUN. push/pull rotate the FOE; pivot rotates the
                    // ACTOR. This is the answer to a measured problem: in a
                    // three-pet format the glass cannon kills one thing and
                    // dies, while a grinder chews through the whole team —
                    // assassins sat at 37.9% against trackers at 62.4%. Both
                    // The classic monster battler and the reference model solve it the
                    // same way: let the frail attacker trade and leave before
                    // the answer lands.
                    applyOffensiveHit(target, KIND_FX.pivot.mult, kind);
                    const myTeam = session.player.includes(actor) ? session.player : session.enemy;
                    const mySide: Side = myTeam === session.player ? 'player' : 'enemy';
                    const reserves = myTeam.filter((p) => p.benched && !p.ko);
                    if (!actor.ko && reserves.length) {
                        // The HEALTHIEST reserve steps in — a pivot is a
                        // withdrawal behind a fresh body, and picking it
                        // automatically keeps the command shape a plain move.
                        const inbound = reserves.reduce((best, p) => (
                            p.hp / Math.max(1, p.maxHp) > best.hp / Math.max(1, best.maxHp) ? p : best
                        ));
                        actor.benched = true;
                        actor.guarding = false;
                        actor.statuses = actor.statuses.filter((s) => s.kind !== 'taunt' && s.kind !== 'tauntGuard');
                        inbound.benched = false;
                        events.push({ t: 'switch', side: mySide, outId: actor.id, inId: inbound.id, reinforcement: false });
                    }
                    break;
                }
                case 'push':
                case 'pull':
                    // FORCED ROTATION. These two came from the board arena,
                    // where a shove or a grapple moved a body across the field.
                    // Showdown has no positions, so they resolved as the same
                    // near-max hit with a hidden stamina rider. The bench is the
                    // only spatial axis this mode has, so it is the one they act
                    // on: push throws the active pet out for a RANDOM reserve,
                    // pull hooks in the reserve the ATTACKER wants to fight.
                    // Both leave the target's queued command dead — the actor
                    // loop skips benched pets — which is the real cost.
                    if (applyOffensiveHit(target, KIND_FX[kind].mult, kind) && !target.ko) {
                        const targetTeam = session.player.includes(target) ? session.player : session.enemy;
                        const targetSide: Side = targetTeam === session.player ? 'player' : 'enemy';
                        const reserves = targetTeam.filter((p) => p.benched && !p.ko);
                        if (reserves.length) {
                            const inbound = kind === 'push'
                                ? reserves[Math.floor(nextRand(session) * reserves.length)]
                                : reserves.reduce((weakest, p) => (
                                    p.hp / Math.max(1, p.maxHp) < weakest.hp / Math.max(1, weakest.maxHp) ? p : weakest
                                ));
                            target.benched = true;
                            target.guarding = false;
                            // Field-presence effects end when the body leaves —
                            // identical to a voluntary switch, so a taunt can
                            // never outlive the pet holding the field.
                            target.statuses = target.statuses.filter((s) => s.kind !== 'taunt' && s.kind !== 'tauntGuard');
                            inbound.benched = false;
                            events.push({ t: 'switch', side: targetSide, outId: target.id, inId: inbound.id, reinforcement: false });
                        } else {
                            // Nothing to rotate to (1v1, or the bench is gone):
                            // the shove only costs them their footing.
                            target.stamina = Math.max(0, target.stamina - SHOWDOWN_ROTATION_NO_BENCH_STAMINA);
                        }
                    }
                    break;
                default:
                    applyOffensiveHit(target, 1);
                    break;
            }
            for (const foe of splashTargets) {
                if (!foe.ko) applyOffensiveHit(foe, progression ? .35 : SHOWDOWN_SUPER_SPLASH_SCALE, undefined, true);
            }
        }
    }

    events.push({
        t: 'action',
        actorId: actor.id,
        actorSide,
        moveName: move.name,
        moveKind: kind,
        // The MOVE's element rides the wire — the VFX tint, the wheel banner
        // and the impact silhouette all follow what was actually thrown.
        element: move.element ?? actor.element,
        delivery: deliveryFor(move, superCast),
        // The haymaker is exactly the move promoteHeavy stamped with a hold and
        // the heavy priority; a jab is the cheap always-affordable opener.
        weight: move.hold > 0 || move.priority <= SHOWDOWN_PRIORITY_HEAVY
            ? 'heavy'
            : move.priority >= SHOWDOWN_PRIORITY_LIGHT ? 'light' : 'normal',
        super: superCast,
        targetId,
        targets,
        staminaAfter: Math.round(actor.stamina),
        meterAfter: Math.round(actor.meter),
        overexerted,
        ...(overexertDamage > 0 ? { overexertDamage } : {}),
    });
    // ...and only now the charges that answered it.
    for (const reaction of reactions) events.push(reaction);
}

function sideDefeated(session: ShowdownSession, side: Side): boolean {
    // The BENCH counts: a wiped field with reserves is a reinforcement moment,
    // not a loss.
    return livingTeam(session, side).length === 0;
}


function finish(session: ShowdownSession, outcome: ShowdownOutcome, events: ShowdownEvent[]): void {
    session.finished = true;
    session.outcome = outcome;
    events.push({ t: 'end', outcome });
}

/** End the fight if a side has no living pet. Outside PvP the enemy side is
 *  checked first, which hands a mutual wipe to the player, as it always has
 *  (sealed replays depend on it). Between two players that would hand the
 *  match to whoever sits in seat A, so a mutual wipe is a draw there. */
function finishIfDefeated(session: ShowdownSession, events: ShowdownEvent[]): void {
    const enemyDown = sideDefeated(session, 'enemy');
    const playerDown = sideDefeated(session, 'player');
    if (session.pvp && enemyDown && playerDown) {
        session.pvpDraw = true;
        finish(session, 'loss', events);
    } else if (enemyDown) finish(session, 'win', events);
    else if (playerDown) finish(session, 'loss', events);
}

/**
 * Resolve one full round: both sides' commands execute in speed order, then
 * end-of-round upkeep (DoTs, status decay, stamina regen).
 */
export function resolveShowdownRound(
    session: ShowdownSession,
    playerCommands: ShowdownCommand[],
    enemyCommands: ShowdownCommand[],
): ShowdownEvent[] {
    const events: ShowdownEvent[] = [];
    if (session.finished) return events;
    if (session.rulesetVersion === 'progression-v3') session.commandFeedback = [];
    session.round += 1;
    events.push({ t: 'roundStart', round: session.round });

    // Weather runs out at the top of the round after its last one. A setter
    // buys a fixed window, never a permanent board.
    if (session.weather && session.round > session.weather.until) session.weather = undefined;
    // The protect chain-break: anyone who held a block LAST round carries a
    // spent marker into this one, which fails a second consecutive Protect.
    // Stamped before commands resolve and cleared the round after, so the
    // window is exactly one round wide.
    for (const pet of [...session.player, ...session.enemy]) {
        if (session.rulesetVersion === 'progression-v3') pet.statuses = pet.statuses.filter(s => s.expiresAfterRound === undefined || session.round <= s.expiresAfterRound);
        const hadProtect = pet.statuses.some((s) => s.kind === 'protect');
        // Last round's block is cleared HERE, not left to the status tick: a
        // protect that outlived its round would keep blocking through the very
        // round its own re-cast was denied — a free stall, which is exactly
        // what the chain rule exists to prevent.
        pet.statuses = pet.statuses.filter((s) => s.kind !== 'protectSpent' && s.kind !== 'protect');
        if (hadProtect) pet.statuses.push({ kind: 'protectSpent', rounds: 1, magnitude: 1, bornRound: session.round });
    }

    const commandFor = (pet: ShowdownPet, side: Side): ShowdownCommand => {
        const list = side === 'player' ? playerCommands : enemyCommands;
        const found = list.find((c) => c.petId === pet.id);
        return found ?? { kind: 'guard', petId: pet.id };
    };

    // ── Switch phase: the classic monster battler priority — ALL switches resolve before any
    // attack, so a read on the incoming pet is a real prediction play. ──────
    const switchedIn = new Set<string>();
    for (const side of ['player', 'enemy'] as Side[]) {
        const commands = side === 'player' ? playerCommands : enemyCommands;
        for (const command of commands) {
            if (command.kind !== 'switch') continue;
            const team = side === 'player' ? session.player : session.enemy;
            // A winded pet cannot switch out — the overdraft's stolen turn
            // must be PAID, not dodged by rotating to the bench. A TRAPPED pet
            // (movelock) cannot either: that is the whole effect.
            const out = team.find((p) => p.id === command.petId
                && !p.ko && !p.benched && !p.winded
                && !p.statuses.some((s) => s.kind === 'movelock'));
            const inbound = team.find((p) => p.id === command.benchPetId && !p.ko && p.benched);
            if (!out || !inbound) continue;
            out.benched = true;
            markParticipation(session, out);
            out.guarding = false;
            // Field-presence effects end when the body leaves the arena.
            out.statuses = out.statuses.filter((s) => s.kind !== 'taunt' && s.kind !== 'tauntGuard');
            inbound.benched = false;
            switchedIn.add(inbound.id);
            events.push({ t: 'switch', side, outId: out.id, inId: inbound.id, reinforcement: false });
        }
    }

    // reference-style order: pet speed × the CHOSEN move's priority, seeded
    // tiebreak, snapshot after switches. A guard resolves fast, a haymaker
    // swings late — the round order is itself a consequence of the commands.
    // Freshly switched-in pets spent their action arriving.
    const priorityFor = (pet: ShowdownPet, command: ShowdownCommand): number => {
        if (command.kind === 'guard') return SHOWDOWN_PRIORITY_GUARD;
        if (command.kind === 'rest') return SHOWDOWN_PRIORITY_REST;
        if (command.kind === 'super') return pet.signatureMove.priority;
        if (command.kind === 'move') return pet.moves[command.moveIndex]?.priority ?? SHOWDOWN_PRIORITY_NORMAL;
        return SHOWDOWN_PRIORITY_NORMAL;
    };
    // Sanitize EXACTLY ONCE, here, and carry the decision into the action
    // loop. Sanitizing twice (sort time, then act time against mutated state)
    // was exploitable: a super submitted at meter 82-99 sanitized to `guard`
    // for the sort — buying the 1.5x guard priority slot — then topped its
    // meter up from damage taken mid-round and fired the super early, ahead
    // of every enemy Guard.
    const order = [
        ...session.player.filter((p) => !p.ko && !p.benched).map((pet) => ({ pet, side: 'player' as Side })),
        ...session.enemy.filter((p) => !p.ko && !p.benched).map((pet) => ({ pet, side: 'enemy' as Side })),
    ]
        .filter(({ pet }) => !switchedIn.has(pet.id))
        .map((entry) => {
            const requested = commandFor(entry.pet, entry.side);
            const command = sanitizeCommand(session, entry.pet, requested);
            if (session.rulesetVersion === 'progression-v3' && command !== requested) {
                const note = `${entry.pet.name}: that technique is unavailable. Guard was used instead.`;
                if (entry.side === 'player') session.commandFeedback?.push(note);
                else if (session.pvp) (session.enemyCommandFeedback ??= []).push(note);
            }
            return {
                ...entry,
                command,
                defensive: session.damageRules === 'response-v2' && (command.kind === 'guard'
                    || command.kind === 'move' && entry.pet.moves[command.moveIndex]?.kind === 'protect'),
                sortKey: effSpeed(entry.pet) * priorityFor(entry.pet, command) + nextRand(session) * 0.5,
            };
        })
        .sort((a, b) => Number(b.defensive) - Number(a.defensive) || b.sortKey - a.sortKey);

    for (const { pet, side, command } of order) {
        if (session.finished) break;
        if (pet.ko || pet.benched) continue;
        markParticipation(session, pet);

        // Skips: overexertion wind, stun, freeze coin.
        if (pet.winded) {
            pet.winded = false;
            events.push({ t: 'skip', actorId: pet.id, actorSide: side, reason: 'winded' });
            continue;
        }
        if (hasStatus(pet, 'stun')) {
            pet.statuses = pet.statuses.filter((s) => s.kind !== 'stun');
            // Paying the stolen turn grants brief immunity — control cannot
            // chain into a perma-lock (the Sleep Clause of this engine).
            addStatus(session, pet, 'steadfast', 2, 1);
            events.push({ t: 'skip', actorId: pet.id, actorSide: side, reason: 'stun' });
            continue;
        }
        if (hasStatus(pet, 'freeze') && nextRand(session) < 0.5) {
            pet.statuses = pet.statuses.filter((s) => s.kind !== 'freeze');
            addStatus(session, pet, 'steadfast', 2, 1);
            events.push({ t: 'skip', actorId: pet.id, actorSide: side, reason: 'freeze' });
            continue;
        }

        // Confusion: half chance the action becomes a self-hit.
        if (hasStatus(pet, 'confuse') && command.kind !== 'guard' && command.kind !== 'rest' && nextRand(session) < 0.5) {
            const selfDmg = Math.max(1, Math.round((effAttack(pet) * 0.55 * (0.95 + nextRand(session) * 0.1))));
            const reactions: ShowdownEvent[] = [];
            const { dealt, ko } = applyDamage(session, pet, selfDmg, true, reactions);
            // A spared wild animal takes less than was rolled. Other fights keep the figure they always sent.
            events.push({ t: 'confused', actorId: pet.id, actorSide: side, selfDamage: session.journeyCrit?.sparedRound === session.round ? dealt : selfDmg, ko });
            for (const reaction of reactions) events.push(reaction);
        } else if (command.kind === 'guard') {
            pet.guarding = true;
            pet.stamina = Math.max(0, pet.stamina - SHOWDOWN_GUARD_COST);
            events.push({
                t: 'action', actorId: pet.id, actorSide: side, moveName: 'Guard', moveKind: 'guard',
                element: pet.element, delivery: 'self', weight: 'light', super: false,
                targets: [{ id: pet.id, damage: 0, heal: 0, effectiveness: 'neutral', guarded: false, ko: false, applied: 'guard' }],
                staminaAfter: Math.round(pet.stamina), meterAfter: Math.round(pet.meter), overexerted: false,
            });
        } else if (command.kind === 'rest') {
            pet.stamina = Math.min(pet.maxStamina, pet.stamina + Math.round(pet.maxStamina * SHOWDOWN_REST_PCT) + SHOWDOWN_REST_FLAT);
            pet.guarding = false;
            events.push({
                t: 'action', actorId: pet.id, actorSide: side, moveName: 'Catch Breath', moveKind: 'rest',
                element: pet.element, delivery: 'self', weight: 'light', super: false,
                targets: [{ id: pet.id, damage: 0, heal: 0, effectiveness: 'neutral', guarded: false, ko: false, applied: 'rest' }],
                staminaAfter: Math.round(pet.stamina), meterAfter: Math.round(pet.meter), overexerted: false,
            });
        } else if (command.kind === 'super') {
            executeMove(session, pet, side, {
                move: pet.signatureMove, superCast: true, targetId: command.targetId,
            }, events);
        } else if (command.kind === 'move') {
            executeMove(session, pet, side, {
                move: pet.moves[command.moveIndex], superCast: false, targetId: command.targetId,
            }, events);
        }
        // ('switch' never reaches here: successful swaps left the order, and
        // sanitizeCommand downgrades a failed swap to guard above.)

        finishIfDefeated(session, events);
    }

    // ── End-of-round upkeep ──────────────────────────────────────────────────
    if (!session.finished) {
        for (const side of ['player', 'enemy'] as Side[]) {
            // Field pets: DoTs tick, statuses decay, cooldowns and stamina turn.
            for (const pet of livingOf(session, side)) {
                // Side defeat from a tick is detected after upkeep, so both
                // sides always take their full end-of-round damage.
                for (const s of pet.statuses) {
                    if ((s.kind === 'burn' || s.kind === 'wound') && s.magnitude > 0) {
                        const reactions: ShowdownEvent[] = [];
                        const { dealt, ko } = applyDamage(session, pet, s.magnitude, true, reactions);
                        if (dealt > 0) events.push({ t: 'dot', targetId: pet.id, targetSide: side, kind: s.kind, damage: dealt, ko });
                        for (const reaction of reactions) events.push(reaction);
                    }
                }
                if (pet.ko) continue;
                // Status decay + regen. A status born THIS round is exempt
                // from this round's decay — a stun landed mid-round must
                // still cost the target its next-round action.
                pet.statuses = pet.statuses
                    .map((s) => (s.bornRound < session.round ? { ...s, rounds: s.rounds - 1 } : s))
                    .filter((s) => s.rounds > 0 && (s.expiresAfterRound === undefined || session.round < s.expiresAfterRound));
                pet.stamina = Math.min(pet.maxStamina, pet.stamina + (session.rulesetVersion === 'progression-v3' ? 4 : Math.round(pet.maxStamina * SHOWDOWN_STAMINA_REGEN_PCT) + SHOWDOWN_STAMINA_REGEN_FLAT));
                // A living field pet earns its first finisher by round three,
                // even when healing, guarding or missing. Benches cannot bank
                // this charge, and spending it never re-enables the bonus.
                if (!pet.signatureUsed) gainMeter(pet, SHOWDOWN_METER_FIRST_ROUND);
            }
            // Bench pets rest: stamina recovers, statuses stay frozen (no
            // ticks, no decay — you can't wait out a burn from the bench).
            for (const pet of livingTeam(session, side).filter((p) => p.benched)) {
                pet.stamina = Math.min(pet.maxStamina, pet.stamina + (session.rulesetVersion === 'progression-v3' ? 8 : Math.round(pet.maxStamina * SHOWDOWN_STAMINA_REGEN_PCT) + SHOWDOWN_STAMINA_REGEN_FLAT));
            }
            // Hold timers tick for EVERYONE, field or bench (the reference rule).
            for (const pet of livingTeam(session, side)) pet.readiness += 1;
        }
        finishIfDefeated(session, events);
    }

    // ── Reinforcements: the bench fills empty field slots at round end ──────
    if (!session.finished) {
        const fieldSize = SHOWDOWN_FORMAT_SIZE[session.format];
        for (const side of ['player', 'enemy'] as Side[]) {
            if (side === 'player' && session.playerChoosesReserve) continue;
            const team = side === 'player' ? session.player : session.enemy;
            let fielded = livingOf(session, side).length;
            for (const pet of team) {
                if (fielded >= fieldSize) break;
                if (pet.ko || !pet.benched) continue;
                pet.benched = false;
                fielded += 1;
                const fallen = team.find((p) => p.ko && !p.benched);
                events.push({ t: 'switch', side, outId: fallen?.id ?? pet.id, inId: pet.id, reinforcement: true });
            }
        }
    }

    // ── Attrition ───────────────────────────────────────────────────────────
    // From SHOWDOWN_ATTRITION_START every living pet bleeds a ramping share of
    // its own max HP, and healing has already decayed (see applyHeal). It hits
    // both sides equally, so it never decides the winner — it makes the last
    // stretch before the SHOWDOWN_TURN_CAP judge a closing fight instead of a
    // stall for position. The ~96% of fights that finish sooner never see it.
    if (!session.finished) {
        const pct = showdownAttritionPct(attritionRound(session));
        if (pct > 0) {
            for (const side of ['player', 'enemy'] as const) {
                for (const pet of session[side]) {
                    if (pet.ko || pet.benched) continue;
                    const bleed = Math.max(1, Math.round(pet.maxHp * pct));
                    const reactions: ShowdownEvent[] = [];
                    const { dealt, ko } = applyDamage(session, pet, bleed, false, reactions);
                    if (dealt > 0) {
                        events.push({ t: 'dot', targetId: pet.id, targetSide: side, kind: 'attrition', damage: dealt, ko });
                    }
                    for (const reaction of reactions) events.push(reaction);
                }
            }
            finishIfDefeated(session, events);
        }
    }

    // ── The judge ───────────────────────────────────────────────────────────
    // The reference model's competitive turn cap, restored by owner ruling for full parity.
    // A fight still standing at the end of this round is decided on the same
    // ladder the reference model publishes: surviving pets, combined HP%, combined
    // stamina%, then the speed arrow — here the session's own seeded coin, so
    // a replayed script judges identically.
    // A chosen-reserve fight sets a whole party against one animal, so waiting
    // companions do not count there: standing still would win every time.
    if (!session.finished && session.round >= SHOWDOWN_TURN_CAP && session.animalSlipsAway) {
        // Nobody is judged, even with the active companion down: the animal is
        // still standing, so it leaves.
        session.finished = true;
        session.outcome = 'loss';
        session.slippedAway = true;
        events.push({ t: 'end', outcome: 'loss', slippedAway: true });
    }
    if (!session.finished && session.round >= SHOWDOWN_TURN_CAP) {
        const tally = (side: Side) => {
            const team = session[side];
            const alive = team.filter((p) => !p.ko && !(session.playerChoosesReserve && p.benched));
            return {
                pets: alive.length,
                hp: alive.reduce((sum, p) => sum + p.hp / Math.max(1, p.maxHp), 0),
                sta: alive.reduce((sum, p) => sum + p.stamina / Math.max(1, p.maxStamina), 0),
            };
        };
        const mine = tally('player');
        const theirs = tally('enemy');
        const verdict: { outcome: ShowdownOutcome; judgeReason: ShowdownJudgeReason } =
            // A fight the player cannot lose is not lost on points either.
            session.playerCannotFall === true ? { outcome: 'win', judgeReason: 'hp' }
            : mine.pets !== theirs.pets
                ? { outcome: mine.pets > theirs.pets ? 'win' : 'loss', judgeReason: 'pets' }
                : Math.abs(mine.hp - theirs.hp) > 1e-9
                    ? { outcome: mine.hp > theirs.hp ? 'win' : 'loss', judgeReason: 'hp' }
                    : Math.abs(mine.sta - theirs.sta) > 1e-9
                        ? { outcome: mine.sta > theirs.sta ? 'win' : 'loss', judgeReason: 'stamina' }
                        : { outcome: nextRand(session) < 0.5 ? 'win' : 'loss', judgeReason: 'speed' };
        session.finished = true;
        session.outcome = verdict.outcome;
        events.push({ t: 'end', outcome: verdict.outcome, byJudge: true, judgeReason: verdict.judgeReason });
    }

    events.push({ t: 'roundEnd', round: session.round });
    return events;
}

/** The player owes a choice: a place on the field is empty and somebody is waiting. */
export function showdownNeedsReserve(s: ShowdownSession): boolean {
    return s.playerChoosesReserve === true && !s.finished
        && livingOf(s, 'player').length < SHOWDOWN_FORMAT_SIZE[s.format]
        && s.player.some((p) => !p.ko && p.benched);
}

/** Fill one empty place with the companion the player picked. Resolves no
 *  round. Returns [] and changes nothing for an order that no longer applies. */
export function sendShowdownReserve(s: ShowdownSession, benchPetId: string): ShowdownEvent[] {
    if (!showdownNeedsReserve(s)) return [];
    const fallen = s.player.find((p) => p.ko && !p.benched);
    const inbound = s.player.find((p) => p.id === benchPetId && !p.ko && p.benched);
    if (!fallen || !inbound) return [];
    // The fallen pet leaves the field, so a later faint names the right pet.
    fallen.benched = true;
    inbound.benched = false;
    markParticipation(s, inbound);
    return [{ t: 'switch', side: 'player', outId: fallen.id, inId: inbound.id, reinforcement: true }];
}

/** Downgrade any illegal command to a safe Guard — never fail the whole turn. */
export function sanitizeCommand(session: ShowdownSession, pet: ShowdownPet, command: ShowdownCommand): ShowdownCommand {
    if (command.kind === 'guard' || command.kind === 'rest') return command;
    // Switch legality is enforced in the switch phase itself (an invalid swap
    // is simply skipped); by the time the action loop runs, any pet still
    // holding a switch command had its swap rejected — it guards instead.
    if (command.kind === 'switch') return { kind: 'guard', petId: pet.id };
    if (command.kind === 'super') {
        if (session.rulesetVersion === 'progression-v3' && (pet.signatureMove.abilityId === 'unavailable:signature' || pet.level < (pet.signatureMove.unlockLevel ?? 20) || session.round < (pet.signatureMove.availableAtRound ?? 0) || command.abilityId && command.abilityId !== pet.signatureMove.abilityId)) return { kind: 'guard', petId: pet.id };
        if (pet.meter >= SHOWDOWN_METER_MAX && pet.readiness >= pet.signatureMove.hold) return command;
        return { kind: 'guard', petId: pet.id };
    }
    const move = pet.moves[command.moveIndex];
    if (!move || pet.readiness < move.hold) return { kind: 'guard', petId: pet.id };
    if (session.rulesetVersion === 'progression-v3' && (pet.level < (move.unlockLevel ?? 1) || session.round < (move.availableAtRound ?? 0) || command.abilityId && command.abilityId !== move.abilityId)) return { kind: 'guard', petId: pet.id };
    return command;
}

// ─── Public view ─────────────────────────────────────────────────────────────

export function showdownPetView(pet: ShowdownPet): ShowdownPetView {
    const progression = pet.rulesetVersion === 'progression-v3';
    const metadata = (move: ShowdownMove) => progression ? {
        abilityId: move.abilityId, unlockLevel: move.unlockLevel, upgrade: move.upgrade,
        reuseRounds: move.reuseRounds, availableAtRound: move.availableAtRound,
    } : {};
    const effect = (move: ShowdownMove) => {
        if (!progression) return legacyMoveEffectText(move.kind, move.power, move.element ?? pet.element);
        const text = move.kind === 'heal' ? 'Restores 17.5% max HP; wound and attrition reduce healing.'
            : ['shield', 'barrier', 'absorb'].includes(move.kind) ? 'Absorbs 22.5% max HP for 2 rounds. Replaces the previous shield.'
            : move.kind === 'lifesteal' ? 'Heals one quarter of damage dealt. Combined hit healing is capped at 10% max HP per action.'
            : moveEffectText(move.kind, move.power, move.element ?? pet.element);
        const mastery = move.upgrade === 'signature-mastery' ? ((KIND_FX[move.kind]?.mult ?? 1) > 0 ? ' Prepared signature damage +15%.' : ' ' + petSignatureMasteryDescription(move.kind)) : move.upgrade === 'offense-mastery' ? ' Power +8%; costs 4 more stamina.' : move.upgrade === 'utility-mastery' ? ' Costs 4 less stamina.' : '';
        return text + (move.reuseRounds ? ` Reuse every ${move.reuseRounds} rounds.` : '') + mastery;
    };
    return {
        id: pet.id,
        name: pet.name,
        element: pet.element,
        role: pet.role,
        rarity: pet.rarity,
        ...(pet.templateId ? { templateId: pet.templateId } : {}),
        ...(pet.appearance ? { appearance: { ...pet.appearance } } : {}),
        level: pet.level,
        ...(progression ? { attack: pet.attack, defense: pet.defense, spAttack: pet.spAttack, spDefense: pet.spDefense } : {}),
        hp: Math.round(pet.hp),
        maxHp: pet.maxHp,
        stamina: Math.round(pet.stamina),
        maxStamina: pet.maxStamina,
        meter: Math.round(pet.meter),
        ko: pet.ko,
        guarding: pet.guarding,
        benched: pet.benched,
        speed: Math.round(effSpeed(pet)),
        skipsNextAction: pet.winded || hasStatus(pet, 'stun'),
        // Mirrors the switch-phase predicate exactly, so the client cannot
        // offer a switch the engine will silently refuse.
        canSwitchOut: !pet.winded && (!progression || !hasStatus(pet, 'movelock')),
        statuses: pet.statuses
            .filter((s) => s.kind !== 'tauntGuard')
            .map((s) => ({ kind: s.kind, rounds: s.rounds, magnitude: Math.round(s.magnitude) })),
        readiness: pet.readiness,
        ...(pet.trait ? { trait: pet.trait } : {}),
        ...(pet.gear ? { gearName: pet.gear.name } : {}),
        // Published only while a charge remains: the chip vanishing when the
        // item fires is the whole spent indicator, no extra state needed.
        ...(pet.consumable && (pet.consumable.dodge > 0 || pet.consumable.mitigate > 0
            || pet.consumable.endure > 0 || pet.consumable.thorns > 0
            || pet.consumable.lifeline > 0 || pet.consumable.cleanse > 0)
            ? { consumableName: pet.consumable.name } : {}),
        moves: pet.moves.map((m) => ({
            ...metadata(m),
            name: m.name, power: m.power, kind: m.kind, cost: m.cost, signature: false,
            priority: m.priority, hold: m.hold, effect: effect(m),
            element: m.element ?? pet.element, cls: m.cls ?? moveClass(m.kind),
            ...(m.synergyElement ? { synergyElement: m.synergyElement } : {}),
        })).concat([{
            ...metadata(pet.signatureMove),
            name: pet.signatureMove.name, power: pet.signatureMove.power, kind: pet.signatureMove.kind,
            cost: 0, signature: true,
            priority: pet.signatureMove.priority, hold: pet.signatureMove.hold,
            effect: progression ? `Spends the full meter. ${effect(pet.signatureMove)}` : pet.signatureMove.kind === 'damage' ? 'Spends the full meter — massive damage'
                : `Spends the full meter — ${legacyMoveEffectText(pet.signatureMove.kind, pet.signatureMove.power, pet.signatureMove.element ?? pet.element)}`,
            element: pet.signatureMove.element ?? pet.element, cls: pet.signatureMove.cls ?? 'special',
            ...(pet.signatureMove.synergyElement ? { synergyElement: pet.signatureMove.synergyElement } : {}),
        }]),
    };
}

export function showdownStateView(session: ShowdownSession): ShowdownStateView {
    // Only the chance is public. The critical dice stay on the server.
    const crit = session.journeyCrit;
    return {
        ...(session.rulesetVersion === 'progression-v3' ? { rulesetVersion: session.rulesetVersion, commandFeedback: session.commandFeedback ?? [] } : {}),
        ...(session.partnerRules ? { partnerRules: true } : {}),
        damageRules: session.damageRules ?? 'legacy-v1',
        sessionId: session.sessionId,
        format: session.format,
        tier: session.tier,
        round: session.round,
        attritionAt: session.animalSlipsAway ? SHOWDOWN_TURN_CAP + 1 : SHOWDOWN_ATTRITION_START,
        turnCap: SHOWDOWN_TURN_CAP,
        finished: session.finished,
        outcome: session.outcome,
        ...(showdownNeedsReserve(session) ? { awaitingReserve: true as const } : {}),
        ...(session.slippedAway ? { slippedAway: true as const } : {}),
        player: session.player.map((pet) => crit
            ? { ...showdownPetView(pet), critChance: tableMult(crit.chance, pet.id, 0) } : showdownPetView(pet)),
        enemy: session.enemy.map((pet) => showdownPetView(pet)),
        enemyTeamName: session.enemyTeamName,
        // The standing board state both sides are fighting over — the HUD chip
        // and the arena's visual climate read from this.
        ...(session.weather
            ? { weather: { element: session.weather.element, roundsLeft: Math.max(0, session.weather.until - session.round + 1) } }
            : {}),
        // NO turn-order projection rides the wire. Who acts first is learned
        // by WATCHING a round — the read on the opponent's tempo is part of
        // the game, and it is what a speed-trained pet buys. Owner ruling.
    };
}
