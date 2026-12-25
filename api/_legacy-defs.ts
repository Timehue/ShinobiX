/*
 * Legacy definitions — the canonical roster of 100 earned identity paths.
 *
 * Legacies are COMPLETELY SEPARATE from bloodlines: nothing in this module may
 * read or reference bloodline data, and eligibility is computed purely from the
 * server-owned activity counters in `legacy:stats:<player>` (api/_legacy-track.ts).
 *
 * Rarity distribution (design spec): 10 mythic, 25 legendary, 50 rare, 15 basic.
 * A definitions-lint test (api/_legacy-defs.test.ts) enforces the counts, unique
 * ids, and the multi-proof rule (mythic requirements span >= 4 stat categories,
 * legendary >= 2) so a mis-authored entry fails `npm test` instead of shipping.
 *
 * Requirements have sustainable earning routes below level 100. Finite and
 * scheduled proofs retain credit and offer repeatable alternatives. Basic paths
 * are one approachable proof, rare paths pair two,
 * legendary paths require 3-5 proofs, and mythics require 6-8 proofs spanning
 * at least four categories. Mythic is intentionally brutal but every floor is
 * below its real earning cap. All thresholds are tunable at runtime through the
 * `shared:legacy-defs` admin overlay (see _legacy-score.ts) without a deploy.
 *
 * Specialty Jutsu: every Legacy grants one signature jutsu, authored in
 * shinobij.client/src/data/legacy-jutsu.ts and generated into the server
 * catalog api/pvp/_legacy-jutsu-catalog.ts — `specialtyJutsuId` is derived from
 * that catalog at construction (see LEGACY_DEFS below).
 */

import { LEGACY_JUTSU_ID_BY_LEGACY } from './pvp/_legacy-jutsu-catalog.js';

export type LegacyRarity = 'basic' | 'rare' | 'legendary' | 'mythic';

// NB: 'mythic' is an INTERNAL bucket only — `firstClears`/`eventCompletions`
// map to it for the multi-proof lint (STAT_CATEGORY below), and it labels a
// (now unused) trial template. NO legacy may carry `category: 'mythic'`:
// `category` is a player-facing identity facet (the codex tabs, the "your X
// path is…" whispers), and a "Mythic" facet would leak the owner-only rarity
// the whole system hides — swaying the choice by its tier (the mystery rule).
// A mythic-RARITY legacy lives in a real identity category (see first-flame →
// explorer, world-awakener → pve). A lint in _legacy-defs.test.ts enforces this.
export type LegacyCategory =
    | 'ninjutsu' | 'genjutsu' | 'taijutsu' | 'bukijutsu'
    | 'pvp' | 'pve' | 'village' | 'support' | 'explorer'
    | 'pets' | 'cards' | 'war' | 'mythic';

/** Flat server-owned counters tracked per player (see api/_legacy-track.ts). */
export type LegacyStatKey =
    // combat style
    | 'ninjutsuKills' | 'ninjutsuDamage'
    | 'genjutsuKills' | 'genjutsuDamage' | 'genjutsuControlUses'
    | 'taijutsuKills' | 'taijutsuDamage'
    | 'bukijutsuKills' | 'bukijutsuDamage'
    // pvp
    | 'pvpWins' | 'pvpLosses' | 'pvpKills' | 'rankedWins' | 'sameRankWins'
    | 'higherLevelWins' | 'defensiveWins' | 'comebackWins' | 'bestKillStreak'
    | 'warPvpKills' | 'arenaTournaments'
    // pve
    | 'pveKills' | 'eliteKills' | 'missionCompletions' | 'huntCompletions'
    | 'raidsCompleted' | 'bossContribution' | 'dungeonClears'
    | 'hollowGateClears' | 'endlessTowerBest' | 'weeklyBossTop10'
    | 'towerClears' | 'towerCleanClears' | 'towerParClears' | 'towerMechanicClears'
    | 'spireClears' | 'clanBossOperations' | 'worldBossOperations'
    // exploration
    | 'tilesExplored' | 'sectorDiscoveries' | 'hiddenFinds' | 'biomesVisited'
    | 'wandererQuests' | 'riftQuests' | 'gatheringClaims'
    // village & war
    | 'villageDonations' | 'warContribution' | 'sectorCaptures'
    | 'sectorDefenses' | 'warMissions' | 'warsWon' | 'warMvps'
    | 'villageTenureDays' | 'craftsCompleted' | 'professionActions'
    // support
    | 'healingDone' | 'shieldsApplied' | 'cleansesUsed' | 'damageBlocked'
    // companions & pastimes
    | 'petDuelWins' | 'petExpeditions' | 'cardClashWins'
    // meta
    | 'firstClears' | 'eventCompletions';

/** Which category a stat counts toward for the multi-proof rarity rule. */
export const STAT_CATEGORY: Record<LegacyStatKey, LegacyCategory> = {
    ninjutsuKills: 'ninjutsu', ninjutsuDamage: 'ninjutsu',
    genjutsuKills: 'genjutsu', genjutsuDamage: 'genjutsu', genjutsuControlUses: 'genjutsu',
    taijutsuKills: 'taijutsu', taijutsuDamage: 'taijutsu',
    bukijutsuKills: 'bukijutsu', bukijutsuDamage: 'bukijutsu',
    pvpWins: 'pvp', pvpLosses: 'pvp', pvpKills: 'pvp', rankedWins: 'pvp',
    sameRankWins: 'pvp', higherLevelWins: 'pvp', defensiveWins: 'pvp',
    comebackWins: 'pvp', bestKillStreak: 'pvp', warPvpKills: 'war',
    arenaTournaments: 'pvp',
    pveKills: 'pve', eliteKills: 'pve', missionCompletions: 'pve',
    huntCompletions: 'pve', raidsCompleted: 'war', bossContribution: 'pve',
    dungeonClears: 'pve', hollowGateClears: 'pve', endlessTowerBest: 'pve',
    weeklyBossTop10: 'pve',
    towerClears: 'pve', towerCleanClears: 'pve', towerParClears: 'pve', towerMechanicClears: 'pve',
    spireClears: 'pve', clanBossOperations: 'war', worldBossOperations: 'pve',
    tilesExplored: 'explorer', sectorDiscoveries: 'explorer',
    hiddenFinds: 'explorer', biomesVisited: 'explorer', wandererQuests: 'explorer',
    riftQuests: 'explorer', gatheringClaims: 'explorer',
    villageDonations: 'village', warContribution: 'war', sectorCaptures: 'war',
    sectorDefenses: 'war', warMissions: 'village', warsWon: 'war',
    warMvps: 'war', villageTenureDays: 'village',
    craftsCompleted: 'village', professionActions: 'support',
    healingDone: 'support', shieldsApplied: 'support', cleansesUsed: 'support',
    damageBlocked: 'support',
    petDuelWins: 'pets', petExpeditions: 'pets', cardClashWins: 'cards',
    firstClears: 'mythic', eventCompletions: 'mythic',
};

/** One eligibility requirement: a stat floor, or any-one-of several floors. */
export type LegacyReq =
    | { stat: LegacyStatKey; atLeast: number; weight?: number }
    | { anyOf: ReadonlyArray<{ stat: LegacyStatKey; atLeast: number }>; weight?: number };

