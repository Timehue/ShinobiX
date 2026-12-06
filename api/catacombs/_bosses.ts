/**
 * The Catacombs bosses (step C-2 of docs/clan-objectives-plan.md, section 6).
 *
 * Nine bosses in three depths (owner ruling 2026-12-04: "9 bosses", drawn at
 * random, each with a specialty and a signature move, and more than one on a
 * floor so a party can split up). Each floor holds two, drawn from the run's
 * seed out of its depth's three. They fight on the Tower engine, like the Clan Boss and the world boss: a floor the
 * server builds and seals on the session (`embedFloor`), in an id range the
 * public Tower start refuses, with the mechanics that engine already has.
 *
 * Strength is NOT the Tower's party scaling, which treats one fighter as two.
 * A Catacombs boss has the same health however many fighters walk in.
 */
import { applyAiMasteryToActor } from '../_pve-ai-mastery.js';
import { sealTeamBossChallengeKit } from '../_boss-challenge-kit.js';
import { sealPveDifficultyBand } from '../_pve-band-seal.js';
import { scaleStatsForPveDifficulty } from '../_pve-difficulty.js';
import { aiStatBudgetForLevel } from '../_ai-level-curves.js';
import { maxHpForLevel } from '../_xp-engine.js';
import { teachPveGapClosingJutsu, type AiOpponentJutsu } from '../_ai-opponent-loadout.js';
import { pveAiItemCharges } from '../combat-core/ai-items.js';
import { initializeTowerTactics } from '../towers/_combat-tactics.js';
import { buildTowerEncounter, type SquadMemberInput } from '../towers/_encounter.js';
import { CLAN_BOSS_FLOORS, type TowerBoss, type TowerBiome, type TowerFloor } from '../towers/_floor-catalog.js';
import { requireEnemyTemplate, type EnemyJutsu, type EnemyTemplate } from '../towers/_enemy-templates.js';
import type { TowerSession } from '../towers/_tower-session.js';
import type { CatacombsSignature } from '../towers/_catacombs-signature.js';
import { CATACOMBS_BOSSES_PER_FLOOR } from '../../shared/catacombs-boss.js';
import { COMBAT_MAX_ROUNDS as MAX_ROUNDS } from '../../shared/combat-limits.js';

/** Reserved ids, beside the Clan Boss (9001+) and the world boss (9800). Never in the public catalog. */
export const CATACOMBS_BOSS_FLOOR_BASE = 9_600;
export const CATACOMBS_TOWER_ID = 'catacombs';

export type CatacombsFighters = 1 | 2 | 3;

/** The galleries (the upper floors), the bone levels (the middle), and the vault (the deepest floor). */
export type CatacombsBossTier = 'upper' | 'bone' | 'vault';
/** Owner ruling 2026-12-04: more than one boss on a floor, so a party can split up. */
export { CATACOMBS_BOSSES_PER_FLOOR };

export type CatacombsBoss = {
    id: string;
    name: string;
    tier: CatacombsBossTier;
    /** What the boss is good at, in a few words for the ready room and the call. */
    specialty: string;
    /** Its own move (api/towers/_catacombs-signature.ts), and how a fighter answers it. */
    signature: CatacombsSignature;
    signatureWarning: string;
    /** The existing enemy the boss takes its stats and school from. Its moves are its bloodline's. */
    template: string;
    /**
     * Owner ruling 2026-12-04: bosses "have aoe mechanics and have its own
     * bloodline to go with its theme not just damage and maybe raise its damage a
     * bit". The bloodline's techniques replace the template's borrowed ones; each
     * has an area blast and a ground technique.
     */
    bloodline: { name: string; about: string; jutsu: EnemyJutsu[] };
    biome: TowerBiome;
    mechanics: Omit<TowerBoss, 'aiId'>;
    /** The kind of guard beside it. How many is rolled for the run (`catacombsBossGuards`); `count` is no longer read. */
    guard: { aiId: string; count: Record<CatacombsFighters, number> };
    situation: string;
    warning: string;
};

