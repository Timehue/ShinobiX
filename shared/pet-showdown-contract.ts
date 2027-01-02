/*
 * Pet Showdown — the shared contract between the server-authoritative turn
 * engine (api/_pet-showdown/) and the client presentation layer
 * (shinobij.client/src/screens/PetShowdown.tsx + components/PetShowdownBattle.tsx).
 *
 *
 * TERMINOLOGY — "the reference model" / "the reference battler": the modern
 * stamina-based monster battler this economy was calibrated against (low passive
 * regen, a Rest beat that buys stamina and heals nothing, overexertion that
 * chips HP, hold rounds and ally-element synergy instead of cooldowns), and
 * "the classic monster battler" for the older cooldown-free genre standard.
 * The concrete figures quoted throughout are that calibration target.
 *
 * ARCHITECTURE (docs/pet-showdown-design.md): Showdown is a turn-based command
 * battle. The ENGINE LIVES ONLY ON THE SERVER — each round is one POST to
 * /api/pet/showdown and the server returns a TURN SCRIPT (an ordered list of
 * ShowdownEvent) that the client merely plays back cinematically. The client
 * never resolves combat, so there is no parity mirror, no lockstep, and no
 * input-log replay to maintain. This file holds only types and pure constants —
 * NO logic — so neither build can drift from the other.
 *
 * Determinism note: all numbers the client displays (damage, stamina, meter)
 * arrive inside events; the client must render them verbatim, never recompute.
 */

export type ShowdownFormat = "1v1" | "2v2" | "3v3";

export type ShowdownTier = "scrapper" | "warrior" | "champion";

export type ShowdownOutcome = "win" | "loss";

/** Element counter wheel (matches the live Pet Arena chart):
 *  Fire > Wind > Lightning > Earth > Water > Fire. */
export const SHOWDOWN_ELEMENT_BEATS: Readonly<Record<string, string>> = Object.freeze({
    Fire: "Wind",
    Wind: "Lightning",
    Lightning: "Earth",
    Earth: "Water",
    Water: "Fire",
});

// Tuned per the elemental-wheel research pass (docs/pet-showdown-design.md):
// with bench switching shipped as the counterplay, a gentle wheel underprices
// the switch (the matchup delta a swap captures must beat ~2 actions of cost).
// 1.5/0.75 (swing 2.0) sits between a steep 1.5/0.66 wheel and the
// genre's common ±25% standard: a half-flip switch pays back in ~2.7
// full flip in ~1.3 — switching becomes the central decision without being
// forced every turn. The 0.75 floor (not the 0.66 reciprocal) is deliberate:
// single-element pets have no second type to hedge a bad matchup, and the
// source genre's wheel is explicitly power-can-overcome, not a hard counter.
// Cycle symmetry keeps AGGREGATE element win rates ~50% at any multiplier —
// this sharpens individual matchups, which the bench now answers.
export const SHOWDOWN_ELEMENT_ADVANTAGE = 1.5;
export const SHOWDOWN_ELEMENT_DISADVANTAGE = 0.75;

/*
 * Per-pet stamina economy — the FULL reference stamina model:
 *  - The POOL IS A STAT: each pet's max stamina derives from its bulk
 *    (hp/defense), so a war tortoise casts longer than a glass kitsune.
 *    Range ~85-120 around the 100 reference.
 *  - Regen is LOW (the reference model: 5% + 1/turn): passive income sits an order of
 *    magnitude below nuke cost, so "spam your best move" is arithmetically
 *    self-terminating within 2-3 uses and Rest is a real rotation beat.
 *  - Rest recovers ~22% + 2 in total (the reference model: 20% + 1) and heals NOTHING.
 *  - OVERDRAFT (using a move costing more than remaining stamina): the move
 *    still fires, the pet takes HP damage proportional to the deficit, and
 *    it is winded (forced skip) next round — the reference model's overexertion, HP chip
 *    included.
 */
export const SHOWDOWN_STAMINA_REFERENCE = 100;
/** Scales the whole pool curve. At 1.0 the band was 80-125 (median 105) and a
 *  mid-tier technique bought FIVE consecutive casts against a 6.5-round fight —
 *  you could throw your best affordable move every round and only run dry on
 *  the last one, which is a resource that does not bind. Scaling (rather than
 *  re-deriving the curve) keeps the glass-cannon-to-war-tortoise spread exactly
 *  as tuned; only the absolute size moves. */
export const SHOWDOWN_STAMINA_POOL_SCALE = 0.74;
/** Regen fraction of MAX per round (+ the flat point), field or bench. */
export const SHOWDOWN_STAMINA_REGEN_PCT = 0.07;
export const SHOWDOWN_STAMINA_REGEN_FLAT = 2;
/** Rest's BONUS stamina, on top of the end-of-round passive regen a resting pet
 *  still collects. The reference figure: passive is 5%+1 and Rest adds 15% for
 *  a 20%+1 total; ours is a slightly kinder 7%+2 passive for a 22%+2 total.
 *
 *  Rest grants NO HEALING. It used to restore 4% of max HP, which the reference model never
 *  does — HP does not regenerate in combat there at all. That invented heal was
 *  also the thing that made mutual Rest a self-sustaining fixed point, and it
 *  quietly made stalling the strongest defensive line in the game. Rest is now
 *  what it is in the reference model: you give up your turn to buy stamina back. */
