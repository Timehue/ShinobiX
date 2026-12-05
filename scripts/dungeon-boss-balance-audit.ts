/*
 * Fights each Elemental Relic Dungeon boss, and the plain Dungeon Warden it
 * replaces, with the eight reference builds the story balance gate uses, at
 * each of the Warden's tiers (50, 75, 100), through the real Solo engine.
 *
 * Run it for a table:  node --import tsx scripts/dungeon-boss-balance-audit.ts [--from-form]
 * The gate that reads it is scripts/dungeon-boss-balance.test.ts.
 *
 * The fight is built the way api/missions/ai-fight-start.ts builds a generic
 * dungeon fight: the profile from api/dungeon/_ai-fight.ts, the standard turn
 * policy, the central board. Like the coast audit it is the player's best case
 * (full vitals, clear sky, no admin content), so only its comparisons count.
 */
import { pathToFileURL } from 'node:url';
import { AI_PROFILE_CATALOG } from '../api/_ai-profile-catalog.js';
import { DUNGEON_WARDEN_BASE_PROFILE_ID } from '../api/dungeon/_ai-fight.js';
import { ELEMENTAL_BOSS_PLANS, elementalBossProfile } from '../api/dungeon/_elemental-bosses.js';
import { buildSoloPveAiEncounter, type SoloPveAiProfile } from '../api/solo-pve/_ai-encounter.js';
import { STANDARD_PVE_AI_POLICY } from '../api/solo-pve/_ai-turn-policy.js';
import type { SoloPveSession } from '../api/solo-pve/_session.js';
import { DUNGEON_ELEMENTS, type DungeonElement } from '../shared/elemental-dungeons.js';
import { lateStorySave } from './story-late-balance-audit.js';
import { GROUP_SCHOOLS, groupBalanceSave, pilotGroup, type GroupSchool } from './test-fixtures/narrative-group-balance.js';

export const DUNGEON_TIERS = [50, 75, 100] as const;
export type DungeonTier = typeof DUNGEON_TIERS[number];
/** `null` is the plain Warden the elemental bosses replace. */
export type DungeonBoss = DungeonElement | null;

const STAT_BONUS: Record<DungeonTier, number> = { 50: 130, 75: 175, 100: 230 };

function referenceSave(level: number, school: GroupSchool, focused: boolean) {
    try { return lateStorySave(level, school, focused); } catch { return groupBalanceSave(level, school, focused, 30); }
}

function profileFor(boss: DungeonBoss, tier: DungeonTier, forms: boolean): SoloPveAiProfile {
    const base = AI_PROFILE_CATALOG[DUNGEON_WARDEN_BASE_PROFILE_ID] as unknown as Record<string, unknown>;
    const profile = boss
        ? elementalBossProfile(base, boss, tier, forms)
        : { ...structuredClone(base), id: `dungeon-warden-${tier}`, name: 'Dungeon Warden' };
    return profile as unknown as SoloPveAiProfile;
}

export function dungeonBossSession(boss: DungeonBoss, tier: DungeonTier, school: GroupSchool, focused: boolean, forms = true, startPct?: number): SoloPveSession {
    const session = buildSoloPveAiEncounter({
        profile: profileFor(boss, tier, forms), save: referenceSave(tier, school, focused), playerName: 'fixture',
        sessionId: `dungeon-${boss ?? 'warden'}-${tier}-${school}-${focused ? 'f' : 'b'}`, now: 1000, admin: null,
        scaling: { level: tier, statBonus: STAT_BONUS[tier] },
        aiTurnPolicy: STANDARD_PVE_AI_POLICY, environment: { biome: 'central' },
    });
    if (startPct !== undefined) session.enemy = { ...session.enemy, hp: Math.max(1, Math.floor(session.enemy.maxHp * startPct / 100)) };
    return session;
}

export const DUNGEON_REFERENCE_BUILDS = GROUP_SCHOOLS.flatMap(school => [true, false].map(focused => ({ school, focused })));