/**
 * The nine bosses. Their numbers were approved by the owner on 2026-12-04 as
 * the starting point for testing, on a simulation in which two fully kitted
 * fighters won 36% of fights and three won 90% ("hard for 2 players 3 players
 * doable"). Re-run scripts/catacombs-boss-balance-sim.ts after changing any.
 * `template` is the existing enemy whose stats and school the boss borrows.
 */
const BLAST = { ap: 60, method: 'AOE_BURST', cooldown: 3, aiPriority: 55 } as const;
const GROUND = { ap: 60, effectPower: 0, target: 'EMPTY_GROUND', method: 'AOE_SPIRAL', cooldown: 4, aiPriority: 64 } as const;
const SELF = { ap: 60, element: 'None', range: 0, effectPower: 0, target: 'SELF', isUtility: true, cooldown: 6, aiPriority: 88 } as const;
const REACH = { ap: 50, effectPower: 28, cooldown: 2, aiPriority: 46 } as const;

export const CATACOMBS_BOSSES: readonly CatacombsBoss[] = [
    // ── The upper galleries (floors above the bone levels)
    {
        id: 'ossuary-warden', name: 'The Ossuary Warden', tier: 'upper', template: 'clan-boss-golem', biome: 'central',
        bloodline: { name: 'Bonewall', about: 'It raises the dead of the galleries as walls and spikes.', jutsu: [
            { ...BLAST, id: 'catacombs-bonewall-quake', name: 'Ossuary Quake', type: 'Taijutsu', element: 'Earth', range: 3, effectPower: 48 },
            { ...GROUND, id: 'catacombs-bonewall-ribs', name: 'Field of Ribs', type: 'Taijutsu', element: 'Earth', range: 4, tags: [{ name: 'Wound', percent: 15 }] },
            { ...SELF, id: 'catacombs-bonewall-plate', name: 'Bone Plate', type: 'Taijutsu', tags: [{ name: 'Shield', percent: 20 }], aiHpBelowPct: 65 },
        ] },
        specialty: 'Guards that shield it',
        mechanics: { phases: [60, 30], mechanic: 'bulwark', targetMode: 'squishiest', strike: { kind: 'slam', pct: 10, radius: 1, everyRounds: 3 } },
        guard: { aiId: 'grunt-blocker', count: { 1: 1, 2: 2, 3: 3 } },
        signature: { kind: 'muster', name: 'Muster the Dead', everyRounds: 4, firstRound: 4 },
        signatureWarning: 'Muster the Dead: every fourth round one fallen guard rises again. Kill the Warden before they do, or strike the guards down last.',
        situation: 'The Warden keeps the upper galleries. It takes half damage while any of its bone guards still stands.',
        warning: 'Its slam throws everyone near it back. Step out of the marked ground before the round ends.',
    },
    {
        id: 'gravedigger', name: 'The Gravedigger', tier: 'upper', template: 'boss-warden', biome: 'central',
        bloodline: { name: 'Gravesoil', about: 'The ground of the galleries opens where it points.', jutsu: [
            { ...BLAST, id: 'catacombs-gravesoil-wave', name: 'Burial Wave', type: 'Ninjutsu', element: 'Earth', range: 4, effectPower: 46 },
            { ...GROUND, id: 'catacombs-gravesoil-pit', name: 'Open Grave', type: 'Ninjutsu', element: 'Earth', range: 4, tags: [{ name: 'Increase Damage Taken', percent: 12 }] },
            { ...REACH, id: 'catacombs-gravesoil-hook', name: 'Grave Hook', type: 'Ninjutsu', element: 'Earth', range: 4, tags: [{ name: 'Pull', amount: 2 }] },
        ] },
        specialty: 'Pins one fighter in place',
        mechanics: { phases: [50], mechanic: 'enrage', strike: { kind: 'slam', pct: 8, radius: 1, everyRounds: 4 } },
        guard: { aiId: 'grunt-brute', count: { 1: 1, 2: 1, 3: 2 } },
        signature: { kind: 'entomb', name: 'Entomb', everyRounds: 4, firstRound: 3 },
        signatureWarning: 'Entomb: it reaches for the fighter nearest to it. If they are still within two tiles at the round\'s end, they are stunned for a round.',
        situation: 'The Gravedigger still works the upper galleries, and it buries whoever comes close.',
        warning: 'It hits harder once it has lost half its health.',
    },
    {
        id: 'shackled-abbot', name: 'The Shackled Abbot', tier: 'upper', template: 'clan-boss-kage', biome: 'shadow',
        bloodline: { name: 'Iron Litany', about: 'His prayers are chains, and they bind whoever hears them.', jutsu: [
            { ...BLAST, id: 'catacombs-litany-chains', name: 'Litany of Chains', type: 'Genjutsu', element: 'Wind', range: 4, effectPower: 44, tags: [{ name: 'Decrease Damage Given', percent: 10 }] },
            { ...GROUND, id: 'catacombs-litany-ring', name: 'Ring of Shackles', type: 'Genjutsu', element: 'Wind', range: 4, tags: [{ name: 'Recoil', percent: 12 }] },
            { ...SELF, id: 'catacombs-litany-ward', name: 'Penitent Ward', type: 'Genjutsu', tags: [{ name: 'Reflect', percent: 15 }], aiHpBelowPct: 45 },
        ] },
        specialty: 'Chains fighters together',
        mechanics: { phases: [66, 33], mechanic: 'summon', summonAiId: 'grunt-acolyte', summonCount: 1, targetMode: 'support', strike: { kind: 'volley', pct: 8, radius: 1, everyRounds: 3 } },
        guard: { aiId: 'grunt-acolyte', count: { 1: 1, 2: 1, 3: 2 } },
        signature: { kind: 'shackle', name: 'Grave Chain', everyRounds: 3, firstRound: 2 },
        signatureWarning: 'Grave Chain: it chains two of you together, or a lone fighter to the spot. End the round close to each other (or near where you stood) or the chain bites.',
        situation: 'The Abbot was chained to his gallery, and he shares the chain with visitors.',
        warning: 'He goes first for whoever heals or shields, and calls an acolyte each time he loses a third of his health.',
    },
    // ── The bone levels
    {
        id: 'lamp-eater', name: 'The Lamp Eater', tier: 'bone', template: 'clan-boss-leviathan', biome: 'shadow',
        bloodline: { name: 'Lightless Flame', about: 'It burns with the light it has swallowed, and the fire gives none back.', jutsu: [
            { ...BLAST, id: 'catacombs-lightless-flare', name: 'Swallowed Light', type: 'Ninjutsu', element: 'Fire', range: 3, effectPower: 50 },
            { ...GROUND, id: 'catacombs-lightless-dark', name: 'Guttering Dark', type: 'Ninjutsu', element: 'Fire', range: 5, tags: [{ name: 'Poison', percent: 10 }] },
            { ...REACH, id: 'catacombs-lightless-wick', name: 'Drawn Wick', type: 'Ninjutsu', element: 'Fire', range: 5, tags: [{ name: 'Pull', amount: 2 }] },
        ] },
        specialty: 'Punishes fighting from far away',
        mechanics: { phases: [66, 33], mechanic: 'summon', summonAiId: 'grunt-bandit', summonCount: 2, targetMode: 'support', strike: { kind: 'nova', pct: 10, radius: 1, everyRounds: 3 } },
        guard: { aiId: 'grunt-acolyte', count: { 1: 1, 2: 2, 3: 2 } },
        signature: { kind: 'snuff', name: 'Snuff the Lamps', everyRounds: 3, firstRound: 2 },
        signatureWarning: 'Snuff the Lamps: the light goes out, and the dark hurts anyone more than three tiles from it at the round\'s end.',
        situation: 'The Lamp Eater hunts the bone levels. It calls grave robbers to its side each time it loses a third of its health.',
        warning: 'It goes first for whoever heals or shields. The blast around it lands at the end of the round.',
    },
    {
        id: 'ash-palm-shinobi', name: 'The Ash-Palm Shinobi', tier: 'bone', template: 'boss-revenant', biome: 'shadow',
        bloodline: { name: 'Ash Vein', about: 'A medic line that turns flesh to ash and ash back to flesh.', jutsu: [
            { ...BLAST, id: 'catacombs-ashvein-bloom', name: 'Cinder Bloom', type: 'Genjutsu', element: 'Fire', range: 4, effectPower: 44, tags: [{ name: 'Wound', percent: 18 }] },
            { ...GROUND, id: 'catacombs-ashvein-fall', name: 'Ash Fall', type: 'Genjutsu', element: 'Fire', range: 4, tags: [{ name: 'Increase Damage Taken', percent: 10 }] },
            { ...SELF, id: 'catacombs-ashvein-mend', name: 'Mending Ash', type: 'Genjutsu', tags: [{ name: 'Absorb', percent: 20 }], aiHpBelowPct: 50 },
        ] },
        specialty: 'Heals from fighters beside it',
        mechanics: { phases: [70, 40], mechanic: 'enrage', targetMode: 'lowest-hp', strike: { kind: 'nova', pct: 8, radius: 1, everyRounds: 4 } },
        guard: { aiId: 'grunt-bandit', count: { 1: 1, 2: 2, 3: 2 } },
        signature: { kind: 'leech', name: 'Ash Palm', everyRounds: 3, firstRound: 3 },
        signatureWarning: 'Ash Palm: at the round\'s end he drains every fighter within two tiles and heals from each. Step back out of his reach that round.',
        situation: 'A clan medic who never left the bone levels. He mends himself from the living who stand beside him.',
        warning: 'He finishes the wounded first and hits harder as his health falls.',
    },
    {
        id: 'hollow-choir', name: 'The Hollow Choir', tier: 'bone', template: 'boss-ravager', biome: 'snow',
        bloodline: { name: 'Resonance', about: 'Its voices carry through stone and break what they touch.', jutsu: [
            { ...BLAST, id: 'catacombs-resonance-chord', name: 'Breaking Chord', type: 'Taijutsu', element: 'Wind', range: 3, effectPower: 52 },
            { ...GROUND, id: 'catacombs-resonance-dissonance', name: 'Dissonance', type: 'Taijutsu', element: 'Wind', range: 4, tags: [{ name: 'Recoil', percent: 12 }] },
            { ...SELF, id: 'catacombs-resonance-crescendo', name: 'Crescendo', type: 'Taijutsu', tags: [{ name: 'Increase Damage Given', percent: 20 }], aiHpBelowPct: 55 },
        ] },
        specialty: 'Breaks shields',
        mechanics: { phases: [60, 30], mechanic: 'bulwark', targetMode: 'support', strike: { kind: 'volley', pct: 10, radius: 1, everyRounds: 3 } },
        guard: { aiId: 'grunt-archer', count: { 1: 1, 2: 2, 3: 3 } },
        signature: { kind: 'sunder', name: 'Sunder the Wards', everyRounds: 3, firstRound: 3 },
        signatureWarning: 'Sunder the Wards: at the round\'s end its note breaks every shield, and hurts whoever was holding one.',
        situation: 'Many voices in one body. The Choir takes half damage while any of its singers still stands.',
        warning: 'Its volley marks the ground under one of you every third round.',
    },
    // ── The vault (the deepest floor)
    {
        id: 'first-interred', name: 'The First Interred', tier: 'vault', template: 'clan-boss-oni', biome: 'volcano',
        bloodline: { name: 'Elder Marrow', about: 'The oldest blood in the vault. It still burns.', jutsu: [
            { ...BLAST, id: 'catacombs-marrow-cleave', name: 'Marrow Cleave', type: 'Taijutsu', element: 'Fire', range: 3, effectPower: 54 },
            { ...GROUND, id: 'catacombs-marrow-fire', name: 'Tomb Fire', type: 'Taijutsu', element: 'Fire', range: 4, tags: [{ name: 'Wound', percent: 15 }] },
            { ...SELF, id: 'catacombs-marrow-oath', name: 'First Oath', type: 'Taijutsu', tags: [{ name: 'Increase Damage Given', percent: 15 }], aiHpBelowPct: 60 },
        ] },
        specialty: 'Grows deadlier the longer it lives',
        mechanics: { phases: [75, 50, 25], mechanic: 'enrage', targetMode: 'lowest-hp', aegis: { shieldPct: 8 }, strike: { kind: 'volley', pct: 10, radius: 1, everyRounds: 3 } },
        guard: { aiId: 'grunt-brute', count: { 1: 1, 2: 2, 3: 3 } },
        signature: { kind: 'toll', name: 'The Toll', everyRounds: 3, firstRound: 4 },
        signatureWarning: 'The Toll: a bell rings every third round, and each ring hits the weakest of you harder than the last. Keep them healed and end it soon.',
        situation: 'The guardian of the oldest vault. It hits harder and raises a shield each time it loses a quarter of its health.',
        warning: 'It finishes the wounded first, and its volley marks the ground under one of you every third round.',
    },
    {
        id: 'pale-regent', name: 'The Pale Regent', tier: 'vault', template: 'boss-sovereign', biome: 'shadow',
        bloodline: { name: 'Pale Court', about: 'The cold of a court that has sat in the dark for an age.', jutsu: [
            { ...BLAST, id: 'catacombs-palecourt-frost', name: 'Court of Frost', type: 'Ninjutsu', element: 'Water', range: 4, effectPower: 46, tags: [{ name: 'Wound', percent: 16 }] },
            { ...GROUND, id: 'catacombs-palecourt-decree', name: 'Regent Decree', type: 'Ninjutsu', element: 'Water', range: 5, tags: [{ name: 'Poison', percent: 10 }] },
            { ...SELF, id: 'catacombs-palecourt-crown', name: 'Pale Crown', type: 'Ninjutsu', tags: [{ name: 'Reflect', percent: 20 }], aiHpBelowPct: 45 },
        ] },
        specialty: 'Marks one fighter for death',
        mechanics: { phases: [66, 33], mechanic: 'summon', summonAiId: 'grunt-blocker', summonCount: 2, targetMode: 'squishiest', aegis: { shieldPct: 6 }, strike: { kind: 'nova', pct: 12, radius: 1, everyRounds: 3 } },
        guard: { aiId: 'grunt-blocker', count: { 1: 1, 2: 2, 3: 2 } },
        signature: { kind: 'death-mark', name: 'Death Mark', everyRounds: 3, firstRound: 2 },
        signatureWarning: 'Death Mark: it marks the healthiest of you, who takes more damage that round and is struck again if still beside it at the round\'s end.',
        situation: 'The Regent ruled the vault before it was a vault. It calls its guard and raises a shield each time it loses a third of its health.',
        warning: 'It goes for the most fragile fighter first.',
    },
    {
        id: 'doorless-king', name: 'The Doorless King', tier: 'vault', template: 'boss-stormglass-regent', biome: 'snow',
        bloodline: { name: 'Sealed Room', about: 'He bends the room itself. Walls, floor and distance answer him.', jutsu: [
            { ...BLAST, id: 'catacombs-sealedroom-walls', name: 'Walls Close In', type: 'Ninjutsu', element: 'Lightning', range: 5, effectPower: 50 },
            { ...GROUND, id: 'catacombs-sealedroom-noway', name: 'No Way Out', type: 'Ninjutsu', element: 'Lightning', range: 5, tags: [{ name: 'Increase Damage Taken', percent: 12 }] },
            { ...REACH, id: 'catacombs-sealedroom-summons', name: 'Royal Summons', type: 'Ninjutsu', element: 'Lightning', range: 5, tags: [{ name: 'Pull', amount: 2 }] },
        ] },
        specialty: 'Drags the farthest fighter to it',
        mechanics: { phases: [75, 50, 25], mechanic: 'enrage', targetMode: 'support', strike: { kind: 'slam', pct: 12, radius: 1, everyRounds: 3 } },
        guard: { aiId: 'grunt-archer', count: { 1: 1, 2: 2, 3: 3 } },
        signature: { kind: 'exchange', name: 'Grave Exchange', everyRounds: 4, firstRound: 3 },
        signatureWarning: 'Grave Exchange: at the round\'s end it changes places with whoever stands farthest from it.',
        situation: 'The King was sealed in a room with no door. He changes places with those who keep their distance.',
        warning: 'He goes first for whoever heals or shields, and his slam throws everyone near him back.',
    },
];