export type LegacyDef = {
    id: string;                 // kebab slug, unique
    name: string;               // "Legacy of the ..."
    rarity: LegacyRarity;
    category: LegacyCategory;
    /** Village whose members get a 1.15x eligibility-score bonus. Never a lock. */
    villageAffinity?: string;
    /** Wearable title granted at Stage 2 (Awakened). */
    title: string;
    /** 1-2 sentence lore shown by the Wandering Sage and in the codex. */
    flavor: string;
    /** ALL requirements must pass for eligibility. */
    reqs: ReadonlyArray<LegacyReq>;
    /** Badge art at /badges/legacy-<badge>.webp (all 100 generated). */
    badge?: string;
    /**
     * The Legacy's signature jutsu id — derived at construction from the
     * generated server catalog (api/pvp/_legacy-jutsu-catalog.ts), so the
     * link can never drift from the authored data. Every launch Legacy has one.
     */
    specialtyJutsuId?: string;
};

const r = (stat: LegacyStatKey, atLeast: number, weight?: number): LegacyReq =>
    weight === undefined ? { stat, atLeast } : { stat, atLeast, weight };

// ————————————————————————————————————————————————————————————————————————
// MYTHIC (10) — multi-category mountains. A level-50 mythic candidate has
// dominated several arenas of play at once; most players will never hold one.
// ————————————————————————————————————————————————————————————————————————
const MYTHIC: LegacyDef[] = [
    {
        // Identity category is 'explorer' (the pioneer who "lit the way first"),
        // never 'mythic' — that would surface the owner-only rarity as a codex
        // tab. Still a mythic-RARITY path; its reqs/trials are unchanged in bite.
        id: 'first-flame', name: 'Legacy of the First Flame', rarity: 'mythic', category: 'explorer',
        title: 'First Flame Bearer',
        flavor: 'This shinobi carried the first torch into lands the patrols had abandoned, and five countries now travel by the trail.',
        reqs: [{"anyOf":[{"stat":"firstClears","atLeast":1},{"stat":"riftQuests","atLeast":30}],"weight":3},{"stat":"missionCompletions","atLeast":600},{"stat":"pveKills","atLeast":3000},{"stat":"warContribution","atLeast":200000},{"anyOf":[{"stat":"eventCompletions","atLeast":10},{"stat":"professionActions","atLeast":80}]},{"anyOf":[{"stat":"tilesExplored","atLeast":2000},{"stat":"gatheringClaims","atLeast":250}]}],
    },
    {
        // Renamed from "Gate Opener" — it collided with the legendary
        // Gatebreaker in both name and (formerly) badge art (depth audit).
        id: 'gate-opener', name: 'Legacy of the Sundered Seal', rarity: 'mythic', category: 'pve',
        title: 'Sundered Seal',
        flavor: 'Seventy-five times this shinobi has gone down into the Hollow Gate, where one bad extraction turns most away for good.',
        reqs: [{"stat":"hollowGateClears","atLeast":75,"weight":3},{"stat":"eliteKills","atLeast":500},{"stat":"bossContribution","atLeast":1000000},{"anyOf":[{"stat":"firstClears","atLeast":1},{"stat":"raidsCompleted","atLeast":40}]},{"stat":"hiddenFinds","atLeast":30},{"stat":"damageBlocked","atLeast":500000}],
    },
    {
        id: 'hundred-storms', name: 'Legacy of the Hundred Storms', rarity: 'mythic', category: 'ninjutsu',
        title: 'Hundred Storms',
        flavor: 'Thousands have fallen to this shinobi’s ninjutsu, great beasts among them, and its storms have reshaped the ground of border wars.',
        reqs: [{"stat":"ninjutsuKills","atLeast":800,"weight":3},{"stat":"ninjutsuDamage","atLeast":600000},{"stat":"pveKills","atLeast":3000},{"stat":"eliteKills","atLeast":400},{"stat":"pvpWins","atLeast":150},{"anyOf":[{"stat":"eventCompletions","atLeast":8},{"stat":"professionActions","atLeast":64}]},{"stat":"warContribution","atLeast":100000}],
    },
    {
        id: 'duel-sovereign', name: 'Legacy of the Duel Sovereign', rarity: 'mythic', category: 'pvp',
        title: 'Duel Sovereign',
        flavor: 'Four hundred victories stand behind this crown, won from ranked rivals and from shinobi who held every advantage at the bell.',
        reqs: [{"stat":"pvpWins","atLeast":400,"weight":3},{"stat":"sameRankWins","atLeast":150},{"stat":"bestKillStreak","atLeast":15},{"stat":"rankedWins","atLeast":120},{"stat":"higherLevelWins","atLeast":60},{"stat":"warPvpKills","atLeast":50},{"stat":"eliteKills","atLeast":200},{"anyOf":[{"stat":"eventCompletions","atLeast":8},{"stat":"professionActions","atLeast":64}]}],
    },
    {
        id: 'silent-empire', name: 'Legacy of the Silent Empire', rarity: 'mythic', category: 'genjutsu',
        title: 'Silent Emperor',
        flavor: 'This empire of genjutsu crosses every border, and inside it soldiers obey orders nobody gave and wake to find the battle lost.',
        reqs: [{"stat":"genjutsuKills","atLeast":800,"weight":3},{"stat":"genjutsuDamage","atLeast":600000},{"stat":"pvpWins","atLeast":200},{"stat":"defensiveWins","atLeast":75},{"stat":"missionCompletions","atLeast":400},{"stat":"sectorDiscoveries","atLeast":100}],
    },
    {
        id: 'last-bastion', name: 'Legacy of the Last Bastion', rarity: 'mythic', category: 'support',
        title: 'The Last Bastion',
        flavor: 'When every other position broke, this one held, and hundreds of people reached shelter behind it.',
        reqs: [{"stat":"healingDone","atLeast":500000,"weight":3},{"stat":"damageBlocked","atLeast":1000000},{"stat":"shieldsApplied","atLeast":800},{"stat":"sectorDefenses","atLeast":25},{"stat":"defensiveWins","atLeast":100},{"stat":"villageTenureDays","atLeast":45}],
    },
    {
        id: 'founders-shadow', name: "Legacy of the Founder's Shadow", rarity: 'mythic', category: 'village',
        title: "Founder's Shadow",
        flavor: 'For years the village has rested its whole weight on one pair of shoulders, and they have never given way.',
        reqs: [{"stat":"villageTenureDays","atLeast":75,"weight":3},{"stat":"villageDonations","atLeast":1000000},{"anyOf":[{"stat":"warsWon","atLeast":12},{"stat":"raidsCompleted","atLeast":96},{"stat":"clanBossOperations","atLeast":48}]},{"stat":"warPvpKills","atLeast":150},{"anyOf":[{"stat":"sectorCaptures","atLeast":25},{"stat":"raidsCompleted","atLeast":150}]},{"stat":"missionCompletions","atLeast":500},{"stat":"defensiveWins","atLeast":50}],
    },
    {
        // Identity category is 'pve' (the world-boss/great-beast slayer), never
        // 'mythic' — the rarity stays hidden. Still a mythic-RARITY path.
        id: 'world-awakener', name: 'Legacy of the World Awakener', rarity: 'mythic', category: 'pve',
        title: 'World Awakener',
        flavor: 'Through eight seasons of great beasts, this shinobi has been there at the strike that brought them down.',
        reqs: [{"anyOf":[{"stat":"weeklyBossTop10","atLeast":8},{"stat":"clanBossOperations","atLeast":48},{"stat":"worldBossOperations","atLeast":48}],"weight":3},{"stat":"bossContribution","atLeast":1200000},{"anyOf":[{"stat":"eventCompletions","atLeast":15},{"stat":"professionActions","atLeast":120}]},{"stat":"pvpWins","atLeast":150},{"anyOf":[{"stat":"firstClears","atLeast":1},{"stat":"riftQuests","atLeast":30}]},{"stat":"warContribution","atLeast":100000}],
    },
    {
        id: 'horizons-end', name: "Legacy of the Horizon's End", rarity: 'mythic', category: 'explorer',
        title: "Horizon's End",
        flavor: 'The maps run out, and these boots have walked for years in the white space beyond them.',
        // 2,500 is the trusted Legacy mirror ceiling. Unlike Mapless One's
        // 2,400-tile legendary proof, this mythic reaches the full safe cap.
        reqs: [{"anyOf":[{"stat":"tilesExplored","atLeast":2500},{"stat":"gatheringClaims","atLeast":313}],"weight":3},{"stat":"sectorDiscoveries","atLeast":250},{"stat":"hiddenFinds","atLeast":60},{"stat":"wandererQuests","atLeast":75},{"stat":"huntCompletions","atLeast":150},{"stat":"petExpeditions","atLeast":50},{"anyOf":[{"stat":"eventCompletions","atLeast":8},{"stat":"professionActions","atLeast":64}]}],
    },
    {
        id: 'deathless-ember', name: 'Legacy of the Deathless Ember', rarity: 'mythic', category: 'taijutsu',
        title: 'Deathless Ember',
        flavor: 'This shinobi has taken wounds that should have ended the fight, and has stood up every time to finish it.',
        reqs: [{"stat":"comebackWins","atLeast":40,"weight":3},{"stat":"defensiveWins","atLeast":100},{"stat":"pvpWins","atLeast":250},{"stat":"hollowGateClears","atLeast":40},{"stat":"eliteKills","atLeast":400},{"stat":"taijutsuDamage","atLeast":400000},{"stat":"damageBlocked","atLeast":800000}],
    },
];