export const SHOWDOWN_REST_PCT = 0.15;
export const SHOWDOWN_REST_FLAT = 0;
/** HP damage per point of stamina deficit on an overdraft. */
export const SHOWDOWN_OVERDRAFT_HP_PER_POINT = 2;
export const SHOWDOWN_GUARD_COST = 8;
/** Guard halves incoming damage until the pet's next action. */
export const SHOWDOWN_GUARD_MULT = 0.5;

/*
 * Move stamina cost — PROPORTIONAL TO POWER, the reference shape.
 *
 * This replaced three coarse bands (18 / 32 / 52 at power <=120 / <=220 / >220)
 * that were calibrated for a power range the content never reaches. Measured
 * across all 160 catalog species: 83% of every kit move cost 14 or 18, the
 * heavy band was used by ZERO moves, and the medium band by 5 of 717. Worse,
 * the biggest damage move in a kit (power 142 at 18 EN) was also the most
 * stamina-EFFICIENT thing a pet owned — so the strongest option was also the
 * default option, every round, which is the textbook way to make a resource
 * decorative.
 *
 * The reference model prices techniques at a near-FLAT damage-per-stamina (Scratch 20/4,
 * Jaw Strike 60/9, Base Jump 100/22, Frond Whip 153/33 — all ~4.2-5.2 dmg per
 * point), which means an expensive technique is never more efficient, only
 * more IMMEDIATE. What you buy with the cost is tempo, and what you pay is the
 * next few rounds. That is the trade we want, so cost is now linear in power.
 *
 * Calibration against a ~105 pool with 7%+2 regen (the reference model runs 5%+1, so ours
 * is the more forgiving side of the same curve):
 *   jab   power  55 ->  10 EN  (10% of pool; net +1/round, sustainable forever)
 *   mid   power  90 ->  27 EN  (26%; ~3 casts before it bites)
 *   big   power 142 ->  43 EN  (41%)
 *   heavy power 200 ->  60 EN  (57%; roughly the reference model's 33/50 haymaker)
 */
export const SHOWDOWN_COST_PER_POWER = 0.36;
/** Nothing costs less than this, so a 0-power utility move is never free. */
export const SHOWDOWN_COST_MIN = 10;
/** Nothing costs more than this, so even the biggest haymaker is castable from
 *  a full pool rather than being a permanent overdraft. Sized against the
 *  SMALLEST pool in the catalog (88): 78 is 89% of it — brutal, but payable. */
export const SHOWDOWN_COST_MAX = 78;
/** The universal Tackle. Deliberately the cheapest thing in the game:
 *  its whole job is to be the play you can always afford. */
export const SHOWDOWN_COST_BASIC = 12;
/** Control and sustain are priced like haymakers whatever their listed power —
 *  a stolen turn or an undone round of damage outvalues most hits. */
export const SHOWDOWN_COST_CONTROL_FLOOR = 44;
export const SHOWDOWN_COST_SUSTAIN_FLOOR = 40;

/** Every kit's biggest damage move is promoted to that pet's HAYMAKER: this
 *  much more power, priced on the same flat curve (so efficiency is unchanged
 *  and only tempo moves), swinging last and unavailable on round one.
 *
 *  Deliberately a pure MULTIPLIER off the pet's own top move, never a flat
 *  floor. A floor was tried first (0.46 x the rarity power ceiling) and it gave
 *  every species of a rarity an identical haymaker — 147 power for every
 *  standard pet, whatever its kit. That erased the kit-power spread the
 *  per-element damage multipliers are balanced against, and Fire (which deals
 *  1.52x and takes 0.70x) ran away to a 79.5% element win rate in simulation.
 *  Scaling each pet off its OWN top move keeps species identity intact. */
export const SHOWDOWN_HEAVY_PROMOTE_MULT = 1.35;
/** ...and a premium ON TOP of the linear price. This is the one deliberate
 *  break from flat damage-per-stamina: the haymaker is the only move in the
 *  kit that is LESS efficient than the alternatives, which is what stops it
 *  becoming the default. You are paying for the whole hit landing in ONE
 *  round instead of two, and the bill lands at ~55% of a typical pool —
 *  The reference haymaker sits at 33 STA out of a ~50 pool. */
export const SHOWDOWN_HEAVY_COST_PREMIUM = 1.3;

/** Super meter: the first cast also charges while fielded; later casts earn
 * their meter from combat. The full bar is spent on the signature move. */