/**
 * Owner ruling 2026-12-04: a boss should "always have the same amount of
 * health if you fight by yourself or with your 2 teammates". Fighting together
 * is easier and costs the party time; fighting alone is the hard, fast way.
 * Asked whether damage and the guards should stop changing with party size
 * too, the owner answered "Yes, same boss". So every share here is 1, and the
 * guard does not depend on the party (see `catacombsBossGuards`).
 */
export const CATACOMBS_BOSS_SCALING: Record<CatacombsFighters, { hp: number; damage: number }> = {
    1: { hp: 1, damage: 1 },
    2: { hp: 1, damage: 1 },
    3: { hp: 1, damage: 1 },
};
/** A boss's health on floor 1 (in the 71-80 bracket), and how much each floor below adds. */
export const CATACOMBS_BOSS_BASE_HP = 9_000;
export const CATACOMBS_BOSS_HP_PER_FLOOR = 0.12;
/** The damage share of a boss's bloodline (a player's S-rank bloodline is 1.20). The owner asked to "raise its damage a bit". */
export const CATACOMBS_BOSS_BLOODLINE_MULT = 1.15;
/**
 * How much harder a boss and its guards hit, by bracket. Owner, 2026-12-04:
 * bosses "are supposed to be hard for 2 players 3 players doable", and "Yes,
 * about 2.5x" when shown that the simulated need was about that. The share
 * rises with the bracket because a maxed fighter closes the stat gap to the
 * boss as levels rise (scripts/catacombs-boss-balance-sim.ts).
 */
