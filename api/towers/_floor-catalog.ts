/*
 * Battle Towers — floor catalog (schema + v1 seed floors).
 *
 * Each floor is a curated tactical map: an objective, a map size, a field-rule
 * affix, enemy pods (+ an optional boss / NPC / goal tile), and a one-time
 * first-clear reward. The engine (api/towers/_engine.ts, Phase 1) INTERPRETS this
 * data — so new floors are content, not code. See docs/battle-towers-plan.md §19/§24.
 *
 * `aiId` / `npc.aiId` reference enemy templates that Phase 1 resolves from the
 * existing AI catalog (lib/combat-ai.ts builtinAis); here they are opaque ids the
 * validator only shape-checks. Rewards are ONE-TIME first-clear (Option A / no
 * seasons, Decision 5) and are paid server-side in api/towers/settle.ts, never
 * from the client.
 */

import { TAILED_BEASTS, type TailedBeastDef } from '../../shared/tailed-beasts.js';
import type { EnemyJutsu } from './_enemy-templates.js';

/** Increment only when shipped Story-Tower rules/rewards change. Active runs seal this value. */
export const TOWER_CATALOG_VERSION = 'story-tower-v7' as const;

export const TOWER_OBJECTIVES = [
    'defeat-all',           // clear every enemy
    'defeat-boss',          // kill the boss; trash optional
    'defeat-all-then-boss', // clear trash, then the boss
    'protect-npc',          // keep an allied NPC alive through `roundBudget` rounds
    'kill-escort',          // clear all enemies AND keep the NPC alive
    'reach-tile',           // reach the goal tile within the round budget
    'break-objective',      // destroy a staged objective across phase gates
    'survive',              // survive `roundBudget` rounds (boss unkillable)
    'kill-adds-first',      // boss shielded until summoned adds die
] as const;
export type TowerObjective = (typeof TOWER_OBJECTIVES)[number];

// Objectives that REQUIRE a boss / npc / goal tile (cross-checked by the validator).
export const OBJECTIVES_NEEDING_BOSS: ReadonlySet<TowerObjective> = new Set([
    'defeat-boss', 'defeat-all-then-boss', 'break-objective', 'kill-adds-first',
]);
export const OBJECTIVES_NEEDING_NPC: ReadonlySet<TowerObjective> = new Set([
    'protect-npc', 'kill-escort',
]);
export const OBJECTIVES_NEEDING_GOAL: ReadonlySet<TowerObjective> = new Set([
    'reach-tile',
]);

// Map biomes mirror the PvP session's valid biomes (api/pvp/session.ts).
export const TOWER_BIOMES = ['forest', 'snow', 'volcano', 'shadow', 'central'] as const;
export type TowerBiome = (typeof TOWER_BIOMES)[number];

/** Duel-sized encounter footprints. Standard floors match the 12×10 PvP/PvE
 *  arena; milestones keep two extra columns for summons and phase mechanics. */
export const TOWER_ARENA_SIZES = {
    compact: { width: 12, height: 8 },
    standard: { width: 12, height: 10 },
    major: { width: 14, height: 10 },
} as const;
export type TowerArenaClass = keyof typeof TOWER_ARENA_SIZES;

/** Return a fresh map shape; catalog entries must never share a mutable object. */
export function towerArenaMap(kind: TowerArenaClass): { width: number; height: number } {
    return { ...TOWER_ARENA_SIZES[kind] };
}

// A per-floor passive "field rule" (Ley-Line-Disorder style, plan §19): one of
// hazard / debuff / buff, applied each round. `none` for warm-up floors.
export type TowerFieldRule =
    | { kind: 'none' }
    | { kind: 'hazard'; tag: string; percent?: number }
    | { kind: 'debuff'; tag: string; percent?: number }
    | { kind: 'buff'; tag: string; percent?: number };

// ── Positional battlefield features (a light tactical layer, server-authoritative) ──
// A handful of special tiles per floor that reward positioning — distinct from the
// floor-wide `fieldRule`. The engine (_engine.ts) applies these deterministically by
// position; the client (BattleTowerFight) draws them so they're actually usable. Kept
// deliberately small — a couple per floor, not a puzzle.
//   pylon  — a unit attacking FROM this tile deals +percent% with `element` and
//            −percent% with `weakenElement` (rewards standing your elementalist here).
//   ward   — a unit standing ON this tile takes −percent% damage (a cover anchor).
//   hazard — a living unit standing ON this tile at ROUND END takes percent% of its
//            max HP (zone control; "don't end the round in the fire").
export type TowerFeature =
    | { kind: 'pylon'; tiles: number[]; element: string; weakenElement: string; percent: number; label?: string }
    | { kind: 'ward'; tiles: number[]; percent: number; label?: string }
    | { kind: 'hazard'; tiles: number[]; percent: number; label?: string };

export type TowerEnemyPod = {
    aiId: string;
    count: number;
    /** spawn at the start of this round (waves/reinforcements); default round 1 */
    spawnRound?: number;
};

// ── Board objects (Layer-3 grid content: tiles worth GOING to) ───────────────
// Single-tile interactables the encounter builder scatters and the engine resolves
// each round by pure occupancy — no new actions, no state beyond who stands where:
//   font   — at ROUND END the living unit standing on it (any side) restores
//            min(cap, percent% of its max) of `resource`. `cap` is an ABSOLUTE
//            per-tick ceiling so a high-max unit can't out-sustain incoming DPS
//            and stall past the round cap (the regen-boss lesson). Squad HP
//            restores honour the Endless Spire heal-cut.
//   shrine — while a living squad/enemy unit HOLDS the tile, its whole team's
//            OUTGOING damage gains +percent%. Folded into the engine's wMult with
//            the summed product hard-capped (SHRINE_TEAM_CAP) and SKIPPED for any
//            enraged attacker, so it can never compound uncapped story enrage.
// `tiles` are resolved by the encounter builder (authored entries omit them).
export type TowerBoardObject =
    | { kind: 'font'; resource: 'hp' | 'chakra' | 'stamina'; percent: number; cap: number; tiles?: number[]; label?: string }
    | { kind: 'shrine'; percent: number; tiles?: number[]; label?: string };

// ── Dynamic hazards (recurring, round-timed board danger — fills the empty grid) ──
// A GEYSER is a fixed vent that erupts on a cadence: every `everyRounds` rounds (from
// `firstRound`) the tiles it occupies chip ANY living unit standing on them for `pct`% of maxHp
// at round end, telegraphed a round ahead via the crimson channel so both sides can step off
// (the AI avoids them). The encounter builder scatters `count` vents; the engine derives the
// eruption purely from the round number, so settle reproduces it. Absent = nothing (byte-identical).
export type TowerDynamicHazard = { kind: 'geyser'; count: number; pct: number; everyRounds: number; firstRound?: number };

// A boss's signature mechanic — what makes each fight distinct + tough. Resolved by
// the engine deterministically: 'enrage' ramps the boss's damage at each phase gate;
// 'summon' spawns reinforcements at each gate; 'regen' heals it every round; 'bulwark'
// makes it take half damage while any of its guards still live (kill the adds first).
export const TOWER_BOSS_MECHANICS = ['enrage', 'summon', 'regen', 'bulwark'] as const;
export type TowerBossMechanic = (typeof TOWER_BOSS_MECHANICS)[number];

// A boss's AI target-selection policy — how it CHOOSES whom to strike. Absent = the
// default nearest-opponent policy (byte-identical to the pre-focus engine). All three
// modes are deterministic priority picks resolved by the engine (see api/towers/_engine.ts
// pickFocusTarget), and all prefer a target the boss can actually hit THIS turn so it never
// walks past a kill to chase a far one:
//   'lowest-hp'   — finish the wounded (classic focus-fire; ties fall to nearest).
//   'squishiest'  — hunt the lowest-defense squad member.
//   'support'     — prioritize whoever carries sustain jutsu (Heal/Lifesteal/Siphon/Shield/
//                   Absorb/Reflect); degrades to lowest-hp when no one runs sustain.
export const TOWER_TARGET_MODES = ['lowest-hp', 'squishiest', 'support'] as const;
export type TowerTargetMode = (typeof TOWER_TARGET_MODES)[number];