export const SHOWDOWN_METER_MAX = 100;
export const SHOWDOWN_METER_FIRST_ROUND = 50;
export const SHOWDOWN_METER_ON_HIT_DEALT = 10;
export const SHOWDOWN_METER_ON_HIT_TAKEN = 18;
export const SHOWDOWN_METER_ON_GUARDED_HIT = 14;
/** The signature/super cast multiplies move power by this. */
export const SHOWDOWN_SUPER_POWER_MULT = 1.6;
/** In 2v2/3v3 a signature also SPLASHES every other living foe at this rate —
 *  the ultimate is a screen-wide moment, not a single-target nuke. */
export const SHOWDOWN_SUPER_SPLASH_SCALE = 0.72;
/** Ally element synergy: in team formats, an offensive technique gains this
 *  multiplier while a LIVING fielded ally has the element the technique's own
 *  element beats (a Fire move wants a Wind partner). Partner-driven, not
 *  target-driven: the engine reads the actor's field, never the target. */
export const SHOWDOWN_SYNERGY_MULT = 1.1;

/** First Pact critical hits. A companion's chance is its full specialization
 *  curve for the Agility points spent on it, and nothing else. */
export const JOURNEY_CRIT_CAP = 0.5;
export const JOURNEY_CRIT_MULT = 2;
/** `growth` is the full (not halved) specialization value of the Agility points:
 *  `specializationGrowth` on the server, `petSpecializationGrowth` in the browser. */
export function journeyCritFromGrowth(growth: number): number {
    return Number.isFinite(growth) ? Math.round(Math.max(0, Math.min(JOURNEY_CRIT_CAP, growth)) * 10_000) / 10_000 : 0;
}

/** Role partner bonuses (owner ruling 2026-10-26). They apply only to sessions
 *  sealed with `partnerRules` (live fights from that date on), and only while
 *  both partners are alive and fielded. Each rewards building a PAIR without
 *  raising any single pet's raw power. */
/** Sanctuary: a Sage's heal and its own shield beside a fielded Defender. */
export const SHOWDOWN_PARTNER_SANCTUARY_MULT = 1.15;
/** Hunt: an Assassin beside a fielded Tracker cashes a Mark for this instead of x1.25. */
export const SHOWDOWN_PARTNER_HUNT_MARK_MULT = 1.35;
/** Bulwark: an Assassin takes this much of a direct hit while its fielded Defender partner guards. */
export const SHOWDOWN_PARTNER_BULWARK_TAKEN_MULT = 0.9;

export type ShowdownPartnerBond = {
    id: 'sanctuary' | 'hunt' | 'bulwark';
    name: string;
    roles: readonly [string, string];
    text: string;
};
/** The role pairs, in one place for the engine's procs and every squad picker. */
export const SHOWDOWN_PARTNER_BONDS: readonly ShowdownPartnerBond[] = Object.freeze([
    { id: 'sanctuary', name: 'Sanctuary', roles: ['sage', 'defender'], text: 'The Sage heals and shields 15% more beside the Defender.' },
    { id: 'hunt', name: 'Hunt', roles: ['tracker', 'assassin'], text: 'The Assassin cashes Marks for 35% extra damage instead of 25%.' },
    { id: 'bulwark', name: 'Bulwark', roles: ['defender', 'assassin'], text: 'While the Defender guards, the Assassin takes 10% less from direct hits.' },
]);

/** The role bonds `pet` forms with any of `allies` (its fielded, living partners). */
export function showdownBondsFor(pet: { id: string; role?: string }, allies: readonly { id: string; role?: string }[]): ShowdownPartnerBond[] {
    return SHOWDOWN_PARTNER_BONDS.filter(bond => allies.some(ally => ally.id !== pet.id
        && ((bond.roles[0] === pet.role && bond.roles[1] === ally.role) || (bond.roles[1] === pet.role && bond.roles[0] === ally.role))));
}

/** Role and element pairings two companions would form if fielded together.
 *  Used by squad pickers to show "Partners" before a fight. */
export function showdownPartnerLines(pets: readonly { name: string; role?: string; element?: string }[]): string[] {
    const lines: string[] = [];
    for (let i = 0; i < pets.length; i++) {
        for (let j = i + 1; j < pets.length; j++) {
            const a = pets[i], b = pets[j];
            for (const bond of SHOWDOWN_PARTNER_BONDS) {
                const [x, y] = bond.roles;
                if ((a.role === x && b.role === y) || (a.role === y && b.role === x)) lines.push(`${a.name} + ${b.name}: ${bond.name}. ${bond.text}`);
            }
            for (const [first, second] of [[a, b], [b, a]] as const) {
                if (first.element && first.element !== 'None' && SHOWDOWN_ELEMENT_BEATS[first.element] === second.element) {
                    lines.push(`${second.name} powers up ${first.name}'s ${first.element} techniques by 10%.`);
                }
            }
        }
    }
    return lines;
}