export const CATACOMBS_BOSS_BRACKET_DAMAGE: Readonly<Record<number, number>> = { 50: 2.1, 60: 2.1, 70: 2.1, 80: 2.2, 90: 2.6, 100: 3 };
export const catacombsBracketDamage = (bracket: number): number => CATACOMBS_BOSS_BRACKET_DAMAGE[bracket] ?? CATACOMBS_BOSS_BRACKET_DAMAGE[50]!;
/** D6: no shared turn timer. The fight ends at this round, as a loss. */
/**
 * Owner ruling 2026-12-06 ("lift the boss 20 round limit"): a boss fight has no round limit of its
 * own. It runs to the length every fight in the game is allowed, which the engine enforces.
 */
export const CATACOMBS_BOSS_ROUND_CAP = MAX_ROUNDS;

/**
 * Owner ruling 2026-12-04: bosses "scale in bracket tiers". First "1-20, 21-40,
 * 41-60, 61-80 and 81-100", then, with entry kept at level 50, "tighten the
 * bracket to every 10 levels". Each number is the top level of a bracket; a run
 * needs level 50, so the brackets in use are 41-50 (level 50 only) to 91-100.
 */
export const CATACOMBS_BOSS_BRACKETS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
/** The bracket the numbers above were written for: the boss templates are level 80. */
export const CATACOMBS_BOSS_BASE_BRACKET = 80;