// A recurring TELEGRAPHED boss strike (the "board attacks back" layer). Every `everyRounds`
// rounds (from `firstRound`) the boss paints a blast zone at round start — the squad gets that
// round to step off before it detonates at round end for a flat % of maxHp (OUTSIDE the wMult
// product, so it never interacts with enrage/statFactor). 'nova' centres on the boss (punishes
// melee stacking); 'volley' centres on the nearest squad member's tile (forces them to scatter);
// 'slam' is a boss-centred blast that ALSO knocks the caught squad away from the boss (combos
// with hazards — a slam into a geyser/hazard tile).
// Squad strikes (owner 2026-12-10), for bosses that fight more than one player:
// 'soak' marks a circle on a fighter; its hit is SPLIT among everyone standing
// in it (worth `soakers` fighters' share), and nobody inside means the whole
// squad takes it. 'channel' is a round-long charge: the squad breaks it by dealing
// `breakPct`% of the boss's max HP, or by landing a Stun, before round end;
// unbroken, it hits every fighter for `pct`% of max HP.
export const TOWER_STRIKE_KINDS = ['nova', 'volley', 'slam', 'soak', 'channel'] as const;
export type TowerStrikeKind = (typeof TOWER_STRIKE_KINDS)[number];
export type TowerBossStrike = {
    kind: TowerStrikeKind;
    /** % of each caught squad member's maxHp (capped in-engine at BOSS_STRIKE_MAX_PCT) */
    pct?: number;
    /** blast radius in hexes (0–2; default 1 → a 7-hex flower) */
    radius?: number;
    /** cadence: fires every N rounds (default 3) */
    everyRounds?: number;
    /** first round it can fire (default = everyRounds, so never round 1) */
    firstRound?: number;
    /** soak: fighters the hit is meant for (2–4, capped by the living squad) */
    soakers?: number;
    /** channel: % of the boss's max HP the squad must deal this round to break it */
    breakPct?: number;
};

export type TowerBoss = {
    aiId: string;
    /** HP-threshold phase gates as percentages, descending (e.g. [66, 33]) */
    phases?: number[];
    /** signature mechanic fired at each phase gate (or per-round for regen / passive for bulwark) */
    mechanic?: TowerBossMechanic;
    /** AI target-selection policy (absent = nearest-opponent; the engine focus-fires when set) */
    targetMode?: TowerTargetMode;
    /** recurring telegraphed AOE strike (absent = none; the boss just attacks normally) */
    strike?: TowerBossStrike;
    /** pillars erupted at EACH HP phase gate (1–3; absent = none). The engine drops them
     *  non-adjacent to all existing blocked tiles, so the arena provably stays connected. */
    phasePillars?: number;
    /** Aegis: a one-time SHIELD granted at each HP phase gate (percent of the boss's maxHp,
     *  hard-capped in-engine). Pure shield points — consumed by the normal damage pipeline,
     *  so it delays the kill without any stall/regen risk. Absent = none. */
    aegis?: { shieldPct: number };
    /** for 'summon': which add to spawn + how many per phase gate (default 2 grunt-bandit) */
    summonAiId?: string;
    summonCount?: number;
    /** per-floor authored boss max HP (Endless Spire): overrides the template hp so the same
     *  boss can be tuned floor-by-floor without an HP-scaled mechanic × big-HP blow-up. */
    hp?: number;
    /** per-round regen flat cap (Endless Spire regen boss) so 7%-of-maxHp can't outrun squad DPS
     *  at high floors; read by the engine's applyBossRegen. Absent = uncapped (story bosses). */
    regenFlatCap?: number;
    /** Multi-stage transformation plan id (api/towers/_boss-forms.ts TOWER_BOSS_TRANSFORMATIONS).
     *  Independent of `phases`: the gates keep their mechanics, the form changes the fight. */
    transformation?: string;
    /** Extra area moves this floor's boss learns when a squad (2+) enters
     *  (owner 2026-12-10: tougher multi-player bosses). Solo runs never see them. */
    squadAreaJutsu?: readonly EnemyJutsu[];
    /** Against a squad, this boss casts an affordable area move whenever it can,
     *  even on one fighter, before its ground fields. */
    squadAreaFirst?: boolean;
    /** Against a squad (2+), the boss's strike rotation instead of `strike`: each
     *  firing uses the next entry; the cadence comes from the first entry. */
    squadStrikes?: readonly TowerBossStrike[];
    /** Multiplies the boss's damage (its hits and strikes) after any party scaling. Absent = 1. */
    damageScale?: number;
    /** Multiplies the boss's sealed max HP after any party scaling. Absent = 1. */
    hpScale?: number;
};

export type TowerNpc = {
    aiId: string;
    /** tile index on the map; resolved/placed by the engine if omitted */
    pos?: number;
};

export type TowerReward = {
    ryo?: number;
    xp?: number;
    fateShards?: number;
    boneCharms?: number;
    /** One-time progression badge key. This is not a wearable/title entitlement. */
    milestone?: string;
};

/** Player-facing authored setup sealed beside the encounter rules. Keeping the briefing
 *  on the floor prevents lobby copy from drifting away from the waves/mechanics that the
 *  server actually runs. */
export type TowerFloorBriefing = {
    situation: string;
    tactics: string[];
    warnings: string[];
};

export type TowerFloor = {
    /** 1-based floor number, unique + contiguous within the catalog */
    id: number;
    name: string;
    biome: TowerBiome;
    objective: TowerObjective;
    /** round budget — a star-tier threshold for most objectives; the survive-count for `survive` */
    roundBudget: number;
    map: { width: number; height: number };
    fieldRule: TowerFieldRule;
    enemies: TowerEnemyPod[];
    boss?: TowerBoss;
    npc?: TowerNpc;
    /** Environment candidate pool; Story/Spire roll one pylon, ward, and hazard per run. */
    features?: TowerFeature[];
    /** number of impassable terrain pillars to scatter into map.blockedTiles (cover; absent/0 =
     *  a clear board, byte-identical to the pre-terrain engine). The encounter builder places them
     *  deterministically + pairwise non-adjacent so the arena always stays connected. */
    terrainPillars?: number;
    /** closing-ring hazard (a shrinking safe zone that herds the fight to centre; absent = none).
     *  `pct` = %maxHp chip on the squad outside the ring, `fromRound` when it starts closing,
     *  `minRadius` the smallest safe core it collapses to. Pure (map, round) → settle reproduces it. */
    closingRing?: { pct?: number; fromRound?: number; minRadius?: number };
    /** board objects (fonts / shrines) scattered by the encounter builder — tiles worth
     *  holding. NEVER author a shrine on an uncapped-enrage floor (10 / clan bosses); the
     *  engine also skips the shrine term for enraged attackers as a second guard. */
    boardObjects?: TowerBoardObject[];
    /** dynamic hazards (geyser vents) scattered by the encounter builder — recurring, telegraphed
     *  round-timed tile danger that makes the board a live decision every round. Absent = none. */
    dynamicHazards?: TowerDynamicHazard[];
    /** goal tile index for `reach-tile` objectives */
    goalTile?: number;
    /** `reach-tile` only: the goal is sealed until this round, so a squad cannot dash to it
     *  on turn one. Absent = open from round 1 (byte-identical for every older floor). */
    goalOpensRound?: number;
    /** party size the enemy counts / boss HP are tuned for (2–4); default 4. Smaller
     *  parties face enemies scaled by partyScaleFactor(partySize, balanceFor). */
    balanceFor?: number;
    /** Sealed opt-in: fixed four-player strength and floor-banded enemy growth. */
    squadBalance?: 'four-player-v1';
    /** Suggested progression band; only the mode-wide level-30 gate is mandatory. */
    recommendedLevel?: number;
    firstClearReward: TowerReward;
    /** Optional story presentation metadata. It is cosmetic, but sealed with the floor so
     *  an active run always retains the chapter copy it launched with across deploys. */
    chapter?: number;
    chapterTitle?: string;
    chapterSubtitle?: string;
    chapterSummary?: string;
    artKey?: string;
    briefing?: TowerFloorBriefing;
};

// Hex geometry (mirrors _engine.towerNeighbors) for laying out feature ZONES in
// the static catalog without depending on the engine module. Used by hexZone to
// build a pylon's 7-hex "flower" (centre + the 6 touching tiles).
function catalogHexNeighbors(pos: number, w: number, h: number): number[] {
    const x = pos % w, y = Math.floor(pos / w);
    const even = x % 2 === 0;
    const deltas = even
        ? [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]]
        : [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    return deltas
        .map(([dx, dy]) => { const nx = x + dx!, ny = y + dy!; return nx < 0 || nx >= w || ny < 0 || ny >= h ? -1 : ny * w + nx; })
        .filter(n => n >= 0);
}
/** A pylon "flower" zone: a centre tile + the (up to) 6 hexes touching it. */
export function hexZone(center: number, w: number, h: number): number[] {
    return [center, ...catalogHexNeighbors(center, w, h)];
}
/** Valid PLACEHOLDER tiles for a catalog feature (a centred flower). The encounter
 *  builder re-places every feature procedurally, so these positions are never used at
 *  runtime — they only satisfy the validator's "non-empty, in-bounds tiles" check. */