// ————————————————————————————————————————————————————————————————————————
// LEGENDARY (25) — a major milestone identity: one dominant path proven with
// at least two supporting arenas. Roughly the top few percent of level-50s.
// ————————————————————————————————————————————————————————————————————————
const LEGENDARY: LegacyDef[] = [
    // — combat styles (2 per style) —
    {
        id: 'elemental-cataclysm', name: 'Legacy of the Elemental Cataclysm', rarity: 'legendary', category: 'ninjutsu',
        title: 'Cataclysm', flavor: 'Rivers burn in this shinobi\'s wake, and lightning climbs out of the broken ground to meet the sky.',
        reqs: [{"stat":"ninjutsuDamage","atLeast":600000,"weight":2},{"stat":"ninjutsuKills","atLeast":600},{"anyOf":[{"stat":"pveKills","atLeast":1500},{"stat":"towerMechanicClears","atLeast":20}]}],
    },
    {
        id: 'thousand-seals', name: 'Legacy of the Thousand Seals', rarity: 'legendary', category: 'ninjutsu',
        title: 'Thousand Seals', flavor: 'Ten fingers blur like dragonfly wings, and the horizon catches fire before the last sign closes.',
        reqs: [{"stat":"ninjutsuKills","atLeast":500,"weight":2},{"stat":"missionCompletions","atLeast":400},{"anyOf":[{"stat":"eliteKills","atLeast":200},{"stat":"riftQuests","atLeast":20}]}],
    },
    {
        id: 'moonlit-ghost', name: 'Legacy of the Moonlit Ghost', rarity: 'legendary', category: 'genjutsu',
        villageAffinity: 'Moonshadow', title: 'Moonlit Ghost',
        flavor: 'Pale trickster of the Moonshadow canals. War bands have slashed at the reflection while the mask smiled from the bridge.',
        reqs: [{"stat":"genjutsuKills","atLeast":600,"weight":2},{"stat":"pvpWins","atLeast":150},{"anyOf":[{"stat":"sectorDiscoveries","atLeast":80},{"stat":"riftQuests","atLeast":25}]}],
    },
    {
        id: 'void-whisper', name: 'Legacy of the Void Whisper', rarity: 'legendary', category: 'genjutsu',
        title: 'Void Whisper', flavor: 'Soft voice of the starless dark. At one whispered word, a charging army loses the ground beneath its feet.',
        reqs: [{"stat":"genjutsuKills","atLeast":400,"weight":2},{"stat":"genjutsuDamage","atLeast":350000},{"anyOf":[{"stat":"defensiveWins","atLeast":40},{"stat":"towerCleanClears","atLeast":20}]}],
    },
    {
        id: 'arena-demon', name: 'Legacy of the Arena Demon', rarity: 'legendary', category: 'taijutsu',
        title: 'Arena Demon', flavor: 'Bare-handed terror of the fighting sands, grinning through the dust as the arena wall gives way behind another champion.',
        reqs: [{"stat":"taijutsuKills","atLeast":600,"weight":2},{"stat":"pvpWins","atLeast":150},{"stat":"sameRankWins","atLeast":40}],
    },
    {
        id: 'unbroken-body', name: 'Legacy of the Unbroken Body', rarity: 'legendary', category: 'taijutsu',
        title: 'Unbroken',
        flavor: 'War hammers snap across this bare back, and the answering fist flattens a gatehouse.',
        reqs: [{"stat":"taijutsuDamage","atLeast":500000,"weight":2},{"stat":"damageBlocked","atLeast":700000},{"anyOf":[{"stat":"comebackWins","atLeast":15},{"stat":"clanBossOperations","atLeast":15}]}],
    },
    {
        id: 'blade-saint', name: 'Legacy of the Blade Saint', rarity: 'legendary', category: 'bukijutsu',
        title: 'Blade Saint', flavor: 'Serene master of the long blade, whose single stroke parts the rain and leaves a dry road through the storm.',
        reqs: [{"stat":"bukijutsuKills","atLeast":700,"weight":2},{"stat":"bukijutsuDamage","atLeast":500000},{"anyOf":[{"stat":"sameRankWins","atLeast":50},{"stat":"craftsCompleted","atLeast":40}]}],
    },
    {
        id: 'thousand-cuts', name: 'Legacy of the Thousand Cuts', rarity: 'legendary', category: 'bukijutsu',
        title: 'Thousand Cuts', flavor: 'The first cut from this blade barely stings, and the thousandth brings down beasts as tall as temples.',
        reqs: [{"stat":"bukijutsuKills","atLeast":500,"weight":2},{"stat":"pveKills","atLeast":1500},{"stat":"huntCompletions","atLeast":150}],
    },
    // — pvp (3) —
    {
        id: 'duel-king', name: 'Legacy of the Duel King', rarity: 'legendary', category: 'pvp',
        title: 'Duel King',
        flavor: 'Undisputed ruler of the chalk ring. Two hundred challengers have stepped in with brave words and crept out without them.',
        reqs: [{"stat":"pvpWins","atLeast":200,"weight":2},{"stat":"rankedWins","atLeast":60},{"stat":"bestKillStreak","atLeast":10},{"anyOf":[{"stat":"eliteKills","atLeast":150},{"stat":"towerParClears","atLeast":20}]}],
    },
    {
        id: 'village-reaper', name: 'Legacy of the Village Reaper', rarity: 'legendary', category: 'war',
        title: 'Village Reaper', flavor: 'Dread harvester of the front lines. A hundred enemy warriors have fallen like barley, and the harvest goes on.',
        reqs: [{"stat":"warPvpKills","atLeast":100,"weight":2},{"anyOf":[{"stat":"warsWon","atLeast":8},{"stat":"raidsCompleted","atLeast":64},{"stat":"clanBossOperations","atLeast":32}]},{"stat":"pvpWins","atLeast":150}],
    },
    {
        id: 'bloodstained-path', name: 'Legacy of the Bloodstained Path', rarity: 'legendary', category: 'pvp',
        title: 'Bloodstained', flavor: 'Red footprints run from one fallen champion to the next, and the wounded feet that left them are still walking.',
        reqs: [{"stat":"pvpKills","atLeast":250,"weight":2},{"stat":"higherLevelWins","atLeast":30},{"stat":"comebackWins","atLeast":15},{"stat":"huntCompletions","atLeast":80}],
    },
    // — pve (3) —
    {
        id: 'gatebreaker', name: 'Legacy of the Gatebreaker', rarity: 'legendary', category: 'pve',
        title: 'Gatebreaker',
        flavor: 'Hammer of the Hollow Gate. Thirty descents have taught the monsters below to bar their own doors from the inside.',
        reqs: [{"stat":"hollowGateClears","atLeast":30,"weight":2},{"stat":"eliteKills","atLeast":200},{"stat":"bossContribution","atLeast":400000},{"anyOf":[{"stat":"hiddenFinds","atLeast":15},{"stat":"riftQuests","atLeast":20}]}],
    },
    {
        id: 'trial-conqueror', name: 'Legacy of the Trial Conqueror', rarity: 'legendary', category: 'pve',
        title: 'Trial Conqueror', flavor: 'Forty dungeons lie open to the daylight, their guardians in pieces and the victor whistling on the last stair.',
        reqs: [{"stat":"dungeonClears","atLeast":40,"weight":2},{"anyOf":[{"stat":"endlessTowerBest","atLeast":40},{"stat":"towerCleanClears","atLeast":25},{"stat":"spireClears","atLeast":15}]},{"stat":"missionCompletions","atLeast":400},{"anyOf":[{"stat":"tilesExplored","atLeast":1500},{"stat":"gatheringClaims","atLeast":188}]}],
    },
    {
        id: 'ancient-hunter', name: 'Legacy of the Ancient Hunter', rarity: 'legendary', category: 'pve',
        title: 'Ancient Hunter', flavor: 'Stalker of horned giants older than the forest, already in midair when they lift their heads.',
        reqs: [{"stat":"huntCompletions","atLeast":150,"weight":2},{"stat":"eliteKills","atLeast":250},{"anyOf":[{"stat":"hiddenFinds","atLeast":25},{"stat":"gatheringClaims","atLeast":120}]}],
    },
    // — village champions (4) —
    {
        id: 'ashen-will', name: 'Legacy of the Ashen Will', rarity: 'legendary', category: 'village',
        villageAffinity: 'Ashen Leaf', title: 'Ashen Will',
        flavor: 'Unbending heart of Ashen Leaf. War after war has marched in roaring and gone home as cold ash.',
        reqs: [{"stat":"villageTenureDays","atLeast":45,"weight":2},{"anyOf":[{"stat":"villageDonations","atLeast":250000},{"stat":"craftsCompleted","atLeast":35}]},{"stat":"warContribution","atLeast":30000},{"stat":"sectorDefenses","atLeast":12}],
    },
    {
        id: 'storm-fang', name: 'Legacy of the Storm Fang', rarity: 'legendary', category: 'village',
        villageAffinity: 'Stormveil', title: 'Storm Fang',
        flavor: 'Stormveil\'s fiercest answer. Challenges go up on the board at dusk, and by dawn an enemy gate lies in the surf.',
        reqs: [{"stat":"villageTenureDays","atLeast":45,"weight":2},{"stat":"warPvpKills","atLeast":60},{"stat":"raidsCompleted","atLeast":40},{"anyOf":[{"stat":"warsWon","atLeast":6},{"stat":"raidsCompleted","atLeast":48},{"stat":"clanBossOperations","atLeast":24}]}],
    },
    {
        id: 'frostbound-shield', name: 'Legacy of the Frostbound Shield', rarity: 'legendary', category: 'village',
        villageAffinity: 'Frostfang', title: 'Frostbound Shield',
        flavor: 'Living wall of Frostfang. Armies have beaten themselves blue against it and never set a print in the snow behind.',
        reqs: [{"stat":"villageTenureDays","atLeast":45,"weight":2},{"stat":"sectorDefenses","atLeast":18},{"stat":"damageBlocked","atLeast":500000},{"stat":"defensiveWins","atLeast":40}],
    },
    {
        id: 'moonlit-oath', name: 'Legacy of the Moonlit Oath', rarity: 'legendary', category: 'village',
        villageAffinity: 'Moonshadow', title: 'Oath of the Moon',
        flavor: 'Keeper of Moonshadow\'s deadliest secrets. Thieves who come for them drown in moonlight on a dry stone floor.',
        reqs: [{"stat":"villageTenureDays","atLeast":45,"weight":2},{"stat":"genjutsuKills","atLeast":300},{"anyOf":[{"stat":"sectorDiscoveries","atLeast":80},{"stat":"riftQuests","atLeast":25}]},{"stat":"warContribution","atLeast":30000}],
    },
    // — support (2) —
    {
        id: 'village-guardian', name: 'Legacy of the Village Guardian', rarity: 'legendary', category: 'support',
        title: 'Village Guardian',
        flavor: 'Healer and rampart in one. The wounded rise at this touch, and burning arrows gutter out above the sleeping rooftops.',
        reqs: [{"anyOf":[{"stat":"healingDone","atLeast":400000},{"stat":"professionActions","atLeast":80}],"weight":2},{"stat":"shieldsApplied","atLeast":600},{"stat":"sectorDefenses","atLeast":15}],
    },
    {
        id: 'oathkeeper', name: 'Legacy of the Oathkeeper', rarity: 'legendary', category: 'support',
        title: 'Oathkeeper', flavor: 'An oath with a heartbeat. Blows that could split a tower fall on this shield, and those behind it feel only wind.',
        reqs: [{"stat":"shieldsApplied","atLeast":400,"weight":2},{"stat":"healingDone","atLeast":250000},{"stat":"defensiveWins","atLeast":40},{"stat":"sectorDefenses","atLeast":8}],
    },
    // — explorer (2) —
    {
        id: 'mapless-one', name: 'Legacy of the Mapless One', rarity: 'legendary', category: 'explorer',
        title: 'The Mapless One', flavor: 'Bold strider of unwritten country, at home where the rivers have no names and the stars are strangers.',
        reqs: [{"anyOf":[{"stat":"tilesExplored","atLeast":2400},{"stat":"gatheringClaims","atLeast":300}],"weight":2},{"stat":"sectorDiscoveries","atLeast":60},{"stat":"hiddenFinds","atLeast":25},{"stat":"huntCompletions","atLeast":80}],
    },
    {
        id: 'shrine-seeker', name: 'Legacy of the Shrine Seeker', rarity: 'legendary', category: 'explorer',
        title: 'Shrine Seeker', flavor: 'At this pilgrim\'s step the vines fall back, and incense smolders again in shrines cold for a hundred years.',
        reqs: [{"stat":"sectorDiscoveries","atLeast":100,"weight":2},{"stat":"wandererQuests","atLeast":40},{"anyOf":[{"stat":"tilesExplored","atLeast":2000},{"stat":"gatheringClaims","atLeast":250}]},{"anyOf":[{"stat":"missionCompletions","atLeast":250},{"stat":"craftsCompleted","atLeast":30}]}],
    },
    // — pets / cards / war (3) —
    {
        id: 'beast-sovereign', name: 'Legacy of the Beast Sovereign', rarity: 'legendary', category: 'pets',
        title: 'Beast Sovereign', flavor: 'Old tigers walk at this tamer\'s heel like house cats, and one low whistle brings the whole forest running.',
        reqs: [{"stat":"petDuelWins","atLeast":100,"weight":2},{"stat":"petExpeditions","atLeast":80},{"anyOf":[{"stat":"eliteKills","atLeast":150},{"stat":"towerClears","atLeast":30}]}],
    },
    {
        id: 'silent-gambit', name: 'Legacy of the Silent Gambit', rarity: 'legendary', category: 'cards',
        title: 'The Silent Gambit', flavor: 'One card turns without a word, and the painted army across the table falls down to its last general.',
        reqs: [{"stat":"cardClashWins","atLeast":120,"weight":2},{"stat":"pvpWins","atLeast":40},{"anyOf":[{"stat":"missionCompletions","atLeast":300},{"stat":"craftsCompleted","atLeast":30}]}],
    },
    {
        // Title renamed from "Warborn" — it read as an accidental collision
        // with the rare Warborn Blade (depth audit).
        id: 'warborn-banner', name: 'Legacy of the Warborn Banner', rarity: 'legendary', category: 'war',
        title: 'Bannerlord',
        flavor: 'Torn by blades and black with smoke, the banner climbs the rampart in one fist, and an army roars behind it.',
        reqs: [{"anyOf":[{"stat":"warsWon","atLeast":8},{"stat":"raidsCompleted","atLeast":64},{"stat":"clanBossOperations","atLeast":32}],"weight":2},{"stat":"warPvpKills","atLeast":40},{"stat":"warContribution","atLeast":60000},{"stat":"raidsCompleted","atLeast":50},{"stat":"pvpWins","atLeast":100}],
    },
];