/** A fight's bracket is that of its highest-level fighter (owner, 2026-12-04: "Highest level"). Returns the bracket's top level. */
export function catacombsBossBracket(levels: readonly number[]): number {
    const highest = Math.max(1, ...levels.map((level) => Math.floor(Number(level) || 1)));
    return CATACOMBS_BOSS_BRACKETS.find((top) => highest <= top) ?? CATACOMBS_BOSS_BASE_BRACKET + 20;
}

/**
 * How a bracket changes a boss and its guards. Both
 * shares come from the game's own curves, read at the bracket's top level
 * against level 80: health follows a player's health, stats follow the AI stat
 * budget. Strikes and signature moves are percentages of health, so they
 * already follow the fighters.
 */
export function catacombsBracketScaling(bracket: number): { hp: number; stats: number } {
    return {
        hp: maxHpForLevel(bracket) / maxHpForLevel(CATACOMBS_BOSS_BASE_BRACKET),
        stats: aiStatBudgetForLevel(bracket) / aiStatBudgetForLevel(CATACOMBS_BOSS_BASE_BRACKET),
    };
}

export const catacombsFighters = (count: number): CatacombsFighters => (count <= 1 ? 1 : count === 2 ? 2 : 3);

/** The depth a floor belongs to: the vault is the deepest floor, and the floors above it are halved. */
export function catacombsBossTier(floor: number, depth: number): CatacombsBossTier {
    if (floor >= depth) return 'vault';
    return floor <= Math.ceil((depth - 1) / 2) ? 'upper' : 'bone';
}