/** reference-style MULTIPLICATIVE move priority (order = pet speed × priority of
 *  the chosen action). Multiplicative — not absolute brackets — so a slow
 *  pet's quick jab still doesn't outrun a fast pet's. Guard is the defensive
 *  quick-action; heavy nukes and signatures swing LAST. */
export const SHOWDOWN_PRIORITY_GUARD = 1.5;
export const SHOWDOWN_PRIORITY_REST = 0.9;
export const SHOWDOWN_PRIORITY_LIGHT = 1.15;   // power ≤ 80 quick jabs
export const SHOWDOWN_PRIORITY_NORMAL = 1.0;
export const SHOWDOWN_PRIORITY_HEAVY = 0.8;    // power > 220 haymakers
export const SHOWDOWN_PRIORITY_SUPER = 0.75;   // signatures swing last

/** Heavy techniques HOLD: unusable until the pet has been in battle this many
 *  rounds (counts everywhere, field or bench — the reference rule). */
export const SHOWDOWN_HOLD_HEAVY = 1;   // power > 220
export const SHOWDOWN_HOLD_SUPER = 2;   // signatures

/*
 * NO ROUND LIMIT. A fight ends when a team is knocked out — never on a timer,
 * and there is no judge scoring HP% at a cap.
 *
 * But "delete the cap" cannot ship on its own. Measured with the cap lifted:
 * two pets that both Rest are a FIXED POINT (Rest heals 4% of max HP and costs
 * nothing at 0 stamina, so neither bar ever moves) — 20,000 rounds, still
 * unfinished. And it is not a degenerate case: an all-in-HP pet holding any of
 * the catalog's 40 heal moves out-sustains incoming damage outright above
 * ~1,700 x (atk/def) max HP, which never terminated in 87 of 100 real matchups
 * over 600 rounds. Stamina pressure cannot fix it either, because Guard and
 * Rest are the two actions that still work at an empty pool.
 *
 * ATTRITION is the replacement: from SHOWDOWN_ATTRITION_START, every living pet
 * bleeds a share of its own max HP at end of round, ramping each round, while
 * healing decays to nothing. It hits both sides equally, so it never picks the
 * winner — it just guarantees someone falls, and the fight is still decided by
 * who was ahead. It begins at the exact round the old cap used to fire, so the
 * 95.7% of fights that finish sooner play out completely unchanged; what used
 * to be an arbitrary ending is now the point where the fight starts closing.
 */
export const SHOWDOWN_ATTRITION_START = 14;
/** Bleed per attrition round, as a share of max HP, multiplied by how many
 *  rounds attrition has been running (round 14 = 2%, 15 = 4%, 16 = 6%, ...).
 *  Cumulative ~56% of a bar by round 20, so the tail is bounded near 22. */
export const SHOWDOWN_ATTRITION_BLEED_PCT = 0.02;
/** Healing multiplier decay per attrition round — heals are dead by round 17,
 *  which is what actually closes the sustain stall. */
export const SHOWDOWN_ATTRITION_HEAL_DECAY = 0.25;

/** Multiplier applied to all healing this round (1 before attrition starts). */
export function showdownHealScale(round: number): number {
    const steps = round - SHOWDOWN_ATTRITION_START + 1;
    if (steps <= 0) return 1;
    return Math.max(0, 1 - steps * SHOWDOWN_ATTRITION_HEAL_DECAY);
}

/** Share of max HP each living pet bleeds at the end of `round` (0 before). */
export function showdownAttritionPct(round: number): number {
    const steps = round - SHOWDOWN_ATTRITION_START + 1;
    return steps <= 0 ? 0 : steps * SHOWDOWN_ATTRITION_BLEED_PCT;
}

/** Whole numbers for compact battle gauges. Only an empty gauge reads
 * zero and only a full one reads 100. Combat and seal rolls use their own values. */
export function showdownGaugePercent(current: number, maximum: number): number {
    if (current <= 0 || maximum <= 0) return 0;
    if (current >= maximum) return 100;
    return Math.max(1, Math.min(99, Math.round(current * 100 / maximum)));
}

export const SHOWDOWN_FORMAT_SIZE: Readonly<Record<ShowdownFormat, number>> = Object.freeze({
    "1v1": 1,
    "2v2": 2,
    "3v3": 3,
});

/** Max pets on a team (field + bench). Every format allows a bench up to this
 *  cap — the switch is the prediction layer that replaces board movement. */
/** Reserves behind the field, the SAME for every format (owner ruling): 1v1 is
 *  one fighter and two reserves, 2v2 is two and two, 3v3 is three and two.
 *
 *  This replaces a flat `SHOWDOWN_MAX_TEAM = 3` cap on the whole team, under
 *  which the bench SHRANK as the format grew — two reserves at 1v1, one at 2v2,
 *  none at 3v3 — so rotation was a real tactic in the smallest format and
 *  absent from the largest. Switching, forced rotation (push/pull) and trapping
 *  (movelock) are core to the mode, so every format gets the same bench to use
 *  them on. */