export function auditDungeonBoss(boss: DungeonBoss, tier: DungeonTier, forms = true, startPct?: number) {
    const runs = DUNGEON_REFERENCE_BUILDS.map(build => ({
        ...build, ...pilotGroup(dungeonBossSession(boss, tier, build.school, build.focused, forms, startPct), true, false, .55, true, true, false),
    }));
    const wins = runs.filter(run => run.outcome === 'win');
    return {
        boss: boss ?? 'Warden', tier, wins: wins.length, of: runs.length,
        rounds: wins.length ? Math.round(wins.reduce((sum, run) => sum + run.rounds, 0) / wins.length) : 0,
        maxRounds: Math.max(...runs.map(run => run.rounds)),
        hpLeftPct: wins.length ? Math.round(100 * wins.reduce((sum, run) => sum + run.hp / run.maxHp, 0) / wins.length) : 0,
        /** The share of the boss still standing when each fight ended, averaged over every build. 0 is a clean sweep. */
        bossLeftPct: Math.round(1000 * runs.reduce((sum, run) => sum + Math.max(0, run.enemyHp) / run.enemyMaxHp, 0) / runs.length) / 10,
        /** The player's own health left at the end, averaged over every build (a loss counts 0). */
        playerLeftPct: Math.round(1000 * runs.reduce((sum, run) => sum + Math.max(0, run.hp) / run.maxHp, 0) / runs.length) / 10,
        sawForm: runs.filter(run => run.formsEntered > 0).length,
        outcomes: runs.map(run => `${run.school.slice(0, 3)}${run.focused ? 'F' : 'B'}:${run.outcome === 'win' ? 'W' : run.outcome === 'loss' ? 'L' : run.outcome[0].toUpperCase()}${run.rounds}`).join(' '),
    };
}

/**
 * One tier: the plain Warden, then each element's boss with its forms, as
 * "boss left" points (the share of the boss standing when the fight ended,
 * averaged over the eight builds). `change` is each boss minus the Warden.
 */
export function dungeonTierComparison(tier: DungeonTier) {
    const warden = auditDungeonBoss(null, tier);
    const bosses = DUNGEON_ELEMENTS.map(element => {
        const row = auditDungeonBoss(element, tier);
        return { ...row, element, change: Math.round((row.bossLeftPct - warden.bossLeftPct) * 10) / 10 };
    });
    const meanChange = Math.round(10 * bosses.reduce((sum, row) => sum + row.change, 0) / bosses.length) / 10;
    return { tier, warden, bosses, meanChange };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    // --tier=75 and --only=Fire narrow a run; the whole table takes several minutes.
    const tierArg = Number(process.argv.find(arg => arg.startsWith('--tier='))?.slice(7));
    const tiers = DUNGEON_TIERS.filter(tier => !tierArg || tier === tierArg);
    const only = process.argv.find(arg => arg.startsWith('--only='))?.slice(7);
    const elements = DUNGEON_ELEMENTS.filter(element => !only || element === only);
    const forms = !process.argv.includes('--no-forms');
    if (process.argv.includes('--from-form')) {
        for (const element of elements) {
            for (const tier of tiers) {
                for (const phase of ELEMENTAL_BOSS_PLANS[element].phases) {
                    const start = phase.atHpPct + 1;
                    const plain = auditDungeonBoss(element, tier, false, start), formed = auditDungeonBoss(element, tier, true, start);
                    console.log(`${element.padEnd(9)} L${tier} ${phase.id.padEnd(16)} from ${String(start).padStart(2)}%  plain ${String(plain.bossLeftPct).padStart(5)}%  formed ${String(formed.bossLeftPct).padStart(5)}%  wins ${plain.wins}>${formed.wins}  saw ${formed.sawForm}/8`);
                }
            }
        }
    } else {
        for (const tier of tiers) {
            for (const boss of [...(only || process.argv.includes('--no-warden') ? [] : [null]), ...elements] as DungeonBoss[]) {
                const row = auditDungeonBoss(boss, tier, forms);
                console.log(`${String(row.boss).padEnd(9)} L${tier} wins ${row.wins}/${row.of} boss left ${String(row.bossLeftPct).padStart(5)}% you left ${String(row.playerLeftPct).padStart(5)}% rounds ${String(row.rounds).padStart(2)} max ${String(row.maxRounds).padStart(2)} saw ${row.sawForm}/8  ${row.outcomes}`);
            }
        }
    }
}