function ph(w: number, h: number): number[] {
    return hexZone(Math.floor(h / 2) * w + Math.floor(w / 2), w, h);
}

// ─── Chapter 1 seed catalog: 10 escalating floors on adaptive reviewed boards — 12×8
// tutorials, 12×10 standard encounters, and 14×10 milestone bosses. Varied objectives +
// 4 boss floors, each boss with a DISTINCT mechanic
// (bulwark / regen / summon / enrage). Features carry placeholder tiles (ph); the
// encounter builder rolls one pylon plus one rotating ward/hazard and scatters
// compact, spaced zones; the pylon rolls one of five elements. Milestones at floor 5 + floor 10.
//
// MECHANIC PACING (deliberate — don't stack everything on every floor): each system
// debuts ONCE, gets a floor to breathe, and only the finale converges them all.
//   F1  clean brawl (tutorial)              F6  + SHRINE (contested ground) + well
//   F2  + TERRAIN (light cover, 6)          F7  boss 2: regen/support-hunt + VOLLEY
//   F3  + FONT (chakra well vs Drain)           (telegraphed strikes debut) + sustain war
//   F4  protect-npc focus (no clutter)      F8  escort focus (no clutter)
//   F5  boss 1: bulwark + AEGIS +           F9  boss 3: summon/lowest-hp + NOVA debut
//       squishiest-hunt (NO strike yet)         + spring
//                                           F10 CONVERGENCE: enrage + nova + phase
//                                               pillars + closing ring (everything).
/** A squad boss's strike rotation: its own strike, a channel, its own strike, a soak.
 *  Soak (radius 2, on the fighter nearest the rest of the squad): 5% per soaker × 3,
 *  so 15% taken alone or by everyone when nobody stands in it, 8% each for two,
 *  5% each for three. Channel: 12% to every fighter unless the squad deals 4% of
 *  the boss's max HP, or lands a Stun, that round. Tuned 2026-12-10 against four
 *  and two level-matched Rills (owner target: bosses leave 5-30% HP). */