/**
 * The bosses that hold a floor in this run: `count` different ones out of its
 * depth's bosses, drawn from the run's seed. The same seed always draws the
 * same bosses, so the whole party and every read of the run agree.
 */
export function catacombsBossesForFloor(seed: string, floor: number, depth: number, count = CATACOMBS_BOSSES_PER_FLOOR): CatacombsBoss[] {
    const pool = CATACOMBS_BOSSES.filter((boss) => boss.tier === catacombsBossTier(floor, depth));
    // FNV-1a over the seed and the floor, then a small generator for the shuffle.
    let state = 2166136261;
    for (const char of `${seed}:boss:${floor}`) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
    const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x100000000; };
    for (let index = pool.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(next() * (index + 1));
        [pool[index], pool[swap]] = [pool[swap]!, pool[index]!];
    }
    return pool.slice(0, Math.max(1, count));
}

export function catacombsBossById(id: string): CatacombsBoss | undefined {
    return CATACOMBS_BOSSES.find((boss) => boss.id === id);
}

/** The boss's health for this floor, this many fighters and their level bracket. */
export function catacombsBossHp(floor: number, fighters: CatacombsFighters, bracket: number = CATACOMBS_BOSS_BASE_BRACKET): number {
    const depthShare = 1 + CATACOMBS_BOSS_HP_PER_FLOOR * (Math.max(1, floor) - 1);
    return Math.max(1, Math.round(CATACOMBS_BOSS_BASE_HP * depthShare * CATACOMBS_BOSS_SCALING[fighters].hp * catacombsBracketScaling(bracket).hp));
}