// ————————————————————————————————————————————————————————————————————————
// RARE (50) — a clear, earned identity in one path with light supporting
// proof. The workhorse tier: most dedicated level-50s qualify for a few.
// ————————————————————————————————————————————————————————————————————————
const RARE: LegacyDef[] = [
    // — ninjutsu (4) —
    { id: 'elemental-storm', name: 'Legacy of the Elemental Storm', rarity: 'rare', category: 'ninjutsu', title: 'Elemental Storm',
      flavor: 'Weather with a temper. Hail falls through flame around this shinobi, and every puddle boils.', reqs: [{"stat":"ninjutsuKills","atLeast":250,"weight":2},{"stat":"ninjutsuDamage","atLeast":150000}] },
    { id: 'burning-vanguard', name: 'Legacy of the Burning Vanguard', rarity: 'rare', category: 'ninjutsu', villageAffinity: 'Ashen Leaf', title: 'Burning Vanguard',
      flavor: 'Flame-cloaked spearhead of Ashen Leaf, first into the breach with a forest fire running close behind.', reqs: [{"stat":"ninjutsuKills","atLeast":200,"weight":2},{"stat":"warContribution","atLeast":15000}] },
    { id: 'chakra-tempest', name: 'Legacy of the Chakra Tempest', rarity: 'rare', category: 'ninjutsu', title: 'Chakra Tempest',
      flavor: 'Perfectly calm at the center of the gale, with boulders wheeling overhead like crows.', reqs: [{"stat":"ninjutsuDamage","atLeast":250000,"weight":2},{"anyOf":[{"stat":"pveKills","atLeast":600},{"stat":"towerClears","atLeast":12}]}] },
    { id: 'stormcallers-path', name: "Legacy of the Stormcaller's Path", rarity: 'rare', category: 'ninjutsu', villageAffinity: 'Stormveil', title: 'Stormcaller',
      flavor: 'Up on the Stormveil breakwater in driving rain, one pointing hand shows the lightning where to land.', reqs: [{"stat":"ninjutsuKills","atLeast":200,"weight":2},{"anyOf":[{"stat":"raidsCompleted","atLeast":20},{"stat":"riftQuests","atLeast":8}]}] },
    // — genjutsu (4) —
    { id: 'shadow-strategist', name: 'Legacy of the Shadow Strategist', rarity: 'rare', category: 'genjutsu', title: 'Shadow Strategist',
      flavor: 'Quiet schemer of lamplight and long shadows. The enemy picks every turning, and every turning leads to the same dead end.', reqs: [{"stat":"genjutsuKills","atLeast":200,"weight":2},{"anyOf":[{"stat":"genjutsuDamage","atLeast":120000},{"stat":"towerParClears","atLeast":6}]}] },
    { id: 'silent-fang', name: 'Legacy of the Silent Fang', rarity: 'rare', category: 'genjutsu', villageAffinity: 'Moonshadow', title: 'Silent Fang',
      flavor: 'One tilt of this Moonshadow mask puts five pursuers face down on the stones without a sound.', reqs: [{"stat":"genjutsuKills","atLeast":200,"weight":2},{"stat":"bestKillStreak","atLeast":5}] },
    { id: 'dream-weaver', name: 'Legacy of the Dream Weaver', rarity: 'rare', category: 'genjutsu', title: 'Dream Weaver',
      flavor: 'Assassins come to this door with drawn knives and lie down on the step, smiling, fast asleep.', reqs: [{"stat":"genjutsuKills","atLeast":150,"weight":2},{"anyOf":[{"stat":"healingDone","atLeast":30000},{"stat":"professionActions","atLeast":20}]}] },
    { id: 'mirage-dancer', name: 'Legacy of the Mirage Dancer', rarity: 'rare', category: 'genjutsu', title: 'Mirage Dancer',
      flavor: 'Seven dancers whirl through the heat haze, six of them laughing as the blade goes through.', reqs: [{"stat":"genjutsuDamage","atLeast":150000,"weight":2},{"anyOf":[{"stat":"defensiveWins","atLeast":15},{"stat":"towerMechanicClears","atLeast":6}]}] },
    // — taijutsu (4) —
    { id: 'iron-fist', name: 'Legacy of the Iron Fist', rarity: 'rare', category: 'taijutsu', title: 'Iron Fist',
      flavor: 'An iron-bound shield folds like wet paper around this shinobi\'s straight right hand.', reqs: [{"stat":"taijutsuKills","atLeast":250,"weight":2},{"stat":"taijutsuDamage","atLeast":150000}] },
    { id: 'bloodied-knuckle', name: 'Legacy of the Bloodied Knuckle', rarity: 'rare', category: 'taijutsu', title: 'Bloodied Knuckle',
      flavor: 'Red to the wrists and ready for more, the last one upright in a brawl full of dropped swords.', reqs: [{"stat":"taijutsuKills","atLeast":200,"weight":2},{"stat":"pvpWins","atLeast":40}] },
    { id: 'mountain-stance', name: 'Legacy of the Mountain Stance', rarity: 'rare', category: 'taijutsu', villageAffinity: 'Frostfang', title: 'Mountain Stance',
      flavor: 'The avalanche came down on Frostfang, reached these two planted feet and thought better of it.', reqs: [{"stat":"taijutsuDamage","atLeast":200000,"weight":2},{"stat":"damageBlocked","atLeast":150000}] },
    { id: 'crashing-wave', name: 'Legacy of the Crashing Wave', rarity: 'rare', category: 'taijutsu', villageAffinity: 'Stormveil', title: 'Crashing Wave',
      flavor: 'Driven back against the Stormveil sea wall, this fighter rolls forward again with the whole ocean in one shoulder.', reqs: [{"stat":"taijutsuKills","atLeast":200,"weight":2},{"stat":"comebackWins","atLeast":8}] },
    // — bukijutsu (4) —
    { id: 'warborn-blade', name: 'Legacy of the Warborn Blade', rarity: 'rare', category: 'bukijutsu', title: 'Warborn Blade',
      flavor: 'Notched steel in a steady grip, singing on long after the loudest battles have shouted themselves hoarse.', reqs: [{"stat":"bukijutsuKills","atLeast":250,"weight":2},{"stat":"bukijutsuDamage","atLeast":150000}] },
    { id: 'crimson-duelist', name: 'Legacy of the Crimson Duelist', rarity: 'rare', category: 'bukijutsu', title: 'Crimson Duelist',
      flavor: 'Scarlet-sleeved and soft-spoken, all courtesy at the bow and all wildfire at the first clash of steel.', reqs: [{"stat":"bukijutsuKills","atLeast":200,"weight":2},{"stat":"sameRankWins","atLeast":15}] },
    { id: 'quiet-scabbard', name: 'Legacy of the Quiet Scabbard', rarity: 'rare', category: 'bukijutsu', title: 'Quiet Scabbard',
      flavor: 'A single soft click of steel going home, and the bamboo behind the enemy begins to slide apart.', reqs: [{"stat":"bukijutsuDamage","atLeast":200000,"weight":2},{"anyOf":[{"stat":"sameRankWins","atLeast":15},{"stat":"craftsCompleted","atLeast":12}]}] },
    { id: 'hunters-edge', name: "Legacy of the Hunter's Edge", rarity: 'rare', category: 'bukijutsu', title: "Hunter's Edge",
      flavor: 'Low in the reeds with steel laid flat, this hunter lets the tusks come close enough to touch.', reqs: [{"stat":"bukijutsuKills","atLeast":200,"weight":2},{"anyOf":[{"stat":"huntCompletions","atLeast":50},{"stat":"gatheringClaims","atLeast":60}]}] },
    // — pvp (4) —
    { id: 'proving-grounds', name: 'Legacy of the Proving Grounds', rarity: 'rare', category: 'pvp', title: 'Proven',
      flavor: 'A rival limps off in search of a bandage, and this fighter is only now rolling up the other sleeve.', reqs: [{"stat":"pvpWins","atLeast":75,"weight":2},{"stat":"sameRankWins","atLeast":20}] },
    { id: 'ranked-ascendant', name: 'Legacy of the Ranked Ascendant', rarity: 'rare', category: 'pvp', title: 'Ascendant',
      flavor: 'This climber uses rivals for rungs and bows politely to each one on the way up.', reqs: [{"stat":"rankedWins","atLeast":25,"weight":2},{"stat":"pvpWins","atLeast":50}] },
    { id: 'giant-slayer', name: 'Legacy of the Giant Slayer', rarity: 'rare', category: 'pvp', title: 'Giant Slayer',
      flavor: 'Ten giants laughed at the size of this challenger. The ground shook ten times.', reqs: [{"stat":"higherLevelWins","atLeast":10,"weight":2},{"stat":"pvpWins","atLeast":40}] },
    { id: 'wall-of-defiance', name: 'Legacy of the Wall of Defiance', rarity: 'rare', category: 'pvp', title: 'The Wall',
      flavor: 'Exhausted rivals sit in a half circle around this guard, too tired to lift another fist at it.', reqs: [{"stat":"defensiveWins","atLeast":15,"weight":2},{"stat":"comebackWins","atLeast":5}] },
    // — pve (6) —
    { id: 'hollow-seeker', name: 'Legacy of the Hollow Seeker', rarity: 'rare', category: 'pve', title: 'Hollow Seeker',
      flavor: 'Down where the Hollow Gate swallows lamplight, this shinobi walks on with one hand along the breathing wall.', reqs: [{"stat":"hollowGateClears","atLeast":10,"weight":2},{"stat":"eliteKills","atLeast":60}] },
    { id: 'tower-climber', name: 'Legacy of the Endless Ascent', rarity: 'rare', category: 'pve', title: 'Endless Ascent',
      flavor: 'Stairs coil up into the clouds, and far above the last landing one climber is taking them two at a time.', reqs: [{"anyOf":[{"stat":"endlessTowerBest","atLeast":25},{"stat":"towerCleanClears","atLeast":8},{"stat":"spireClears","atLeast":5}],"weight":2},{"stat":"pveKills","atLeast":500}] },
    { id: 'mission-hound', name: 'Legacy of the Mission Hound', rarity: 'rare', category: 'pve', title: 'Mission Hound',
      flavor: 'Nose to the wind and off on the next hard errand before the mud of the last one has dried.', reqs: [{"stat":"missionCompletions","atLeast":250,"weight":2},{"stat":"huntCompletions","atLeast":40}] },
    { id: 'beast-tracker', name: 'Legacy of the Beast Tracker', rarity: 'rare', category: 'pve', title: 'Beast Tracker',
      flavor: 'Crouched over one bent fern, this tracker knows the beast\'s weight and which leg it favors.', reqs: [{"stat":"huntCompletions","atLeast":60,"weight":2},{"anyOf":[{"stat":"eliteKills","atLeast":60},{"stat":"gatheringClaims","atLeast":65}]}] },
    { id: 'boss-breaker', name: 'Legacy of the Boss Breaker', rarity: 'rare', category: 'pve', title: 'Boss Breaker',
      flavor: 'Straight up the great beast\'s arm at a dead run, heading for the crack in its armor.', reqs: [{"stat":"bossContribution","atLeast":100000,"weight":2},{"anyOf":[{"stat":"weeklyBossTop10","atLeast":1},{"stat":"clanBossOperations","atLeast":4},{"stat":"worldBossOperations","atLeast":4}]}] },
    { id: 'dungeon-delver', name: 'Legacy of the Dungeon Delver', rarity: 'rare', category: 'pve', title: 'Dungeon Delver',
      flavor: 'Cheerful plunderer of the buried dark, with cobwebs for a crown and fifteen old keys jingling on the belt.', reqs: [{"stat":"dungeonClears","atLeast":15,"weight":2},{"anyOf":[{"stat":"tilesExplored","atLeast":800},{"stat":"gatheringClaims","atLeast":100}]}] },
    // — village (8: 2 per village) —
    { id: 'ashen-hearth', name: 'Legacy of the Ashen Hearth', rarity: 'rare', category: 'village', villageAffinity: 'Ashen Leaf', title: 'Hearthkeeper',
      flavor: 'Keeper of Ashen Leaf\'s founding fire, with soot to the elbows and another log tucked under one arm.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"anyOf":[{"stat":"villageDonations","atLeast":50000},{"stat":"craftsCompleted","atLeast":15}]}] },
    { id: 'embers-discipline', name: "Legacy of the Ember's Discipline", rarity: 'rare', category: 'village', villageAffinity: 'Ashen Leaf', title: 'Ember Disciple',
      flavor: 'Sparks swirl through the forest of Ashen Leaf, and this disciple steps between them without one scorched thread.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"anyOf":[{"stat":"pveKills","atLeast":400},{"stat":"towerParClears","atLeast":8}]}] },
    { id: 'tidebreaker', name: 'Legacy of the Tidebreaker', rarity: 'rare', category: 'village', villageAffinity: 'Stormveil', title: 'Tidebreaker',
      flavor: 'Twenty-five enemy warriors rolled in like surf and broke on this black rock of the Stormveil coast.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"stat":"warPvpKills","atLeast":25}] },
    { id: 'thunder-raider', name: 'Legacy of the Thunder Raider', rarity: 'rare', category: 'village', villageAffinity: 'Stormveil', title: 'Thunder Raider',
      flavor: 'Stormveil\'s quickest pair of heels, over the enemy palisade with the lightning and halfway home before the thunder arrives.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"stat":"raidsCompleted","atLeast":25}] },
    { id: 'northern-fang', name: 'Legacy of the Northern Fang', rarity: 'rare', category: 'village', villageAffinity: 'Frostfang', title: 'Northern Fang',
      flavor: 'Lean wolf of the Frostfang passes, snarling in the gap until the last rescue row is safely home.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"stat":"sectorDefenses","atLeast":8}] },
    { id: 'winter-sentinel', name: 'Legacy of the Winter Sentinel', rarity: 'rare', category: 'village', villageAffinity: 'Frostfang', title: 'Winter Sentinel',
      flavor: 'Icicles hang from the hood on Frostfang\'s wall. A dozen attackers have mistaken this sentinel for a statue, once each.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"stat":"defensiveWins","atLeast":12}] },
    { id: 'veiled-lantern', name: 'Legacy of the Veiled Lantern', rarity: 'rare', category: 'village', villageAffinity: 'Moonshadow', title: 'Veiled Lantern',
      flavor: 'A shuttered lantern slips along Moonshadow\'s black canals, and doors missing from every chart swing open in its glow.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"anyOf":[{"stat":"sectorDiscoveries","atLeast":30},{"stat":"riftQuests","atLeast":10}]}] },
    { id: 'midnight-errand', name: 'Legacy of the Midnight Errand', rarity: 'rare', category: 'village', villageAffinity: 'Moonshadow', title: 'Midnight Runner',
      flavor: 'The midnight bell is still humming when this runner drops from a Moonshadow roof with the errand done.', reqs: [{"stat":"villageTenureDays","atLeast":21,"weight":2},{"anyOf":[{"stat":"missionCompletions","atLeast":150},{"stat":"craftsCompleted","atLeast":18}]}] },
    // — explorer (4) —
    { id: 'hidden-path', name: 'Legacy of the Hidden Path', rarity: 'rare', category: 'explorer', title: 'Pathfinder',
      flavor: 'Fox-footed finder of forgotten ways, gone behind the waterfall and out on the far side of the mountain.', reqs: [{"anyOf":[{"stat":"tilesExplored","atLeast":1200},{"stat":"gatheringClaims","atLeast":150}],"weight":2},{"stat":"hiddenFinds","atLeast":8}] },
    { id: 'wayfarers-mark', name: "Legacy of the Wayfarer's Mark", rarity: 'rare', category: 'explorer', title: 'Wayfarer',
      flavor: 'A chalk arrow on a far-off stone, and farther off still, a small figure drawing the next one.', reqs: [{"anyOf":[{"stat":"tilesExplored","atLeast":1000},{"stat":"gatheringClaims","atLeast":125}],"weight":2},{"stat":"wandererQuests","atLeast":10}] },
    { id: 'rumor-chaser', name: 'Legacy of the Rumor Chaser', rarity: 'rare', category: 'explorer', title: 'Rumor Chaser',
      flavor: 'Half a whisper in a tavern corner, and this shinobi is out the gate with the stool rocking behind.', reqs: [{"stat":"sectorDiscoveries","atLeast":40,"weight":2},{"anyOf":[{"stat":"wandererQuests","atLeast":15},{"stat":"riftQuests","atLeast":10}]}] },
    { id: 'strangers-friend', name: "Legacy of the Stranger's Friend", rarity: 'rare', category: 'explorer', title: "Stranger's Friend",
      flavor: 'Waist-deep in a flooded ford with an old peddler riding piggyback and the peddler\'s goose on top.', reqs: [{"stat":"wandererQuests","atLeast":25,"weight":2},{"stat":"sectorDiscoveries","atLeast":25}] },
    // — support (3) —
    { id: 'shielding-palm', name: 'Legacy of the Shielding Palm', rarity: 'rare', category: 'support', title: 'Shielding Palm',
      flavor: 'An open hand that turns spears aside like straw, always raised over somebody else\'s head.', reqs: [{"stat":"shieldsApplied","atLeast":200,"weight":2},{"stat":"damageBlocked","atLeast":100000}] },
    { id: 'field-medic', name: 'Legacy of the Field Medic', rarity: 'rare', category: 'support', title: 'Field Medic',
      flavor: 'This medic runs toward the screaming with a full satchel and scolds the wounded only after they are mended.', reqs: [{"stat":"healingDone","atLeast":50000,"weight":2},{"anyOf":[{"stat":"missionCompletions","atLeast":100},{"stat":"professionActions","atLeast":25}]}] },
    { id: 'purifying-light', name: 'Legacy of the Purifying Light', rarity: 'rare', category: 'support', title: 'Purifier',
      flavor: 'White light runs from these fingertips into the wound, and the poison slithers out like a beaten snake.', reqs: [{"stat":"healingDone","atLeast":60000,"weight":2},{"anyOf":[{"stat":"defensiveWins","atLeast":10},{"stat":"towerCleanClears","atLeast":8}]}] },
    // — pets (3) —
    { id: 'pack-leader', name: 'Legacy of the Pack Leader', rarity: 'rare', category: 'pets', title: 'Pack Leader',
      flavor: 'Head of a loud and loyal pack, always last to the supper bowl and first into the charge.', reqs: [{"stat":"petDuelWins","atLeast":50,"weight":2},{"stat":"petExpeditions","atLeast":20}] },
    { id: 'wild-heart', name: 'Legacy of the Wild Heart', rarity: 'rare', category: 'pets', title: 'Wild Heart',
      flavor: 'This shinobi runs the high ridges shoulder to flank with a half-tame companion, both of them muddy and neither one tired.', reqs: [{"stat":"petExpeditions","atLeast":40,"weight":2},{"anyOf":[{"stat":"huntCompletions","atLeast":30},{"stat":"gatheringClaims","atLeast":70}]}] },
    { id: 'coliseum-tamer', name: 'Legacy of the Colosseum Tamer', rarity: 'rare', category: 'pets', title: 'Colosseum Tamer',
      flavor: 'Tamer and beast circle the Colosseum sand like two halves of one bite.', reqs: [{"stat":"petDuelWins","atLeast":75,"weight":2},{"anyOf":[{"stat":"arenaTournaments","atLeast":8},{"stat":"petDuelWins","atLeast":100}]}] },
    // — cards (2) —
    { id: 'card-sharp', name: 'Legacy of the Card Sharp', rarity: 'rare', category: 'cards', title: 'Card Sharp',
      flavor: 'The deck leaps between these hands like a river fish, and the winning card surfaces right on time.', reqs: [{"stat":"cardClashWins","atLeast":40,"weight":2},{"anyOf":[{"stat":"missionCompletions","atLeast":100},{"stat":"craftsCompleted","atLeast":12}]}] },
    { id: 'tables-shadow', name: "Legacy of the Table's Shadow", rarity: 'rare', category: 'cards', title: "The Table's Shadow",
      flavor: 'Hood low in the corner where the candle fails, this player lets a rival talk and quietly takes the table.', reqs: [{"stat":"cardClashWins","atLeast":60,"weight":2},{"stat":"pvpWins","atLeast":25}] },
    // — war (4) —
    { id: 'sector-warden', name: 'Legacy of the Sector Warden', rarity: 'rare', category: 'war', title: 'Sector Warden',
      flavor: 'Long after the signal fires burn down, this warden stands across the border road with folded arms.', reqs: [{"stat":"sectorDefenses","atLeast":8,"weight":2},{"stat":"warContribution","atLeast":25000}] },
    { id: 'banner-taker', name: 'Legacy of the Banner Taker', rarity: 'rare', category: 'war', title: 'Banner Taker',
      flavor: 'Bold thief of battle standards, running home under fire with enemy colors streaming behind like kites.', reqs: [{"stat":"raidsCompleted","atLeast":20,"weight":2},{"stat":"warPvpKills","atLeast":15}] },
    { id: 'siege-runner', name: 'Legacy of the Siege Runner', rarity: 'rare', category: 'war', title: 'Siege Runner',
      flavor: 'Thirty raids, every one at a sprint. Arrows tend to land where this runner was a moment ago.', reqs: [{"stat":"raidsCompleted","atLeast":30,"weight":2},{"anyOf":[{"stat":"warContribution","atLeast":20000},{"stat":"clanBossOperations","atLeast":8}]}] },
    { id: 'war-drummer', name: 'Legacy of the War Drummer', rarity: 'rare', category: 'war', title: 'War Drummer',
      flavor: 'Booming heart of the marching host. When this drum begins, tired legs turn to thunder.', reqs: [{"stat":"warContribution","atLeast":30000,"weight":2},{"anyOf":[{"stat":"warsWon","atLeast":3},{"stat":"raidsCompleted","atLeast":24},{"stat":"clanBossOperations","atLeast":12}]}] },
];

// ————————————————————————————————————————————————————————————————————————
// BASIC (15) — accessible identity fallbacks. Every genuine level-50 should
// qualify for several; the Sage always has something honest to offer.
// ————————————————————————————————————————————————————————————————————————
const BASIC: LegacyDef[] = [
    { id: 'wandering-shinobi', name: 'Legacy of the Wandering Shinobi', rarity: 'basic', category: 'explorer', title: 'Wanderer',
      flavor: 'Happy traveler with burrs in both socks, always certain there is something good beyond the next hill.', reqs: [{"anyOf":[{"stat":"tilesExplored","atLeast":400},{"stat":"gatheringClaims","atLeast":50}]}] },
    { id: 'village-veteran', name: 'Legacy of the Village Veteran', rarity: 'basic', category: 'village', title: 'Veteran',
      flavor: 'An early riser with an oil can, on good terms with every squeaky gate in the village.', reqs: [{"stat":"villageTenureDays","atLeast":10}] },
    { id: 'proven-fighter', name: 'Legacy of the Proven Fighter', rarity: 'basic', category: 'pvp', title: 'Fighter',
      flavor: 'Scrappy victor of fifteen bouts, with a chipped tooth and a very good handshake.', reqs: [{"stat":"pvpWins","atLeast":15}] },
    { id: 'road-worn-shinobi', name: 'Legacy of the Road-Worn Shinobi', rarity: 'basic', category: 'explorer', title: 'Road-Worn',
      flavor: 'Twenty-five hunts in one pair of patched boots. The left one leaks, and the right one is thinking about it.', reqs: [{"stat":"huntCompletions","atLeast":25}] },
    { id: 'ember-student', name: 'Legacy of the Ember Student', rarity: 'basic', category: 'ninjutsu', title: 'Ember Student',
      flavor: 'One eyebrow is singed, but the little flame in this student\'s palm sits up straight and does as it\'s told.', reqs: [{"stat":"ninjutsuKills","atLeast":60}] },
    { id: 'quiet-mind', name: 'Legacy of the Quiet Mind', rarity: 'basic', category: 'genjutsu', title: 'Quiet Mind',
      flavor: 'Calm as a pond at dusk, and quite happy to let an enemy argue with a tree.', reqs: [{"stat":"genjutsuKills","atLeast":60}] },
    { id: 'calloused-fist', name: 'Legacy of the Calloused Fist', rarity: 'basic', category: 'taijutsu', title: 'Calloused Fist',
      flavor: 'Rough-knuckled and cheerful, this fighter taps the training post good morning and sends it over the fence.', reqs: [{"stat":"taijutsuKills","atLeast":60}] },
    { id: 'steel-apprentice', name: 'Legacy of the Steel Apprentice', rarity: 'basic', category: 'bukijutsu', title: 'Steel Apprentice',
      flavor: 'The sword is still a little too long, but it has learned to go where this apprentice points.', reqs: [{"stat":"bukijutsuKills","atLeast":60}] },
    { id: 'field-hand', name: 'Legacy of the Field Hand', rarity: 'basic', category: 'pve', title: 'Field Hand',
      flavor: 'This shinobi chases bandits before lunch and lost goats after, and the goats are usually harder to catch.', reqs: [{"stat":"missionCompletions","atLeast":60}] },
    { id: 'beast-friend', name: 'Legacy of the Beast Friend', rarity: 'basic', category: 'pets', title: 'Beast Friend',
      flavor: 'Nose to nose with a scruffy companion, sharing the last dumpling after a hard-won match.', reqs: [{"stat":"petDuelWins","atLeast":10}] },
    { id: 'table-regular', name: 'Legacy of the Table Regular', rarity: 'basic', category: 'cards', title: 'Table Regular',
      flavor: 'Elbows on the table and tea gone cold, hiding one very good card behind one very bad bluff.', reqs: [{"stat":"cardClashWins","atLeast":10}] },
    { id: 'lantern-bearer', name: 'Legacy of the Lantern Bearer', rarity: 'basic', category: 'support', title: 'Lantern Bearer',
      flavor: 'A small lantern comes bobbing through the dark, with clean bandages and a kind voice right behind it.', reqs: [{"stat":"healingDone","atLeast":20000}] },
    { id: 'first-steps', name: 'Legacy of the First Steps', rarity: 'basic', category: 'explorer', title: 'Trailblazer',
      flavor: 'Curious new trailblazer, lost twice since breakfast and thrilled with the view both times.', reqs: [{"anyOf":[{"stat":"sectorDiscoveries","atLeast":10},{"stat":"riftQuests","atLeast":2}]}] },
    { id: 'honest-ryo', name: 'Legacy of the Honest Ryo', rarity: 'basic', category: 'village', title: 'Honest Hand',
      flavor: 'Every coin in this purse was honestly earned, and most of them are already promised to somebody\'s leaky roof.', reqs: [{"anyOf":[{"stat":"villageDonations","atLeast":10000},{"stat":"craftsCompleted","atLeast":10}]}] },
    { id: 'steadfast-neighbor', name: 'Legacy of the Steadfast Neighbor', rarity: 'basic', category: 'village', title: 'Steadfast',
      flavor: 'Four times the alarm bell rang, and four times this neighbor ran toward it with one sandal on.', reqs: [{"stat":"sectorDefenses","atLeast":4}] },
];

// Every legacy has badge art at /badges/legacy-<id>.webp (full 100-badge set,
// docs/legacy-assets.md §2), so `badge` is simply the id. Kept as a field
// (rather than derived at render sites) because the client LegacyDefView
// consumes it and a future legacy could still override the art.
export const LEGACY_DEFS: readonly LegacyDef[] =
    [...MYTHIC, ...LEGENDARY, ...RARE, ...BASIC].map((d) => ({
        ...d,
        badge: d.badge ?? d.id,
        specialtyJutsuId: d.specialtyJutsuId ?? LEGACY_JUTSU_ID_BY_LEGACY[d.id],
    }));

export const LEGACY_BY_ID: ReadonlyMap<string, LegacyDef> = new Map(LEGACY_DEFS.map((d) => [d.id, d]));

/** Global minimum level for any Legacy offer (Jonin threshold). */
export const LEGACY_MIN_LEVEL = 50;

export const RARITY_ORDER: Record<LegacyRarity, number> = { basic: 0, rare: 1, legendary: 2, mythic: 3 };

/** Design-spec rarity counts, enforced by the defs lint test. */
export const EXPECTED_RARITY_COUNTS: Record<LegacyRarity, number> = {
    mythic: 10, legendary: 25, rare: 50, basic: 15,
};