export const SHOWDOWN_BENCH_SIZE = 2;

/** Total pets a team brings for a format: field + bench. */
export function showdownTeamSize(format: ShowdownFormat): number {
    return SHOWDOWN_FORMAT_SIZE[format] + SHOWDOWN_BENCH_SIZE;
}

/** The largest team any format can bring — the sizing cap for validation and
 *  for the seal's slice. */
export const SHOWDOWN_MAX_TEAM_ANY = Math.max(
    ...(Object.keys(SHOWDOWN_FORMAT_SIZE) as ShowdownFormat[]).map(showdownTeamSize),
);

/** PvP command timer: seconds each side gets to lock a round's orders (owner
 *  ruling — the reference model runs 30s + a reserve bank; ours is a flat 45). Applies ONLY
 *  to PvP sessions: practice against a hand-picked AI has no clock, because a
 *  timer there punishes reading your own kit. The endpoint stamps the deadline
 *  onto the state view (`turnDeadline`); a lapsed deadline resolves the round
 *  with defaults (the engine already treats a missing command as guard). */
export const SHOWDOWN_PVP_TURN_SECONDS = 45;

/*
 * Full reference parity block (owner: "we are doing them all").
 */

/** Technique class — the physical/special split. Derived at SEAL from the
 *  class: Tackle is physical, the two elemental attack slots are special, and
 *  the tactical slot is status; pets derive matching axes from their ROLE. */
export type ShowdownMoveClass = "physical" | "special" | "status";

/** Same-type attack bonus. Kit and signature techniques carry the pet's own
 *  element and earn this; the universal Tackle is sealed NEUTRAL — it
 *  skips STAB and the wheel both ways, which is exactly its job: the safe opener
 *  you keep for a bad matchup. The reference figure is 1.5, but our wheel already
 *  swings 1.5/0.75 and stacking both at full strength would decide fights on
 *  typing alone — 1.2 measured well. */
export const SHOWDOWN_STAB_MULT = 1.15;

/** the reference two-condition rule: a pet holds at most this many CONDITIONS at
 *  once; applying a third evicts the oldest. The shield absorb pool is not a
 *  condition and sits outside the cap. */
export const SHOWDOWN_MAX_STATUSES = 2;

/* ── Arena weather (the VGC pillar) ──────────────────────────────────────────
 * Champions/VGC weather is a damage multiplier that PERSISTS between turns and
 * is overwritten by the next setter — the one board state both trainers fight
 * over. Ours keys off our own five-element wheel: a weather boosts its own
 * element and dampens the element that COUNTERS it (the classic monster battler's sun/rain pair:
 * sun boosts Fire, weakens Water).
 *
 * Numbers are deliberately below the classic monster battler's ±50%: our wheel already swings
 * 1.5/0.75 and STAB adds 1.15 on top, so a half-strength weather would let a
 * matched attacker triple-dip. Measured at 1.18/0.88 the setter's lost turn is
 * paid back over the window without deciding the fight on setup alone. */
export const SHOWDOWN_WEATHER_ROUNDS = 8;
export const SHOWDOWN_WEATHER_BOOST = 1.18;
export const SHOWDOWN_WEATHER_DAMPEN = 0.88;

/** Live arena weather. `until` is the last round it applies on. */
export interface ShowdownWeather {
    element: string;
    until: number;
}

/** Protect, Champions rule: a full block of the round, but leaning on it
 *  fails — the second consecutive use is a wasted turn. Ours is binary rather
 *  than the classic monster battler's 1/3-chance ladder because a turn-based pet duel with a
 *  25-round cap can't absorb a coin-flip on a defensive commitment. */
export const SHOWDOWN_PROTECT_ROUNDS = 1;

/** Forced rotation — what `push` and `pull` mean in a game with no positions.
 *
 *  Both kinds are inherited from the board arena, where a shove or a grapple
 *  moved a body across the field and distance was a real resource. Showdown is
 *  slot-based: there is nowhere to shove anyone TO. They used to resolve as
 *  identical 0.85-power hits with a stamina rider — invisible to the player,
 *  indistinguishable from each other, and the strongest thing a legendary could
 *  carry (their nine carriers won ~63% of same-rarity matchups).
 *
 *  The bench is the only spatial axis this mode has, so that is the axis they
 *  act on now — the Whirlwind / Dragon Tail translation:
 *    push — smash the active pet off the field; a RANDOM reserve is thrown in.
 *           More damage, no control: it breaks up a setup but you take what
 *           comes.
 *    pull — hook a chosen reserve into the open, replacing the active pet. Less
 *           damage, full control: drag out the wounded one and finish it.
 *  Damage is priced well below a plain strike because the rotation IS the value.
 *
 *  With no living reserve (1v1, or a cleared bench) there is nothing to rotate,
 *  so the shove only costs the target its footing. */