/**
 * Owner ruling 2026-12-04: "the guard size random rolls from 0 guards to 3
 * guards 25% chance of each". The roll is drawn from the run and the boss, so
 * a boss keeps the same guard for the whole run: a party that loses and comes
 * back, alone or together, meets the same fight.
 *
 * A boss that takes half damage while a guard stands (the Ossuary Warden and
 * the Hollow Choir) is built around its guard, so the owner ruled "At least 1
 * for them": those roll one to three, a third each.
 */
export function catacombsBossGuards(catacombsRunId: string, bossId: string): number {
    let state = 2166136261;
    for (const char of `${catacombsRunId}:guards:${bossId}`) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
    // Mix the high bits down before taking two of them.
    state = Math.imul(state ^ (state >>> 15), 2246822507) >>> 0;
    const roll = state >>> 13;
    return catacombsBossById(bossId)?.mechanics.mechanic === 'bulwark' ? 1 + (roll % 3) : roll & 3;
}

export function catacombsBossFloor(boss: CatacombsBoss, floor: number, guards: number): TowerFloor {
    const source = CLAN_BOSS_FLOORS[0];
    if (!source) throw new Error('Catacombs boss base floor is missing.');
    return {
        ...structuredClone(source),
        id: CATACOMBS_BOSS_FLOOR_BASE + CATACOMBS_BOSSES.indexOf(boss),
        name: boss.name,
        biome: boss.biome,
        objective: 'defeat-boss',
        roundBudget: CATACOMBS_BOSS_ROUND_CAP,
        enemies: guards > 0 ? [{ aiId: boss.guard.aiId, count: guards }] : [],
        boss: { aiId: boss.template, ...structuredClone(boss.mechanics) },
        features: [],
        // The lowest baseline the engine has, so it applies no scaling of its own
        // for one, two or three fighters. The table above is the only scaling.
        balanceFor: 2,
        firstClearReward: {},
        chapterTitle: 'The Catacombs',
        chapterSubtitle: `Floor ${floor}`,
        chapterSummary: boss.situation,
        briefing: {
            situation: boss.situation,
            tactics: ['Health you lose here stays lost for the rest of the run.', 'A fighter who falls is knocked out of the run for a minute.'],
            warnings: [boss.signatureWarning, `Bloodline, ${boss.bloodline.name}: ${boss.bloodline.about} Its techniques strike an area, so do not stand together.`, boss.warning],
        },
    };
}

/**
 * Build the sealed fight. Fighters are seated at the health they carry in the
 * run (`entryHp`, by slug; a fighter with none recorded is at full health).
 * The caller starts the first round and writes the session.
 */
