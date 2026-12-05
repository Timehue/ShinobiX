/**
 * How hard is each Elemental Relic Dungeon's Pet guardian, next to the Earth
 * beast that guarded the seal before?
 *
 * The same fixture as `dungeon-pet-balance-audit.mts`: every catalog species
 * with a kit, at Levels 45, 55 and 65 with balanced growth and no gear or
 * trait, both seats piloted by the champion AI. Each species plays the old beast
 * and all five guardians over the same seeds, and every opening hit is checked
 * for a full-health knock-out.
 *
 *   node --import tsx scripts/dungeon-pet-guardian-audit.ts
 *
 * `api/pet/_dungeon-command-beast.test.ts` runs this as a gate.
 */
import { pathToFileURL } from 'node:url';
import { PET_CATALOG } from '../api/pet/_catalog.js';
import { buildDungeonCommandBeast } from '../api/pet/_dungeon-command-beast.js';
import { createShowdownSession, resolveShowdownRound } from '../api/_pet-showdown/engine.js';
import { chooseShowdownAiCommands } from '../api/_pet-showdown/ai.js';
import type { Pet } from '../api/_pet-sim/pet-types.js';
import { DUNGEON_ELEMENTS, type DungeonElement } from '../shared/elemental-dungeons.js';

export const PET_GUARDIAN_LEVELS = [45, 55, 65] as const;
const SEEDS = [771, 1771];

export interface PetGuardianRow {
    label: string;
    matches: number;
    /** The player's share of all matches, 0-100. */
    playerWinPct: number;
    byLevel: Record<number, number>;
    meanRounds: number;
    openingHits: number;
    openingFullHealthKos: number;
    unfinished: number;
}

function fixture(tpl: Pet, level: number): Pet {
    const earned = level - 1, each = Math.floor(earned / 4);
    return { ...tpl, id: 'audit-player', templateId: tpl.id, level, trait: undefined, loadout: undefined,
        growthBaseStats: { hp: tpl.hp, attack: tpl.attack, defense: tpl.defense, speed: tpl.speed },
        growthAllocation: { vitality: each + (earned % 4 > 0 ? 1 : 0), power: each + (earned % 4 > 1 ? 1 : 0), guard: each + (earned % 4 > 2 ? 1 : 0), agility: each } };
}

/** The whole catalog against one beast. `element` undefined is the old Earth beast. */
export function auditPetGuardian(element: DungeonElement | undefined, label = element ?? 'Old Earth beast'): PetGuardianRow {
    let matches = 0, wins = 0, rounds = 0, openingHits = 0, openingFullHealthKos = 0, unfinished = 0;
    const levelWins: Record<number, [number, number]> = {};
    for (const tpl of (Object.values(PET_CATALOG) as unknown as Pet[]).filter(pet => Array.isArray(pet.jutsus))) {
        for (const level of PET_GUARDIAN_LEVELS) for (const seed of SEEDS) {
            const player = fixture(tpl, level);
            const make = () => createShowdownSession({ sessionId: 'dungeon-guardian-audit', playerName: 'Audit', format: '1v1', tier: 'champion', seed,
                playerPets: [player], enemyPets: [buildDungeonCommandBeast(element)], rewardEligible: false, rulesetVersion: 'legacy-v2' });
            for (const side of ['player', 'enemy'] as const) {
                const original = make(), opposite = side === 'player' ? 'enemy' : 'player';
                for (const [moveIndex, move] of original[side][0].moves.entries()) {
                    if (move.signature || move.hold > 0 || move.cost > original[side][0].stamina) continue;
                    const battle = make();
                    const command = { kind: 'move' as const, petId: battle[side][0].id, moveIndex, targetId: battle[opposite][0].id };
                    const idle = { kind: 'rest' as const, petId: battle[opposite][0].id };
                    const events = resolveShowdownRound(battle, side === 'player' ? [command] : [idle], side === 'enemy' ? [command] : [idle]);
                    for (const event of events) if (event.t === 'action' && event.actorId === command.petId) for (const target of event.targets) if (target.damage > 0) {
                        openingHits++; if (target.ko) openingFullHealthKos++;
                    }
                }
            }
            const battle = make();
            while (!battle.finished && battle.round < 100) resolveShowdownRound(battle, chooseShowdownAiCommands(battle, 'player'), chooseShowdownAiCommands(battle, 'enemy'));
            if (!battle.finished) unfinished++;
            matches++;
            rounds += battle.round;
            const won = battle.outcome === 'win';
            if (won) wins++;
            const cell = levelWins[level] ?? [0, 0];
            cell[0] += won ? 1 : 0; cell[1]++;
            levelWins[level] = cell;
        }
    }
    const byLevel = Object.fromEntries(Object.entries(levelWins).map(([level, [w, n]]) => [level, (w / n) * 100]));
    return { label, matches, playerWinPct: (wins / matches) * 100, byLevel, meanRounds: rounds / matches, openingHits, openingFullHealthKos, unfinished };
}

/** The old beast first, then each guardian. */
export function petGuardianComparison(): PetGuardianRow[] {
    return [auditPetGuardian(undefined), ...DUNGEON_ELEMENTS.map(element => auditPetGuardian(element))];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const started = Date.now();
    const rows = petGuardianComparison();
    const base = rows[0].playerWinPct;
    for (const row of rows) {
        const levels = PET_GUARDIAN_LEVELS.map(level => `L${level} ${row.byLevel[level].toFixed(0).padStart(3)}%`).join('  ');
        console.log(`${row.label.padEnd(16)} player wins ${row.playerWinPct.toFixed(1).padStart(5)}%  ${levels}  rounds ${row.meanRounds.toFixed(1)}  opening KOs ${row.openingFullHealthKos}/${row.openingHits}  unfinished ${row.unfinished}${row === rows[0] ? '' : `  change ${(row.playerWinPct - base >= 0 ? '+' : '') + (row.playerWinPct - base).toFixed(1)}`}`);
    }
    console.log(`(${((Date.now() - started) / 1000).toFixed(1)}s, ${rows[0].matches} matches each)`);
}