export const SHOWDOWN_ROTATION_NO_BENCH_STAMINA = 20;

/** Floor power for a control/utility technique the catalog authored at 0.
 *  Those price at the 10-EN stamina floor — persistent disruption for the cost
 *  of a breath, which is exactly the fault the round-28 legendary surgery
 *  removed by hand. Floored here so the whole roster is priced the same way. */
export const SHOWDOWN_UTILITY_POWER_FLOOR = 70;

/** No technique may cost more than this fraction of the caster's OWN full
 *  stamina pool. SHOWDOWN_COST_MAX is a roster-wide ceiling sized against an
 *  assumed smallest pool of 88; pools are derived from bulk, so a glass caster
 *  can sit well under that and be handed a move it can only ever overdraft
 *  into (Eclipse Kitsune: pool 66, haymaker 78, measured 3.7%). */
export const SHOWDOWN_COST_POOL_FRACTION = 0.82;

/** Status interactions, reference-style: applying the key removes the listed
 *  kinds outright (fire thaws, frost smothers, a burst of speed shakes off the
 *  slow). The interaction runs BEFORE the two-slot cap, so a thaw never evicts
 *  an unrelated condition. */
export const SHOWDOWN_STATUS_CANCELS: Readonly<Record<string, readonly string[]>> = Object.freeze({
    burn: ["freeze"],
    freeze: ["burn"],
    haste: ["slow", "movelock"],
    slow: ["haste"],
    cleanse: [],
});

/** Paid arena wins allowed per UTC day. ONE definition: the settle path floors
 *  it, the arena entry refuses a bout past it, and the lobby tells the player
 *  the number — all from here, so the three can never disagree. */
export const SHOWDOWN_DAILY_WIN_CAP = 100;

/** The competitive turn cap, back by owner ruling (it replaced "no round
 *  limit" when full reference parity was ordered). A fight that reaches the end
 *  of this round is judged on the reference ladder: surviving pets, then combined
 *  HP%, then combined stamina%, then the speed arrow (a seeded coin). Attrition
 *  still bleeds from SHOWDOWN_ATTRITION_START, so the last stretch before the
 *  judge is a closing fight, not a stall. */
export const SHOWDOWN_TURN_CAP = 25;
export type ShowdownJudgeReason = "pets" | "hp" | "stamina" | "speed";

/** A watchable, fully-derived match: the pre-fight view, the event log, and the
 *  post-fight view. This is what a "watch" endpoint returns after re-deriving a
 *  stored descriptor (or a war session's stored inputs) — the client plays it
 *  through the normal battle component in spectator mode and never resolves
 *  anything itself. */
export interface ShowdownReplayScript {
    initialState: ShowdownStateView;
    finalState: ShowdownStateView;
    events: ShowdownEvent[];
}

/** One command per living pet per round. Deliberately carries no execution
 *  input: the timing-needle grade that used to ride along here was removed in
 *  round 18, so a command is pure INTENT and the engine alone decides outcome. */
export type ShowdownCommand =
    | { kind: "move"; petId: string; moveIndex: number; targetId: string; abilityId?: string }
    | { kind: "super"; petId: string; targetId: string; abilityId?: string }
    | { kind: "guard"; petId: string; coverId?: string }
    | { kind: "rest"; petId: string }
    /** Swap the field pet out for a living bench pet. Switches resolve BEFORE
     *  all attacks (the classic monster battler priority), and both pets forfeit their action. */
    | { kind: "switch"; petId: string; benchPetId: string };