const squadRotation = (lead: TowerBossStrike): readonly TowerBossStrike[] => [
    lead,
    { kind: 'channel', pct: 12, breakPct: 4 },
    lead,
    { kind: 'soak', pct: 5, radius: 2, soakers: 3 },
];
const pylon = (w: number, h: number): TowerFeature =>({ kind: 'pylon', tiles: ph(w, h), element: 'Fire', weakenElement: 'Water', percent: 25, label: 'Pylon' });
const ward = (w: number, h: number, percent = 22): TowerFeature => ({ kind: 'ward', tiles: ph(w, h), percent, label: 'Warded Stone' });
const hazard = (w: number, h: number, percent = 12): TowerFeature => ({ kind: 'hazard', tiles: ph(w, h), percent, label: 'Hazard' });
const CHAPTER_ONE_PRESENTATION = {
    chapter: 1,
    chapterTitle: 'The Spire Ascent',
    chapterSubtitle: 'Ten occupied floors separate the forest gate from the summit command post.',
    chapterSummary: 'Dispatcher Aya orders a strike against the rogue shinobi occupying the Spire. Defeat their squads, break the commanders holding the upper platforms, and remove the self-appointed Sovereign from the summit.',
} as const;
const AUTHORED_STORY_FLOORS: readonly TowerFloor[] = [
    {
        id: 1, name: 'Foothold', biome: 'forest', objective: 'defeat-all',
        roundBudget: 8, map: towerArenaMap('compact'), fieldRule: { kind: 'none' },
        enemies: [{ aiId: 'grunt-bandit', count: 8 }],
        features: [pylon(12, 8), pylon(12, 8)],
        firstClearReward: { ryo: 400, xp: 150 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'foothold',
        briefing: {
            situation: 'Bandit outriders hold the forest gate and its two elemental Pylons. Defeat the outriders to secure the first platform.',
            tactics: [
                'Read each Pylon\'s element before committing a technique into its lane.',
                'Pull wounded allies back when the Bandits use Hamstring. Don\'t stand there trading hits.',
                'Establish two attack lanes so the squad cannot be surrounded at the gate.',
            ],
            warnings: ['All eight Bandits begin on the field; this opening trial has no reinforcement wave or recurring floor hazard.'],
        },
    },
    {
        id: 2, name: 'Crossfire Glade', biome: 'forest', objective: 'defeat-all',
        roundBudget: 8, map: towerArenaMap('compact'), fieldRule: { kind: 'buff', tag: 'Increase Damage Given', percent: 15 },
        terrainPillars: 6, // terrain debuts here — light cover, learn to use it
        dynamicHazards: [{ kind: 'geyser', count: 3, pct: 4, everyRounds: 3 }], // geysers debut — learn the beat
        enemies: [{ aiId: 'grunt-bandit', count: 5 }, { aiId: 'grunt-archer', count: 4, spawnRound: 2 }],
        features: [pylon(12, 8), pylon(12, 8), pylon(12, 8), ward(12, 8, 20)],
        firstClearReward: { ryo: 600, xp: 220, boneCharms: 5 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'crossfire-glade',
        briefing: {
            situation: 'Bandits pin the glade while Archers prepare converging fire from the upper ruins.',
            tactics: [
                'Use the six stone pillars and Warded Stone to break the Archers\' sightlines.',
                'Use the 15% squad damage bonus to break the first Bandit line quickly.',
                'Step off glowing vent tiles before they erupt, and save your healing for later in the fight.',
            ],
            warnings: ['Five Bandits open the fight; four Archers enter on round 2.', 'Three geysers first erupt on round 3, then repeat every 3 rounds.'],
        },
    },
    {
        id: 3, name: 'Frozen Gauntlet', biome: 'snow', objective: 'defeat-all',
        roundBudget: 9, map: towerArenaMap('compact'), fieldRule: { kind: 'hazard', tag: 'Drain', percent: 2 },
        terrainPillars: 8,
        // Reworked off "reach the goal" (too easy here) into a hazard-strewn brawl. The Drain
        // field rule bleeds chakra — the well is the counter-play if you go claim it.
        boardObjects: [{ kind: 'font', resource: 'chakra', percent: 20, cap: 40, label: 'Chakra Well' }],
        dynamicHazards: [{ kind: 'geyser', count: 4, pct: 4, everyRounds: 3 }],
        // Six opening opponents establish the shield/well puzzle; the second
        // line arrives after squads have had time to reposition and break it.
        enemies: [{ aiId: 'grunt-blocker', count: 4 }, { aiId: 'grunt-archer', count: 2 },
            { aiId: 'grunt-blocker', count: 2, spawnRound: 5 }, { aiId: 'grunt-archer', count: 2, spawnRound: 5 }],
        features: [pylon(12, 8), hazard(12, 8), hazard(12, 8)],
        firstClearReward: { ryo: 800, xp: 300 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'frozen-gauntlet',
        briefing: {
            situation: 'Shieldmen lock the frozen court while an old floor seal drains health and chakra from every exposed shinobi.',
            tactics: [
                'Control the Chakra Well early so the squad can sustain techniques through the Drain.',
                'When a Shieldman uses Iron Brace, go around him and hit someone else. Stay out of reach of Shield Bash, because it stuns.',
                'Use safe pillar lanes to close on the Archers before crossfire overwhelms the court.',
            ],
            warnings: ['Four Shieldmen and two Archers open the fight; two of each reinforce on round 5.', 'Drain returns every round; four geysers begin on round 3 and two static hazard zones remain active.'],
        },
    },
    {
        id: 4, name: 'Courtyard Counterattack', biome: 'central', objective: 'defeat-all',
        roundBudget: 8, map: towerArenaMap('compact'), fieldRule: { kind: 'debuff', tag: 'Increase Damage Taken', percent: 10 },
        // A short reinforcement battle: victory follows the final enemy, not a timer.
        enemies: [
            { aiId: 'grunt-bandit', count: 3 }, { aiId: 'grunt-brute', count: 1 },
            { aiId: 'grunt-archer', count: 2, spawnRound: 2 },
            { aiId: 'grunt-bandit', count: 2, spawnRound: 3 },
            { aiId: 'grunt-brute', count: 1, spawnRound: 3 },
        ],
        features: [pylon(12, 8), pylon(12, 8), ward(12, 8, 25)],
        firstClearReward: { ryo: 1000, xp: 380, fateShards: 5 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'hold-the-line',
        briefing: {
            situation: 'A rogue shinobi squad is regrouping in the central court. Break its counterattack and clear the route to the Warden.',
            tactics: [
                'Cut down the opening fighters before their Archer support arrives.',
                'Use the Warded Stone to absorb the Archers\' ranged pressure when their wave appears.',
                'Rotate wounded fighters because the exposed court increases squad damage taken by 10%.',
            ],
            warnings: ['Defeat every enemy, including reinforcements. Eight rounds is the score par, not a survival timer.', 'Archers arrive on round 2; the remaining Bandits and Brute arrive on round 3.'],
        },
    },
    {
        id: 5, name: 'Warden of the Spire', biome: 'volcano', objective: 'defeat-boss',
        roundBudget: 14, map: towerArenaMap('major'), fieldRule: { kind: 'buff', tag: 'Increase Damage Given', percent: 10 },
        terrainPillars: 10,
        // FIRST BOSS — the wall. BULWARK (half damage while guards live) + AEGIS (fresh shield
        // at each gate) + hunts the softest guard. Deliberately NO telegraphed strike yet:
        // the player's first boss teaches "break the guards, burn the shield, protect your
        // squishy" — strikes debut on floor 7.
        enemies: [{ aiId: 'grunt-bandit', count: 3 }, { aiId: 'grunt-acolyte', count: 2, spawnRound: 2 }],
        boss: { aiId: 'boss-warden', hp: 30000, phases: [60, 30], mechanic: 'bulwark', targetMode: 'squishiest', aegis: { shieldPct: 17 }, transformation: 'warden-obsidian-colossus',
            squadStrikes: [{ kind: 'soak', pct: 5, radius: 2, soakers: 3, everyRounds: 4, firstRound: 3 }, { kind: 'channel', pct: 12, breakPct: 4 }] },
        features: [pylon(14, 10), pylon(14, 10), pylon(14, 10), ward(14, 10, 25)],
        firstClearReward: { ryo: 2000, xp: 800, fateShards: 10, milestone: 'tower-floor-5' },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'spire-warden',
        briefing: {
            situation: 'The Warden advances behind living guards and layered Aegis shields. Break the guard line, then strike together when the shield drops.',
            tactics: [
                'Defeat every guard first. While one is alive, Bulwark cuts damage to the Warden by 50%.',
                'Protect the lowest-defense ally from the Warden\'s focus and pulling strike.',
                'Coordinate burst windows after the Aegis rises at 60% and 30% health.',
            ],
            warnings: [
                'Three Bandits open the chamber and two Acolytes enter on round 2.',
                'The Warden has no recurring telegraphed strike, but each phase shield must be broken.',
                'At 50% health the Warden becomes the Obsidian Colossus. It takes less damage, but Water techniques crack its shell.',
            ],
        },
    },
    {
        id: 6, name: 'The Acolyte Coven', biome: 'shadow', objective: 'defeat-all',
        roundBudget: 10, map: towerArenaMap('standard'), fieldRule: { kind: 'none' },
        terrainPillars: 8,
        // A contested battle shrine mid-board: whoever holds it hits harder — take it and keep it.
        boardObjects: [{ kind: 'shrine', percent: 10, label: 'Battle Shrine' }, { kind: 'font', resource: 'chakra', percent: 20, cap: 40, label: 'Chakra Well' }],
        dynamicHazards: [{ kind: 'geyser', count: 4, pct: 4, everyRounds: 3 }],
        enemies: [{ aiId: 'grunt-acolyte', count: 5 }, { aiId: 'grunt-brute', count: 4 }],
        features: [pylon(12, 10), pylon(12, 10), pylon(12, 10), hazard(12, 10)],
        firstClearReward: { ryo: 1400, xp: 550, boneCharms: 8 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'acolyte-coven',
        briefing: {
            situation: 'The Coven and its Brute enforcers are fighting for a shrine that empowers whichever side controls it.',
            tactics: [
                'Remove Acolytes before their ground control divides the squad.',
                'Take the Battle Shrine in the center and hold it. It gives your team 10% more damage.',
                'Rotate through the Chakra Well and keep Brute knockbacks away from active vents.',
            ],
            warnings: ['All nine enemies begin together and either team can benefit from the shrine.', 'Four geysers first erupt on round 3 while one static hazard remains active.'],
        },
    },
    {
        id: 7, name: 'The Hollow Revenant', biome: 'shadow', objective: 'defeat-all-then-boss',
        roundBudget: 16, map: towerArenaMap('standard'), fieldRule: { kind: 'none' },
        terrainPillars: 10,
        // REGEN: the Revenant heals every round — burst it down through the heal. It hunts the
        // squad's sustain (Heal/Lifesteal/Siphon/Shield carriers) to win the attrition race.
        // A healing spring + chakra well are the squad's own sustain to contest back with.
        boardObjects: [{ kind: 'font', resource: 'hp', percent: 8, cap: 120, label: 'Healing Spring' }, { kind: 'font', resource: 'chakra', percent: 20, cap: 40, label: 'Chakra Well' }],
        enemies: [{ aiId: 'grunt-acolyte', count: 3 }],
        // VOLLEY — telegraphed strikes DEBUT here: a barrage at the nearest shinobi every 3
        // rounds. Violet tiles + a full round to scatter teach the read on a forgiving 11%.
        boss: { aiId: 'boss-revenant', hp: 38000, phases: [66, 33], mechanic: 'regen', regenFlatCap: 650, targetMode: 'support', strike: { kind: 'volley', pct: 11, radius: 1, everyRounds: 3 },
            squadStrikes: squadRotation({ kind: 'volley', pct: 11, radius: 1, everyRounds: 3 }),
            squadAreaJutsu: [
                { id: 'revenant-grave-tide', name: 'Grave Tide', type: 'Genjutsu', element: 'Water', ap: 60, range: 4, effectPower: 46, method: 'AOE_BURST', burstRadius: 2, cooldown: 3, tags: [{ name: 'Decrease Damage Given', percent: 10 }], aiPriority: 64 },
            ] },
        features: [pylon(12, 10), pylon(12, 10), pylon(12, 10), ward(12, 10, 25)],
        firstClearReward: { ryo: 2400, xp: 950, fateShards: 12 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'hollow-revenant',
        briefing: {
            situation: 'Three Acolytes hold a barrier around the Hollow Revenant while it rebuilds itself from the flooded catacomb.',
            tactics: [
                'Defeat the Acolytes to lower the boss barrier before attempting a burn.',
                'Hold both recovery fonts. Enemies can heal from them too if you give up the ground.',
                'Move out of Death Mark or disrupt a pylon to interrupt it. Clear Grave Mirror before resuming damage.',
            ],
            warnings: ['The Revenant regenerates up to 650 health every round and hunts support-oriented shinobi.', 'Death Mark locks a radius-one zone on round 2 and repeats every 3 rounds. A miss exposes the boss.'],
        },
    },
    {
        id: 8, name: 'Vanguard Ambush', biome: 'central', objective: 'defeat-all',
        roundBudget: 12, map: towerArenaMap('standard'), fieldRule: { kind: 'debuff', tag: 'Increase Damage Taken', percent: 10 },
        // Defeat the ambush force; no escort actor or separate survival condition.
        enemies: [{ aiId: 'grunt-bandit', count: 4 }, { aiId: 'grunt-brute', count: 2 }, { aiId: 'grunt-archer', count: 3, spawnRound: 2 }],
        features: [pylon(12, 10), pylon(12, 10), ward(12, 10, 25), hazard(12, 10)],
        firstClearReward: { ryo: 1800, xp: 700, fateShards: 8 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'escort-vanguard',
        briefing: {
            situation: 'Enemy ambushers control the central ruin. Eliminate the Brute-led front line and the Archers covering its retreat.',
            tactics: [
                'Use the ward to withstand the Brute-led front line while your squad closes on the Archers.',
                'Eliminate the round-2 Archers before their crossfire divides the squad.',
                'Keep safe ground behind your fighters so Brute knockbacks cannot drive them into the hazard.',
            ],
            warnings: ['Four Bandits and two Brutes begin the ambush; three Archers enter on round 2.', 'Every enemy must fall; 12 rounds is the par pace, not a time limit.'],
        },
    },
    {
        id: 9, name: 'Pit of Embers', biome: 'volcano', objective: 'kill-adds-first',
        roundBudget: 16, map: towerArenaMap('standard'), fieldRule: { kind: 'buff', tag: 'Increase Damage Given', percent: 10 },
        terrainPillars: 11,
        // SUMMON: the Ravager calls reinforcements at each phase — don't get swarmed. It presses
        // whoever's already wounded to snowball a kill through the swarm; the spring keeps the
        // line alive. (Nova debuts here — kept to ONE object so the swarm stays the story.)
        boardObjects: [{ kind: 'font', resource: 'hp', percent: 8, cap: 120, label: 'Healing Spring' }],
        dynamicHazards: [{ kind: 'geyser', count: 4, pct: 5, everyRounds: 3, firstRound: 2 }], // the pit erupts
        enemies: [{ aiId: 'grunt-brute', count: 2 }],
        // NOVA debut: the Ravager erupts a boss-centred blast — melee learns to back off mid-swarm.
        boss: { aiId: 'boss-ravager', phases: [66, 33], mechanic: 'summon', summonAiId: 'grunt-bandit', summonCount: 3, targetMode: 'lowest-hp', strike: { kind: 'nova', pct: 14, radius: 1, everyRounds: 2, firstRound: 2 },
            squadStrikes: squadRotation({ kind: 'nova', pct: 14, radius: 1, everyRounds: 2, firstRound: 2 }) },
        features: [pylon(12, 10), pylon(12, 10), pylon(12, 10), hazard(12, 10), hazard(12, 10)],
        firstClearReward: { ryo: 3000, xp: 1200, fateShards: 15 },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'pit-of-embers',
        briefing: {
            situation: 'Two Brutes sustain the Pit Ravager\'s barrier. More Bandits enter when it is badly wounded, trapping the squad between them and the vents.',
            tactics: [
                'Defeat the two Brutes, bring the boss down to 66% health, then turn on the Bandits it summons. Do the same at 33%.',
                'Back away from the boss before each even-round nova and leave vent tiles before they erupt.',
                'Hold the Healing Spring. The boss goes after whoever has the least health, so keep everyone healed.',
            ],
            warnings: ['Three Bandits appear at both 66% and 33% health, making the boss untargetable while they live.', 'The nova begins on round 2 every 2 rounds; four vents begin on round 2 every 3 rounds.'],
        },
    },
    {
        id: 10, name: 'The Spire Sovereign', biome: 'shadow', objective: 'defeat-boss',
        roundBudget: 18, map: towerArenaMap('major'), fieldRule: { kind: 'buff', tag: 'Increase Damage Given', percent: 10 },
        terrainPillars: 12,
        // ENRAGE: the Sovereign hits harder at every phase gate — race the clock. It focus-fires
        // the wounded, ruthlessly closing out kills as its damage escalates.
        enemies: [{ aiId: 'grunt-acolyte', count: 2 }, { aiId: 'grunt-brute', count: 2 }],
        // NOVA + CLOSING RING + PHASE PILLARS: the Sovereign slams the arena while it collapses
        // inward and stone erupts at every phase gate — the whole battlefield escalates with it.
        // The chips are flat %-maxHp OUTSIDE wMult, so nothing compounds the uncapped story enrage.
        // NOT a slam: a knockback would un-cluster the party away from the Sovereign's radius nuke,
        // trivializing the final wall. Its threat is the collapsing ring squeezing you IN — a nova fits.
        boss: { aiId: 'boss-sovereign', hp: 60000, phases: [75, 50, 25], mechanic: 'enrage', targetMode: 'lowest-hp', strike: { kind: 'nova', pct: 14, radius: 1, everyRounds: 2 }, phasePillars: 2,
            squadStrikes: squadRotation({ kind: 'nova', pct: 14, radius: 1, everyRounds: 2 }), transformation: 'sovereign-eclipse-brand',
            // Level-75 Rill squads won with ~42% HP left; tuned 2026-12-10 toward 5-30%.
            hpScale: 1.5, damageScale: 1.2,
            squadAreaFirst: true,
            squadAreaJutsu: [
                { id: 'sovereign-ashfall-crown', name: 'Ashfall Crown', type: 'Ninjutsu', element: 'Fire', ap: 60, range: 5, effectPower: 54, method: 'AOE_BURST', burstRadius: 2, cooldown: 3, tags: [{ name: 'Ignition', percent: 30 }], aiPriority: 60 },            ] },
        closingRing: { pct: 3, fromRound: 11, minRadius: 3 },
        features: [pylon(14, 10), pylon(14, 10), pylon(14, 10), pylon(14, 10), ward(14, 10, 25), hazard(14, 10)],
        firstClearReward: { ryo: 6000, xp: 2500, fateShards: 30, milestone: 'tower-floor-10' },
        ...CHAPTER_ONE_PRESENTATION,
        artKey: 'spire-sovereign',
        briefing: {
            situation: 'The Spire Sovereign forces more chakra through its seal as it is wounded. New walls rise while the outer summit breaks away around the squad.',
            tactics: [
                'Only the Sovereign has to fall, but deal with the Acolytes and Brutes too. The Acolytes poison the ground and the Brutes knock you back.',
                'Move toward the safe core before the outer ring becomes lethal after round 11.',
                'Clear Reflect and cleanse Wound or Poison before committing to the final enrage burn.',
            ],
            warnings: [
                'At 75%, 50%, and 25% health the Sovereign gains 35% damage and raises two new pillars.',
                'Ruin Charge begins on round 2 and repeats every 3 rounds. Bait it into pillars; the 3% closing ring first damages outer tiles on round 12.',
                'At 50% health the Eclipse Brand unbinds. The Sovereign drops its Reflect guard and hits harder, and the brand burns its own health every round.',
            ],
        },
    },
    // ─── Chapter 2: The Stormglass Rebellion ───────────────────────────────────────
    // The Sovereign's defeat opens a second ascent rather than resetting the lessons of
    // F1-F10. Each floor composes familiar, already-canonical systems into a new tactical
    // problem: layered waves → staged boss break → timed protection → collapsing gauntlet →
    // add-gated phase finale. No Chapter 2 rule exists outside Tower combat.
    {
        id: 11, name: 'Stormglass Breach', biome: 'forest', objective: 'defeat-all',
        roundBudget: 12, map: towerArenaMap('standard'), fieldRule: { kind: 'none' },
        terrainPillars: 9,
        boardObjects: [{ kind: 'font', resource: 'stamina', percent: 18, cap: 45, label: 'Grounding Font' }],
        dynamicHazards: [{ kind: 'geyser', count: 5, pct: 5, everyRounds: 3, firstRound: 2 }],
        enemies: [
            { aiId: 'stormglass-lancer', count: 4 },
            { aiId: 'stormglass-marksman', count: 3, spawnRound: 2 },
            { aiId: 'stormglass-weaver', count: 2, spawnRound: 4 },
        ],
        features: [pylon(12, 10), pylon(12, 10), ward(12, 10, 24), hazard(12, 10, 10)],
        firstClearReward: { ryo: 3500, xp: 1400, boneCharms: 10 },
        chapter: 2,
        chapterTitle: 'The Stormglass Rebellion',
        chapterSubtitle: 'Captured orders reveal a Stormveil splinter regiment holding five floors above the summit.',
        chapterSummary: "Dispatcher Aya has identified the regiment behind the occupation. Defeat its commanders, crush the bridge counterattack, and overthrow the Regent at the crown.",
        artKey: 'stormglass-breach',
        briefing: {
            situation: "The Sovereign's command seal opens an upper gate. The Regent's advance guard forms three defensive lines inside it.",
            tactics: [
                'Dislodge Lancers before their driving attacks pin the squad against charged ground.',
                'Close on Marksmen before their crossfire settles, then cleanse the Weavers\' seals.',
                'Use the Grounding Font to sustain movement through the final wave.',
            ],
            warnings: ['Marksmen arrive on round 2; Weavers enter on round 4.', 'Storm vents begin erupting on round 2, then repeat every 3 rounds.'],
        },
    },
    {
        id: 12, name: 'The Thunder Archive', biome: 'snow', objective: 'defeat-boss',
        roundBudget: 17, map: towerArenaMap('standard'), fieldRule: { kind: 'hazard', tag: 'Drain', percent: 3 },
        terrainPillars: 10,
        boardObjects: [{ kind: 'font', resource: 'chakra', percent: 20, cap: 45, label: 'Mnemonic Well' }],
        enemies: [{ aiId: 'stormglass-bastion', count: 2 }, { aiId: 'stormglass-weaver', count: 1, spawnRound: 3 }],
        boss: {
            aiId: 'boss-thunder-archivist', phases: [75, 50, 25], mechanic: 'bulwark',
            targetMode: 'support', strike: { kind: 'volley', pct: 12, radius: 1, everyRounds: 3, firstRound: 3 },
            squadStrikes: squadRotation({ kind: 'volley', pct: 12, radius: 1, everyRounds: 3, firstRound: 3 }),
            phasePillars: 1, aegis: { shieldPct: 12 },
            squadAreaJutsu: [
                { id: 'archivist-thunder-codex', name: 'Thunder Codex', type: 'Ninjutsu', element: 'Lightning', ap: 60, range: 5, effectPower: 50, method: 'AOE_BURST', burstRadius: 2, cooldown: 3, tags: [{ name: 'Increase Damage Taken', percent: 12 }], aiPriority: 64 },
            ],
        },
        features: [pylon(12, 10), pylon(12, 10), pylon(12, 10), ward(12, 10, 25)],
        firstClearReward: { ryo: 4500, xp: 1800, fateShards: 14 },
        chapter: 2,
        chapterTitle: 'The Stormglass Rebellion',
        chapterSubtitle: 'Captured orders reveal a Stormveil splinter regiment holding five floors above the summit.',
        chapterSummary: "Dispatcher Aya has identified the regiment behind the occupation. Defeat its commanders, crush the bridge counterattack, and overthrow the Regent at the crown.",
        artKey: 'thunder-archive',
        briefing: {
            situation: 'The Thunder Archivist commands the shinobi guarding the upper route. Defeat the commander through all three defensive phases to secure the archive.',
            tactics: [
                'Remove the Bastions to collapse the Archivist\'s Bulwark before attacking the commander.',
                'Claim the Mnemonic Well to offset the Archive\'s chakra drain.',
                'Scatter from the violet volley marker before it detonates.',
            ],
            warnings: [
                'Defeat the Archivist to win. Crossing its 75%, 50%, and 25% health gates does not end the fight.',
                'A Weaver enters on round 3 and sustains the Bulwark until removed.',
                'Every health gate raises an Aegis and changes the arena with a new pillar.',
            ],
        },
    },
    {
        id: 13, name: 'Bridge of a Thousand Bolts', biome: 'central', objective: 'defeat-all',
        roundBudget: 10, map: towerArenaMap('standard'), fieldRule: { kind: 'debuff', tag: 'Increase Damage Taken', percent: 8 },
        terrainPillars: 7,
        boardObjects: [{ kind: 'font', resource: 'hp', percent: 8, cap: 140, label: 'Wayfarer Spring' }],
        dynamicHazards: [{ kind: 'geyser', count: 6, pct: 5, everyRounds: 2, firstRound: 2 }],
        enemies: [
            { aiId: 'stormglass-lancer', count: 2 }, { aiId: 'stormglass-marksman', count: 1 },
            { aiId: 'stormglass-lancer', count: 2, spawnRound: 2 },
            { aiId: 'stormglass-marksman', count: 2, spawnRound: 3 },
            { aiId: 'stormglass-bastion', count: 1, spawnRound: 4 },
            { aiId: 'stormglass-weaver', count: 2, spawnRound: 4 },
        ],
        features: [pylon(12, 10), pylon(12, 10), ward(12, 10, 28), hazard(12, 10, 10)],
        firstClearReward: { ryo: 4200, xp: 1700, fateShards: 10 },
        chapter: 2,
        chapterTitle: 'The Stormglass Rebellion',
        chapterSubtitle: 'Captured orders reveal a Stormveil splinter regiment holding five floors above the summit.',
        chapterSummary: "Dispatcher Aya has identified the regiment behind the occupation. Defeat its commanders, crush the bridge counterattack, and overthrow the Regent at the crown.",
        artKey: 'thousand-bolt-bridge',
        briefing: {
            situation: 'The Stormglass regiment has barricaded the lightning bridge. Defeat its assault squads to open the final approach to the crown.',
            tactics: [
                'Fight from the ward when the Lancers close, then push into the Marksmen behind them.',
                'Break away to eliminate Marksmen and Weavers when their waves appear.',
                'Rotate injured fighters through the Wayfarer Spring while the squad controls the bridge.',
            ],
            warnings: ['Defeat every enemy to win; ten rounds is the score par, not a survival timer.', 'Attack waves arrive on rounds 2, 3, and 4 while bridge vents erupt every even round.'],
        },
    },
    {
        id: 14, name: 'Hall of Broken Reflections', biome: 'shadow', objective: 'defeat-all',
        roundBudget: 14, map: towerArenaMap('standard'), fieldRule: { kind: 'buff', tag: 'Increase Damage Given', percent: 8 },
        terrainPillars: 12,
        closingRing: { pct: 3, fromRound: 8, minRadius: 4 },
        boardObjects: [{ kind: 'shrine', percent: 8, label: 'Prism Shrine' }],
        dynamicHazards: [{ kind: 'geyser', count: 5, pct: 5, everyRounds: 3, firstRound: 3 }],
        enemies: [
            { aiId: 'stormglass-bastion', count: 3 }, { aiId: 'stormglass-marksman', count: 2 },
            { aiId: 'stormglass-weaver', count: 3, spawnRound: 3 },
            { aiId: 'stormglass-lancer', count: 3, spawnRound: 5 },
        ],
        features: [pylon(12, 10), pylon(12, 10), pylon(12, 10), ward(12, 10, 24), hazard(12, 10, 11)],
        firstClearReward: { ryo: 5000, xp: 2100, fateShards: 12, boneCharms: 12 },
        chapter: 2,
        chapterTitle: 'The Stormglass Rebellion',
        chapterSubtitle: 'Captured orders reveal a Stormveil splinter regiment holding five floors above the summit.',
        chapterSummary: "Dispatcher Aya has identified the regiment behind the occupation. Defeat its commanders, crush the bridge counterattack, and overthrow the Regent at the crown.",
        artKey: 'broken-reflections',
        briefing: {
            situation: 'The Regiment uses mirrored screens to create overlapping firing lanes while the outer galleries close toward the central shrine.',
            tactics: [
                'Break a Bastion lane, then contest the Prism Shrine before the ranged wave arrives.',
                'Use pillars to shorten sightlines and force Marksmen toward the squad.',
                'Move inward before the closing ring leaves the outer galleries unsafe.',
            ],
            warnings: ['Weavers enter on round 3; Lancers flank on round 5.', 'The safe area contracts after round 8.'],
        },
    },
    {
        id: 15, name: 'The Stormglass Crown', biome: 'volcano', objective: 'kill-adds-first',
        roundBudget: 20, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        terrainPillars: 13,
        closingRing: { pct: 3, fromRound: 11, minRadius: 3 },
        boardObjects: [{ kind: 'font', resource: 'hp', percent: 8, cap: 150, label: 'Eye of the Storm' }],
        dynamicHazards: [{ kind: 'geyser', count: 6, pct: 5, everyRounds: 3, firstRound: 2 }],
        enemies: [{ aiId: 'stormglass-bastion', count: 2 }, { aiId: 'stormglass-marksman', count: 2 }],
        boss: {
            aiId: 'boss-stormglass-regent', phases: [70, 40], mechanic: 'summon',
            summonAiId: 'stormglass-weaver', summonCount: 2, targetMode: 'support',
            strike: { kind: 'slam', pct: 12, radius: 1, everyRounds: 3, firstRound: 2 },
            squadStrikes: squadRotation({ kind: 'slam', pct: 12, radius: 1, everyRounds: 3, firstRound: 2 }),
            phasePillars: 2, aegis: { shieldPct: 10 }, transformation: 'regent-storm-hermit',
            // Level-100 Rill squads never won here (boss left at ~78%, 3 in 4 wiped).
            // Tuned 2026-12-10 to 3 in 4 wins with ~24% HP left.
            hpScale: 0.55, damageScale: 0.75,
        },
        features: [pylon(14, 10), pylon(14, 10), pylon(14, 10), pylon(14, 10), ward(14, 10, 25), hazard(14, 10, 12), hazard(14, 10, 12)],
        firstClearReward: { ryo: 9000, xp: 3600, fateShards: 45, boneCharms: 15, milestone: 'tower-floor-15' },
        chapter: 2,
        chapterTitle: 'The Stormglass Rebellion',
        chapterSubtitle: 'Captured orders reveal a Stormveil splinter regiment holding five floors above the summit.',
        chapterSummary: "Dispatcher Aya has identified the regiment behind the occupation. Defeat its commanders, crush the bridge counterattack, and overthrow the Regent at the crown.",
        artKey: 'stormglass-crown',
        briefing: {
            situation: 'The Stormglass Regent uses mirrored pylons to drive a storm array over the upper spire. Clear the retainers, then shut the array down.',
            tactics: [
                'Destroy every retainer to lower the Crown Barrier before attacking the Regent.',
                'At each phase gate, eliminate the summoned Weavers before resuming damage.',
                'Read the Regent\'s slam and avoid being knocked from the safe core into an active vent.',
            ],
            warnings: [
                'You can\'t target the Regent while any retainer or summoned Weaver is alive.',
                'The arena reshapes at 70% and 40% HP, then contracts after round 11.',
                'At 50% health the Regent attunes to the storm and charges a strike that hits the whole squad whenever its guards are down. Deal 5% of its health in that round, or stun it, to break the charge. The storm also leaves it exposed and drains its health.',
            ],
        },
    },
];

export const FLOOR_CATALOG: readonly TowerFloor[] = AUTHORED_STORY_FLOORS.map(floor => ({
    ...floor,
    balanceFor: 4,
    squadBalance: 'four-player-v1',
    recommendedLevel: Math.min(100, 30 + (floor.id - 1) * 5),
}));

// ─── Clan Boss floors (api/clan-boss) ────────────────────────────────────────
// A SEPARATE registry in a reserved id range (9001+), so the public tower catalog
// (FLOOR_CATALOG / TOWER_FLOOR_COUNT / the floor-list UI) is untouched. getFloor()
// resolves these so the shared action/engine loop drives a clan-boss assault; the
// public /api/towers/start rejects them (isPublicFloor). Order + mechanic MUST match
// CLAN_BOSSES in api/clan-boss/_storage.ts (a test pins it). balanceFor: 3 (party of
// 3 clanmates). No firstClearReward — clan-boss rewards are paid weekly by the cron.
export const CLAN_BOSS_FLOOR_BASE = 9001;
export const CLAN_BOSS_FLOORS: readonly TowerFloor[] = [
    {
        id: CLAN_BOSS_FLOOR_BASE + 0, name: 'The Oni Warlord', biome: 'volcano', objective: 'defeat-boss',
        roundBudget: 18, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        enemies: [{ aiId: 'grunt-brute', count: 3 }],
        // Elite kit: focus-fires the wounded + a periodic SEISMIC SLAM — the Warlord's ground-pound
        // hurls the caught back (fits a melee brute, and scatter costs less here than on the razor-tuned
        // story floors). Gentle cadence (every 4) keeps the weekly chip economy intact — tune with clan balance.
        boss: { aiId: 'clan-boss-oni', phases: [75, 50, 25], mechanic: 'enrage', targetMode: 'lowest-hp', strike: { kind: 'slam', pct: 12, radius: 1, everyRounds: 3 }, squadStrikes: squadRotation({ kind: 'slam', pct: 12, radius: 1, everyRounds: 3 }), damageScale: 2 },
        features: [pylon(14, 10), pylon(14, 10), pylon(14, 10), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        id: CLAN_BOSS_FLOOR_BASE + 1, name: 'Abyssal Leviathan', biome: 'snow', objective: 'defeat-boss',
        roundBudget: 18, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        enemies: [{ aiId: 'grunt-acolyte', count: 2 }],
        boss: { aiId: 'clan-boss-leviathan', phases: [66, 33], mechanic: 'summon', summonAiId: 'grunt-bandit', summonCount: 2, targetMode: 'lowest-hp', strike: { kind: 'nova', pct: 12, radius: 1, everyRounds: 3 }, squadStrikes: squadRotation({ kind: 'nova', pct: 12, radius: 1, everyRounds: 3 }), damageScale: 1.2 },
        features: [pylon(14, 10), pylon(14, 10), pylon(14, 10), hazard(14, 10)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        id: CLAN_BOSS_FLOOR_BASE + 2, name: 'The Fallen Kage', biome: 'shadow', objective: 'defeat-boss',
        roundBudget: 18, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        enemies: [{ aiId: 'grunt-acolyte', count: 3 }],
        // The operation can be entered solo. Cap regeneration below a competent
        // solo player's per-round pressure so the low-population fallback always
        // banks progress instead of hitting a binary percentage-heal wall.
        boss: { aiId: 'clan-boss-kage', phases: [66, 33], mechanic: 'regen', regenFlatCap: 150, targetMode: 'support', strike: { kind: 'volley', pct: 12, radius: 1, everyRounds: 3 }, squadStrikes: squadRotation({ kind: 'volley', pct: 12, radius: 1, everyRounds: 3 }) },
        features: [pylon(14, 10), pylon(14, 10), pylon(14, 10), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        id: CLAN_BOSS_FLOOR_BASE + 3, name: 'Ancient Stone Golem', biome: 'central', objective: 'defeat-boss',
        roundBudget: 20, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        // BULWARK: the golem takes half damage while its guards live — break them first.
        // Elite kit hunts the softest guard + a periodic nova (no aegis — a shield would absorb
        // boss-HP damage and shrink the weekly chip pool).
        enemies: [{ aiId: 'grunt-blocker', count: 3 }],
        boss: { aiId: 'clan-boss-golem', phases: [60, 30], mechanic: 'bulwark', targetMode: 'squishiest', strike: { kind: 'nova', pct: 12, radius: 1, everyRounds: 3 }, squadStrikes: squadRotation({ kind: 'nova', pct: 12, radius: 1, everyRounds: 3 }), damageScale: 1.2 },
        features: [pylon(14, 10), pylon(14, 10), ward(14, 10, 25), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
];

// ─── Clan objective finales (api/clan/_objective-finale.ts) ──────────────────
// Reserved ids 9101+, like the Clan Boss floors: getFloor() resolves them for the
// shared action loop, and the public /api/towers/start refuses them. A finale is
// fought by 1–4 clanmates (a lone player gets one novice AI ally), so the floors
// are balanced for 3. No firstClearReward: the objective payout pays the clan.
export const CLAN_OBJECTIVE_FLOOR_BASE = 9101;
export const CLAN_OBJECTIVE_FLOORS: readonly TowerFloor[] = [
    {
        id: CLAN_OBJECTIVE_FLOOR_BASE + 0, name: 'Bandits at the Festival', biome: 'forest', objective: 'defeat-all',
        roundBudget: 14, map: towerArenaMap('standard'), fieldRule: { kind: 'none' },
        enemies: [{ aiId: 'grunt-bandit', count: 4 }, { aiId: 'grunt-archer', count: 2, spawnRound: 3 }, { aiId: 'grunt-brute', count: 1, spawnRound: 4 }],
        features: [pylon(12, 10), ward(12, 10, 22)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        id: CLAN_OBJECTIVE_FLOOR_BASE + 1, name: 'The Bandit Chief', biome: 'snow', objective: 'defeat-boss',
        roundBudget: 16, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        enemies: [{ aiId: 'grunt-bandit', count: 2 }, { aiId: 'grunt-archer', count: 1, spawnRound: 2 }],
        boss: { aiId: 'boss-warden', hp: 14000, phases: [50], mechanic: 'enrage', targetMode: 'lowest-hp' },
        features: [pylon(14, 10), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        // Claim New Ground: hold the outpost through waves of attackers.
        id: CLAN_OBJECTIVE_FLOOR_BASE + 2, name: 'Siege of the Outpost', biome: 'central', objective: 'survive',
        roundBudget: 10, map: towerArenaMap('standard'), fieldRule: { kind: 'none' },
        terrainPillars: 6,
        enemies: [
            { aiId: 'grunt-bandit', count: 3 },
            { aiId: 'grunt-archer', count: 2, spawnRound: 3 },
            { aiId: 'grunt-brute', count: 2, spawnRound: 5 },
            { aiId: 'grunt-bandit', count: 3, spawnRound: 7 },
        ],
        features: [ward(12, 10, 25), ward(12, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        // Avenge the Clan: break the rival's guard line, then its captain.
        id: CLAN_OBJECTIVE_FLOOR_BASE + 3, name: 'Raid on the Rival', biome: 'shadow', objective: 'defeat-all-then-boss',
        roundBudget: 16, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        terrainPillars: 8,
        enemies: [{ aiId: 'grunt-blocker', count: 2 }, { aiId: 'grunt-archer', count: 2 }, { aiId: 'grunt-acolyte', count: 1, spawnRound: 3 }],
        boss: { aiId: 'boss-warden', hp: 18000, phases: [60, 30], mechanic: 'bulwark', targetMode: 'squishiest' },
        features: [pylon(14, 10), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        // Forge a Legendary Blade: raiders attack the forge; keep the smith alive.
        id: CLAN_OBJECTIVE_FLOOR_BASE + 4, name: 'Raid on the Forge', biome: 'volcano', objective: 'protect-npc',
        roundBudget: 10, map: towerArenaMap('standard'), fieldRule: { kind: 'none' },
        npc: { aiId: 'grunt-blocker' },
        enemies: [
            { aiId: 'grunt-bandit', count: 3 },
            { aiId: 'grunt-archer', count: 2, spawnRound: 3 },
            { aiId: 'grunt-brute', count: 2, spawnRound: 6 },
        ],
        features: [ward(12, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        // Recover a Forbidden Scroll: break out of the vault with the scroll. The
        // exit (far right edge) opens on round 4, while the guards close in and more
        // pour in from the exit side, so the party has to fight its way through.
        id: CLAN_OBJECTIVE_FLOOR_BASE + 5, name: 'The Escape', biome: 'shadow', objective: 'reach-tile',
        roundBudget: 10, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        goalTile: 5 * 14 + 13, goalOpensRound: 4,
        terrainPillars: 8,
        enemies: [
            { aiId: 'grunt-blocker', count: 2 },
            { aiId: 'grunt-archer', count: 2 },
            { aiId: 'grunt-bandit', count: 3, spawnRound: 3 },
            { aiId: 'grunt-brute', count: 2, spawnRound: 5 },
        ],
        features: [ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        // Summoning Contract: the Keeper of the Contract tests the clan before the
        // spirits will answer it, calling lesser spirits to its side as it bleeds.
        id: CLAN_OBJECTIVE_FLOOR_BASE + 6, name: 'The Keeper\'s Trial', biome: 'forest', objective: 'defeat-boss',
        roundBudget: 16, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        terrainPillars: 6,
        enemies: [{ aiId: 'grunt-acolyte', count: 2 }, { aiId: 'grunt-archer', count: 1, spawnRound: 3 }],
        boss: { aiId: 'boss-warden', hp: 16000, phases: [66, 33], mechanic: 'summon', summonAiId: 'grunt-acolyte', summonCount: 2, targetMode: 'lowest-hp' },
        features: [pylon(14, 10), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
    {
        // Clear the Catacombs: the guardian of the lowest vault raises the dead of
        // its hall each time it loses a third of its health.
        id: CLAN_OBJECTIVE_FLOOR_BASE + 7, name: 'The Deepest Guardian', biome: 'shadow', objective: 'defeat-boss',
        roundBudget: 16, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        terrainPillars: 8,
        enemies: [{ aiId: 'grunt-brute', count: 2 }, { aiId: 'grunt-acolyte', count: 1, spawnRound: 3 }],
        boss: { aiId: 'boss-revenant', hp: 18000, phases: [66, 33], mechanic: 'summon', summonAiId: 'grunt-bandit', summonCount: 2, targetMode: 'lowest-hp' },
        features: [pylon(14, 10), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    },
];

// ─── Tailed beasts (docs/clan-objectives-plan.md, Phase 4) ───────────────────
// Reserved ids 9201–9209, one per tail count. A beast is a Clan Boss: the clan's
// weekly pool sets its HP. More tails means more phase gates, more guards, more
// seal stones and a faster strike. At half health it rages
// (towers/_boss-forms.ts tailedBeastRagePlan). Registered in getFloor with the
// painted art (owner ruling 2026-12-02); api/clan-boss/_storage.ts puts them in
// the weekly rotation.
export const TAILED_BEAST_FLOOR_BASE = 9201;
const BEAST_COUNTER: Record<string, string> = { Fire: 'Water', Water: 'Earth', Earth: 'Wind', Wind: 'Lightning', Lightning: 'Fire' };
const BEAST_GUARDS: Record<TailedBeastDef['mechanic'], string> = { enrage: 'grunt-brute', summon: 'grunt-acolyte', regen: 'grunt-acolyte', bulwark: 'grunt-blocker' };
export function tailedBeastFloor(beast: TailedBeastDef): TowerFloor {
    const band = Math.floor((beast.tails - 1) / 3);
    const seal = (): TowerFeature => ({ ...(pylon(14, 10) as Extract<TowerFeature, { kind: 'pylon' }>), element: beast.element, weakenElement: BEAST_COUNTER[beast.element], label: 'Seal Stone' });
    return {
        id: TAILED_BEAST_FLOOR_BASE + beast.tails - 1, name: beast.name, biome: beast.biome, objective: 'defeat-boss',
        roundBudget: 18 + band, map: towerArenaMap('major'), fieldRule: { kind: 'none' },
        enemies: [{ aiId: BEAST_GUARDS[beast.mechanic], count: 2 + band }],
        boss: {
            aiId: `beast-${beast.id}`, phases: [[66, 33], [75, 50, 25], [80, 60, 40, 20]][band]!, mechanic: beast.mechanic,
            ...(beast.mechanic === 'summon' ? { summonAiId: 'grunt-bandit', summonCount: 2 } : {}),
            ...(beast.mechanic === 'regen' ? { regenFlatCap: 150 } : {}),
            targetMode: beast.mechanic === 'bulwark' ? 'squishiest' : 'lowest-hp',
            strike: { kind: beast.strike, pct: 8 + band, radius: 1, everyRounds: band === 2 ? 3 : 4 },
            transformation: `beast-rage-${beast.id}`,
        },
        features: [...Array.from({ length: 2 + band }, seal), ward(14, 10, 25)],
        balanceFor: 3, firstClearReward: {},
    };
}

/** The nine beast floors, registered with their painted art (owner ruling 2026-12-02). */
export const TAILED_BEAST_FLOORS: readonly TowerFloor[] = TAILED_BEASTS.map(tailedBeastFloor);

export function getFloor(id: number): TowerFloor | undefined {
    return FLOOR_CATALOG.find(f => f.id === id) ?? CLAN_BOSS_FLOORS.find(f => f.id === id) ?? CLAN_OBJECTIVE_FLOORS.find(f => f.id === id)
        ?? TAILED_BEAST_FLOORS.find(f => f.id === id);
}

/** True only for the public 1..N tower floors — clan-boss floors are excluded so the
 *  normal /api/towers/start can't launch a clan-boss assault outside the clan flow. */
export function isPublicFloor(id: number): boolean {
    return FLOOR_CATALOG.some(f => f.id === id);
}

export const TOWER_FLOOR_COUNT = FLOOR_CATALOG.length;

// ─── Party size (2–4 scalable squad) ─────────────────────────────────────────
// The engine is N-actor, so party size is a RUN PARAMETER, not a fixed count — a
// duo, trio, or full squad all run the same floors. Floors are authored at
// MAX_PARTY_SIZE; smaller parties face enemies scaled by partyScaleFactor (the map,
// enemy positions, and objective are preserved — only enemy HP/damage scale, so the
// tactical puzzle stays intact). See docs/battle-towers-plan.md §28.
export const MIN_PARTY_SIZE = 2;
export const MAX_PARTY_SIZE = 4;
export const DEFAULT_PARTY_SIZE = 4;
// A small party never faces enemies weaker than this fraction of the 4-balance — keeps
// a duo a real fight, not a pushover. Starting curve; tune in the balance pass.
export const PARTY_SCALE_FLOOR = 0.6;

function clampPartySize(n: number): number {
    return Math.max(MIN_PARTY_SIZE, Math.min(MAX_PARTY_SIZE, Math.floor(Number(n) || DEFAULT_PARTY_SIZE)));
}

/** The party size a floor is balanced for (default MAX_PARTY_SIZE), clamped to [2,4]. */
export function getFloorBalanceFor(floor: TowerFloor): number {
    return clampPartySize(floor.balanceFor ?? DEFAULT_PARTY_SIZE);
}

/**
 * Enemy-strength multiplier for a party smaller than the floor's balance baseline.
 * Sub-linear: a smaller party has fewer actions, but co-op coordination means enemies
 * shouldn't drop to a strict head-count ratio. `partySize >= balanceFor` → 1.0 (floors
 * are authored at the max party and are never scaled UP). Tunable starting curve.
 */
export function partyScaleFactor(partySize: number, balanceFor: number = DEFAULT_PARTY_SIZE): number {
    const p = clampPartySize(partySize);
    const base = clampPartySize(balanceFor);
    if (p >= base) return 1;
    return Math.max(PARTY_SCALE_FLOOR, p / base);
}

/** Apply a party-scale factor to an enemy's scalar stat (HP / damage). Never scales up; floor of 1. */
export function scaleEnemyStat(value: number, factor: number): number {
    const f = Math.min(1, Math.max(0, factor));
    return Math.max(1, Math.round((Number(value) || 0) * f));
}