export function buildCatacombsBossEncounter(input: {
    boss: CatacombsBoss;
    floor: number;
    catacombsRunId: string;
    squad: SquadMemberInput[];
    entryHp: Readonly<Record<string, number | undefined>>;
    runId: string;
    seed: number;
    now: number;
    gapClosingJutsu?: readonly AiOpponentJutsu[];
}): TowerSession {
    if (input.squad.length < 1 || input.squad.length > 3) throw new Error('A Catacombs boss fight seats one to three fighters.');
    const fighters = catacombsFighters(input.squad.length);
    const floor = catacombsBossFloor(input.boss, input.floor, catacombsBossGuards(input.catacombsRunId, input.boss.id));
    // Stats come from the template; the painting is the boss's own (`/underground/catacombs-<id>-idle.webp`).
    const bossTemplate: EnemyTemplate = { ...structuredClone(requireEnemyTemplate(input.boss.template)), name: input.boss.name, visual: `catacombs-${input.boss.id}`,
        jutsu: input.boss.bloodline.jutsu.map((jutsu) => ({ ...jutsu, bloodlineRank: 'S Rank' })) };
    const session = buildTowerEncounter({
        floor, squad: input.squad, runId: input.runId, seed: input.seed, partySize: input.squad.length,
        bossTemplate, embedFloor: true, towerId: CATACOMBS_TOWER_ID, now: input.now,
    });
    const boss = session.actors.find((actor) => actor.id === session.phaseState.bossId);
    if (!boss) throw new Error('The Catacombs encounter did not create its boss.');
    // This entry point bypasses Tower start's seals, as the world boss raid does.
    initializeTowerTactics(session);
    delete session.towerTactics!.signature;
    const scaling = CATACOMBS_BOSS_SCALING[fighters];
    const bracket = catacombsBossBracket(input.squad.map((member) => Number(member.character.level)));
    const tier = catacombsBracketScaling(bracket);
    for (const [index, actor] of session.actors.filter((candidate) => candidate.side === 'enemy').entries()) {
        const isBoss = actor.id === boss.id;
        // Whether it gets the trained boss kit is decided at the level it was written at, so a
        // boss is the same fighter in every bracket (the kit refuses anyone below 61 by default,
        // which left the 41-50 and 51-60 bosses with a sparse stat sheet and no rotation).
        const kitFloor = (Number(actor.character.level) || 1) >= 61 ? 1 : 61;
        // The bracket first, so mastery and the difficulty guard below read the bracket's level.
        actor.character.level = Math.max(1, Math.round((Number(actor.character.level) || 1) * bracket / CATACOMBS_BOSS_BASE_BRACKET));
        if (actor.character.stats) actor.character.stats = scaleStatsForPveDifficulty(actor.character.stats as Record<string, number>, tier.stats);
        actor.maxHp = Math.max(1, Math.round(actor.maxHp * tier.hp));
        actor.hp = actor.maxHp;
        applyAiMasteryToActor(actor);
        sealTeamBossChallengeKit(actor, isBoss, index, true, kitFloor);
        teachPveGapClosingJutsu(actor.character, input.gapClosingJutsu ?? []);
        actor.itemCharges = pveAiItemCharges(actor.character);
        actor.character.towerDmgScale = scaling.damage * catacombsBracketDamage(bracket);
    }
    sealPveDifficultyBand(session, { mode: 'TOWER', scaleHp: false, scaleStats: false });
    boss.maxHp = catacombsBossHp(input.floor, fighters, bracket);
    boss.hp = boss.maxHp;
    boss.character.name = input.boss.name;
    boss.character.bloodlineName = input.boss.bloodline.name;
    boss.character.bloodlineMult = CATACOMBS_BOSS_BLOODLINE_MULT;
    for (const actor of session.actors) {
        if (actor.side !== 'squad' || actor.ai || !actor.ownerSlug) continue;
        const carried = input.entryHp[actor.ownerSlug];
        if (carried !== undefined && Number.isFinite(carried)) actor.hp = Math.max(1, Math.min(actor.maxHp, Math.floor(carried)));
    }
    session.catacombs = { runId: input.catacombsRunId, floor: input.floor, bossId: input.boss.id, bracket, signature: { ...input.boss.signature } };
    return session;
}