/** Public per-pet combat state, mirrored to the client after every round. */
export interface ShowdownPetView {
    attack?: number;
    defense?: number;
    spAttack?: number;
    spDefense?: number;
    id: string;
    name: string;
    element: string;
    role: string;
    rarity: string;
    /** Catalog species id — lets the client resolve the 3D model for AI pets. */
    templateId?: string;
    /** Server-sealed cosmetics; presence also seals an empty appearance. */
    appearance?: { collarId?: string; paletteVariantId?: string };
    level: number;
    hp: number;
    maxHp: number;
    stamina: number;
    /** Per-pet stamina pool — a stat derived from bulk, ~85-120. */
    maxStamina: number;
    meter: number;
    ko: boolean;
    guarding: boolean;
    /** On the bench (not fielded). Statuses are frozen while benched. */
    benched: boolean;
    /** Effective speed (haste/slow/movelock + trait applied) — the magnitude
     *  the turn-order strip sorts on. */
    speed: number;
    /** This pet will lose its next action (overdraft wind or stun). Freeze is
     *  NOT included — it is a coin flip resolved at act time. */
    skipsNextAction: boolean;
    /** Overdraft-winded pets may not switch out (the stolen turn must be
     *  paid); stunned pets still may. Mirrors the engine's switch predicate. */
    canSwitchOut: boolean;
    statuses: { kind: string; rounds: number; magnitude: number }[];
    /** Trait riding into combat (Loyal/Aggressive/Guardian/Swift/Lucky/
     *  Battleborn + ultras) — the engine applies its in-combat effect. */
    trait?: string;
    /** Equipped PvP gear name, for the HUD chip. */
    gearName?: string;
    /** Equipped battle consumable, for the HUD chip — present only while a
     *  charge remains, so the chip disappearing IS the spent indicator. */
    consumableName?: string;
    moves: {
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
        /** Server-authored plain-English effect line ("Burns: 24% of power
         *  per round for 2 rounds"). NEVER computed on the client — a client
         *  table drifts the moment a kind is retuned. */
        effect: string;
        /** reference-style turn-order multiplier for the round this move is
         *  chosen: >1 resolves early, <1 swings late. */
        priority: number;
        /** Rounds the pet must have been in battle before this fires (the reference model
         *  Hold). 0 = always ready. NO COOLDOWNS — stamina and hold are the
         *  only gates, exactly the reference stamina model. */
        hold: number;
        /** The technique's OWN element. Kit and signature moves carry the
         *  pet's element (STAB + the wheel apply); the universal basic strike
         *  is "None" — no STAB, no wheel either way, the safe Tackle. */
        element: string;
        /** Tackle uses ATK vs DEF, elemental attacks use the role-derived
         *  special axis, and the tactical move uses the status class. */
        cls: ShowdownMoveClass;
        /** Partner element that empowers this technique (ally synergy) —
         *  thematically the element this move's element BEATS (wind fans the
         *  fire). Absent on status moves and the neutral basic. */
        synergyElement?: string;
    }[];
    /** Rounds this pet has been in the battle (holds count down everywhere,
     *  field or bench — the reference rule). */
    readiness: number;
    /** Chance, 0 to 0.5, that an ordinary damaging move lands a critical hit.
     *  Sent only for the player's companions in a First Pact fight that has
     *  critical hits. Fixed for the whole fight. */
    critChance?: number;
}

export interface ShowdownStateView {
    journeyTell?: string;
    journeyThreats?: string[];
    /** Opponent committed to Guard on the upcoming order. */
    journeyGuardId?: string;
    journeyEncounterId?: string;
    journeyWildPlace?: { area: string; habitat: 'meadow' | 'forest' | 'water' | 'scree' };
    rulesetVersion?: 'progression-v3' | 'legacy-v2';
    /** Present when the role partner bonds apply (SHOWDOWN_PARTNER_BONDS). */
    partnerRules?: boolean;
    /** The server offers a one-hit partner Guard in newly sealed Pet Arena rooms. */
    coverRules?: true;
    commandFeedback?: string[];
    damageRules?: 'legacy-v1' | 'response-v2';
    sessionId: string;
    format: ShowdownFormat;
    tier: ShowdownTier;
    round: number;
    /** The round attrition begins — the fight's pressure cue, not a limit.
     *  Past `turnCap` when this fight has no attrition. */
    attritionAt: number;
    /** The judged turn cap (SHOWDOWN_TURN_CAP) — the round readout's
     *  denominator, restored by the full-the reference model ruling. */
    turnCap: number;
    finished: boolean;
    outcome: ShowdownOutcome | null;
    /** The player's companion fell and the player picks who comes in next. */
    awaitingReserve?: true;
    /** A wild animal was still standing when the last round ended, and left.
     *  `finished` is true and `outcome` reads 'loss' only because the contract
     *  has no third value: nobody won or lost, so check this before `outcome`.
     *  Set only by First Pact road encounters. */
    slippedAway?: true;
    player: ShowdownPetView[];
    enemy: ShowdownPetView[];
    enemyTeamName: string;
    /** PvP command timer: epoch-ms deadline for this round's orders. Stamped
     *  by the ENDPOINT (the engine never reads a clock) and only on PvP
     *  sessions — absent for the practice AI entry, so the client shows no
     *  countdown there. When it lapses the round resolves with defaults. */
    turnDeadline?: number;
    /** Standing arena weather, if any — the element it favours and how many
     *  rounds remain. Drives the HUD chip and the arena's visual climate. */
    weather?: { element: string; roundsLeft: number; effect?: string };
}

/** Effectiveness callout the presentation layer banners on impact. */
export type ShowdownEffectiveness = "super" | "weak" | "neutral";

/** Reactive battle-consumable effects. Structurally identical to
 *  `PetConsumableEffect` in api/_pet-sim/pet-config.ts and deliberately
 *  restated rather than imported: this file must stay dependency-free so the
 *  client bundle never pulls a server catalog in behind a type. */
export type PetConsumableEffectName =
    | "dodge" | "mitigate" | "endure" | "thorns" | "lifeline" | "cleanse";

/** One beat of the resolved turn. A forced rotation is emitted while the
 * move resolves. Its visual swap follows the strike and item reactions. */
export type ShowdownEvent =
    | { t: "roundStart"; round: number }
    | {
        t: "action";
        actorId: string;
        actorSide: "player" | "enemy";
        moveName: string;
        moveKind: string;
        element: string;
        /** Melee actions lunge; ranged attacks cast from the pet's position.
         * Formation-wide attacks are ranged even when their damage is physical. */
        delivery: "melee" | "ranged" | "self";
        /** Presentation tier. The engine builds a real jab / technique /
         *  haymaker ladder, but none of it used to reach the wire, so a
         *  34-power poke and a 300-power finisher painted the identical burst
         *  at the identical scale. Derived server-side from the move itself. */
        weight: "light" | "normal" | "heavy";
        /** Full-meter signature cast — cinematic camera takeover. */
        super: boolean;
        /** Resolved aim, even when this pet dodges and has no damage entry.
         * Optional for older scripts. Splash victims must not replace it. */
        targetId?: string;
        targets: {
            id: string;
            damage: number;
            heal: number;
            effectiveness: ShowdownEffectiveness;
            guarded: boolean;
            /** Present only on the direct hit that spent this ally's Cover. */
            coveredBy?: string;
            prevented?: number;
            ko: boolean;
            /** The effect carried by the move, including attempted conditions. */
            applied?: string;
            /** Direct offensive condition installed or refreshed. False if
             * resisted or cleansed on contact. Absent on older replays. */
            conditionApplied?: boolean;
            /** An ally's element beat this target — the Synergy bonus landed. */
            synergy?: boolean;
            /** This hit is a signature's splash onto a secondary foe. */
            splash?: boolean;
            /** Named trait/gear effects that fired on this hit ("Executioner's
             *  Talon", "Hollowborn"). Without these the procs silently mutate
             *  damage with nothing on screen to attribute it to. */
            procs?: string[];
        }[];
        /** Actor resources after the action, for HUD sync mid-script. */
        staminaAfter: number;
        meterAfter: number;
        /** Set when the actor overexerted and will be winded next round. */
        overexerted: boolean;
        /** HP the actor paid for the overdraft (the reference overexertion chip). */
        overexertDamage?: number;
    }
    | { t: "skip"; actorId: string; actorSide: "player" | "enemy"; reason: "winded" | "stun" | "freeze" | "ko" }
    | {
        /** A reactive battle-consumable charge fired (api/_pet-sim/pet-config.ts
         *  `petConsumables`). Its own beat rather than a field on the action,
         *  because a charge also answers a DoT tick, an attrition bleed or a
         *  confusion self-hit — and because the reflect it can throw back lands
         *  on a pet the action never targeted. Always scripted AFTER the beat
         *  that triggered it. */
        t: "consumable";
        /** The pet whose equipped item fired. */
        petId: string;
        side: "player" | "enemy";
        effect: PetConsumableEffectName;
        /** Item name for the callout ("Thornmail Oil"). */
        itemName: string;
        /** Who the numbers below land on — the ATTACKER for a thorns reflect,
         *  the owner itself for everything else. */
        targetId: string;
        /** Reflected damage (thorns); 0 for every other effect. */
        damage: number;
        /** HP restored (lifeline); 0 for every other effect. */
        heal: number;
        /** The reflect finished its target. */
        ko: boolean;
        /** The save-side item was consumed by entering this battle. False in
         *  practice, where the charge still fires and nothing is burned. */
        spent: boolean;
    }
    | {
        t: "switch";
        side: "player" | "enemy";
        outId: string;
        inId: string;
        /** True when the bench auto-fills a KO'd slot at round end. */
        reinforcement: boolean;
    }
    | { t: "confused"; actorId: string; actorSide: "player" | "enemy"; selfDamage: number; ko: boolean }
    | { t: "dot"; targetId: string; targetSide: "player" | "enemy"; kind: string; damage: number; ko: boolean }
    | { t: "roundEnd"; round: number }
    | {
        t: "end"; outcome: ShowdownOutcome;
        /** Present when the SHOWDOWN_TURN_CAP judge decided it, with the rung
         *  of the tiebreak ladder that separated the sides. */
        byJudge?: true; judgeReason?: ShowdownJudgeReason;
        /** The wild animal left unbeaten. Same meaning as the state's field; never sent with `byJudge`. */
        slippedAway?: true;
    };

export interface ShowdownTurnResponse {
    ok: boolean;
    events: ShowdownEvent[];
    state: ShowdownStateView;
    /** Present only on the finishing turn. */
    reward?: number;
    balances?: { ryo: number };
    totalPetWins?: number;
    dailyPetWins?: number;
    capped?: boolean;
    /** True when the session was sealed reward-ineligible — the hand-picked-AI
     *  practice entry. Nothing was paid and NO counter moved, so the response
     *  carries no balances, no totalPetWins and no dailyPetWins either. */
    practice?: boolean;
    _saveVersion?: number;
    character?: unknown;
}
