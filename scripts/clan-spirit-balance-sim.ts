/*
 * Clan spirit tuning evidence (docs/clan-objectives-plan.md, summons).
 *
 * Runs every Clan Boss with the audited L100 squads of scripts/clan-boss-balance-sim.ts
 * and the same deterministic seeds. One fighter (sq-0) calls nothing, a real
 * level-100 pet, or one of the four spirits on their first turn; then a mixed
 * party of four calls one spirit each. It also runs the Keeper's Trial (the
 * Summoning Contract finale) without spirits, since a clan fights it before it
 * owns them.
 *
 * The yardstick is the pet: a spirit is a clan reward, so it should add about
 * what a good pet adds, with its own job, not double it. Offline evidence only.
 *
 *   node --import tsx scripts/clan-spirit-balance-sim.ts [seeds]
 */
import { CLAN_BOSSES } from '../api/clan-boss/_storage.js';
import { configureClanBossEncounter } from '../api/clan-boss/_encounter-config.js';
import { buildTowerEncounter } from '../api/towers/_encounter.js';
import { CLAN_BOSS_FLOORS, CLAN_OBJECTIVE_FLOORS, type TowerFloor } from '../api/towers/_floor-catalog.js';
import { applyAction, endTurn, nextStepToward, pickAiAction, runAiUntilHuman, startRound, towerNeighbors } from '../api/towers/_engine.js';
import { activeActor, type TowerSession } from '../api/towers/_tower-session.js';
import { isCompanionActor } from '../api/towers/_companion.js';
import { makeRng } from '../api/towers/_sim.js';
import { clanBossRules } from '../shared/clan-boss-rules.js';
import { CLAN_SPIRITS } from '../shared/clan-spirits.js';
import { sealCompanionFromSave } from '../api/combat-core/companion.js';
import { createOwnedPet } from '../api/pet/_owned-pet.js';
import { normalizePetGrowth } from '../api/pet/_growth.js';
import { squadAction } from './_pve-boss-acceptance-policy.js';
import { sealClanJutsu } from '../api/clan/_clan-jutsu.js';
import { CLAN_JUTSU_ID } from '../shared/clan-jutsu.js';
import { JUTSU_MAX_LEVEL } from '../api/combat-core/formulas.js';
import { clanBossAcceptanceFixture } from './clan-boss-balance-sim.js';

type Summon = 'none' | 'pet' | string;
const BOSS_HP = clanBossRules(2).assaultHp;

/** Damage the summons' own casts dealt, read from the fight log (poison ticks excluded). */
export function summonDamageFromLog(log: readonly string[], names: ReadonlySet<string>): number {
    let total = 0;
    for (const line of log) {
        for (const name of names) {
            if (!line.startsWith(name)) continue;
            const hit = /, dealing (\d+) damage to /.exec(line);
            if (hit) total += Number(hit[1]);
            break;
        }
    }
    return total;
}
const ENGINE = { applyAction, startRound, endTurn, pickAiAction, nextStepToward, towerNeighbors };

const LEVEL = 100;
let fixtureCache: ReturnType<typeof clanBossAcceptanceFixture>['hydrated'] | null = null;
const hero = () => structuredClone(fixtureCache ??= clanBossAcceptanceFixture(LEVEL).hydrated);

/** A level-100 pet of the given species, maintained (happy, PvE-ready), sealed the way towers/start seals one. */
export function referencePetSeal(templateId: string) {
    const born = createOwnedPet(templateId, { origin: 'wild', trait: 'Battleborn', instanceId: `${templateId}:sim`, secureInt: () => 0 });
    const pet = normalizePetGrowth({ ...born, level: LEVEL, xp: 0, happiness: 100, unlockedForPve: true,
        growthAllocation: { vitality: 33, power: 66, guard: 0, agility: 0 } } as Record<string, unknown>);
    const seal = sealCompanionFromSave({ pets: [pet], activePetId: String(pet.id), level: LEVEL }, 0);
    if (!seal) throw new Error(`Pet ${templateId} could not be sealed.`);
    return seal;
}

function squad(size: number) {
    return Array.from({ length: size }, (_, i) => ({ id: `sq-${i}`, name: `Hero${i}`, ownerSlug: `hero${i}`, ai: false, character: hero() }));
}

type FightStats = { won: boolean; wiped: boolean; damagePct: number; deaths: number; summonDamage: number; summonTurnsAlive: number; minHpPct: number; rounds: number; summoned: number };

function fight(session: TowerSession, floor: TowerFloor, summons: Record<string, Summon>, bossId: string, bossHp: number): FightStats {
    const rng = makeRng(session.seed);
    const called = new Set<string>();
    let guard = 0;
    const minHp = new Map(session.actors.filter((a) => a.side === 'squad').map((a) => [a.id, a.hp / a.maxHp]));
    const summonNames = new Set<string>();
    let summonTurnsAlive = 0;
    const note = () => {
        for (const a of session.actors) {
            if (minHp.has(a.id)) minHp.set(a.id, Math.min(minHp.get(a.id)!, a.hp / a.maxHp));
            if (isCompanionActor(a)) summonNames.add(a.name);
        }
    };
    startRound(session);
    while (session.status === 'active' && guard++ < 6000) {
        const actor = activeActor(session);
        if (!actor || actor.hp <= 0) { endTurn(session, floor); note(); continue; }
        if (actor.side !== 'squad' || actor.ai !== false) {
            // Enemies and summons: the engine's own AI driver, as in a live fight.
            if (isCompanionActor(actor)) summonTurnsAlive += 1;
            runAiUntilHuman(session, floor, rng);
            note();
            continue;
        }
        const want = summons[actor.id] ?? 'none';
        if (want !== 'none' && want !== 'scroll' && !called.has(actor.id)) {
            const action = want === 'pet' ? { actorId: actor.id, type: 'summon' as const } : { actorId: actor.id, type: 'summon' as const, spiritId: want };
            if (applyAction(session, floor, action, rng).applied) { called.add(actor.id); note(); continue; }
        }
        const action = squadAction(session, floor, actor, true, ENGINE);
        if (action.type === 'wait' || !applyAction(session, floor, action, rng).applied) endTurn(session, floor);
        note();
    }
    const boss = session.actors.find((a) => a.id === bossId);
    const alive = session.actors.filter((a) => a.side === 'squad' && a.hp > 0 && !isCompanionActor(a)).length;
    return {
        won: session.winner === 'squad', wiped: alive === 0,
        damagePct: boss ? Math.max(0, bossHp - Math.max(0, boss.hp)) / bossHp * 100 : 0,
        summonDamage: summonDamageFromLog(session.log, summonNames), summonTurnsAlive,
        deaths: session.actors.filter((a) => a.side === 'squad' && !isCompanionActor(a) && a.hp <= 0).length, rounds: session.round, summoned: called.size,
        minHpPct: Math.min(...minHp.values()) * 100,
    };
}

export type SpiritRow = { label: string; partySize: number; clearPct: number; wipePct: number; damagePct: number; deaths: number; summonDamagePct: number; summonTurns: number; minHpPct: number; rounds: number; summoned: number };

function aggregate(label: string, partySize: number, rows: FightStats[]): SpiritRow {
    const n = rows.length, avg = (f: (r: FightStats) => number) => rows.reduce((s, r) => s + f(r), 0) / n;
    return {
        label, partySize,
        clearPct: Math.round(avg((r) => +r.won) * 100), wipePct: Math.round(avg((r) => +r.wiped) * 100),
        damagePct: Math.round(avg((r) => r.damagePct) * 10) / 10, deaths: Math.round(avg((r) => r.deaths) * 10) / 10,
        summonDamagePct: Math.round(avg((r) => r.summonDamage) / BOSS_HP * 1000) / 10, summonTurns: Math.round(avg((r) => r.summonTurnsAlive) * 10) / 10,
        minHpPct: Math.round(avg((r) => r.minHpPct) * 10) / 10,
        rounds: Math.round(avg((r) => r.rounds) * 10) / 10, summoned: Math.round(avg((r) => r.summoned) * 10) / 10,
    };
}

export function simulateClanBossWithSummons(bossIndex: number, partySize: number, summons: Record<string, Summon>, seeds: number, petTemplate: string): FightStats[] {
    const floor = CLAN_BOSS_FLOORS[bossIndex]!;
    const bossHp = clanBossRules(2).assaultHp;
    const rows: FightStats[] = [];
    for (let index = 0; index < seeds; index += 1) {
        const seed = 41_000 + bossIndex * 1_000 + index * 17;
        const fighters = squad(partySize);
        for (const f of fighters) (f.character as Record<string, unknown>).clanSpiritsUntil = Number.MAX_SAFE_INTEGER;
        // 'scroll': sq-0 wears the Forbidden Scroll instead, the choice the contract competes with.
        if (summons['sq-0'] === 'scroll') {
            const character = fighters[0]!.character as Record<string, unknown>;
            character.jutsu = [...(character.jutsu as unknown[]), sealClanJutsu(character, partySize - 1)];
            character.jutsuMastery = [...(character.jutsuMastery as unknown[] ?? []), { jutsuId: CLAN_JUTSU_ID, level: JUTSU_MAX_LEVEL }];
        }
        const session = buildTowerEncounter({ floor, squad: fighters, runId: `spirit-${bossIndex}-${partySize}-${index}`, seed, partySize, towerId: 'clan-boss', clanBossRulesVersion: 2, now: 0 });
        if (Object.values(summons).includes('pet')) session.pendingCompanion = referencePetSeal(petTemplate);
        configureClanBossEncounter(session, floor, bossHp, { rulesVersion: 2, poolAtStart: bossHp, poolMax: bossHp });
        rows.push(fight(session, floor, summons, session.phaseState.bossId!, bossHp));
    }
    return rows;
}

/** An objective finale, fought without summons, for comparing the Keeper's Trial with its siblings. */
export function simulateObjectiveFinale(floor: TowerFloor, partySize: number, seeds: number): SpiritRow {
    const rows: FightStats[] = [];
    for (let index = 0; index < seeds; index += 1) {
        const session = buildTowerEncounter({ floor, squad: squad(partySize), runId: `finale-${floor.id}-${partySize}-${index}`, seed: 77_000 + index * 13, partySize, towerId: 'clan-objective', now: 0 });
        const boss = session.actors.find((a) => a.id === session.phaseState.bossId);
        rows.push(fight(session, floor, {}, session.phaseState.bossId!, boss?.maxHp ?? 1));
    }
    return aggregate(floor.name.slice(0, 26), partySize, rows);
}

const fmt = (r: SpiritRow) => `${r.label.padEnd(26)} ${String(r.partySize).padStart(2)}  ${String(r.clearPct).padStart(4)}% ${String(r.wipePct).padStart(4)}%  ${String(r.damagePct).padStart(6)}%  ${String(r.deaths).padStart(6)}  ${String(r.summonDamagePct).padStart(5)}%  ${String(r.summonTurns).padStart(4)}  ${String(r.minHpPct).padStart(6)}%  ${String(r.rounds).padStart(5)}  ${String(r.summoned).padStart(4)}`;

export function runClanSpiritReport(argv = process.argv.slice(2)) {
    const flag = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    const positional = argv.filter((a) => !a.startsWith('--'));
    const seeds = Math.max(1, Math.min(200, Math.floor(Number(positional[0]) || 8)));
    const petTemplate = positional[1] || 'rare-23';
    const list = (value: string | undefined, all: number[], fallback = all) => value ? value.split(',').map(Number).filter((n) => all.includes(n)) : fallback;
    const bosses = list(flag('bosses'), CLAN_BOSSES.map((_, i) => i));
    const finales = !flag('bosses') && !flag('sizes');
    const pet = referencePetSeal(petTemplate);
    console.log(`\nClan spirit audit: L${LEVEL} audited squads, ${seeds} seeds per row. Reference pet ${petTemplate}: ${pet.hp} HP, ${pet.damage} base damage, ${pet.moves.length} moves.`);
    for (const spirit of CLAN_SPIRITS) console.log(`  ${spirit.name.padEnd(13)} ${spirit.role.padEnd(9)} hp ${spirit.hpShare} x summoner, damage x${spirit.damageMult}, reach ${spirit.range}`);
    const header = `${'Scenario'.padEnd(26)} Pty  Clear  Wipe  Boss HP%  Deaths  Summon%  STurn   MinHP  Rounds  Called`;
    const sizes = list(flag('sizes'), [1, 2, 3, 4], [1, 2, 4]);
    for (const bossIndex of bosses) {
        console.log(`\n${CLAN_BOSSES[bossIndex]!.name}`);
        console.log(header);
        for (const size of sizes) {
            const runs: Array<[string, Record<string, Summon>]> = [['no summon', {}], ['Forbidden Scroll', { 'sq-0': 'scroll' }], [`pet (${petTemplate})`, { 'sq-0': 'pet' }],
                ...CLAN_SPIRITS.map((s) => [s.name, { 'sq-0': s.id }] as [string, Record<string, Summon>])];
            if (size === 4) runs.push(['all four spirits', Object.fromEntries(CLAN_SPIRITS.map((s, i) => [`sq-${i}`, s.id]))]);
            for (const [label, summons] of runs) console.log(fmt(aggregate(label, size, simulateClanBossWithSummons(bossIndex, size, summons, seeds, petTemplate))));
        }
    }
    if (finales) {
        console.log(`\nObjective finales, no summons (the Keeper's Trial is the Summoning Contract's)`);
        console.log(header);
        for (const floor of CLAN_OBJECTIVE_FLOORS) for (const size of [1, 2, 4]) console.log(fmt(simulateObjectiveFinale(floor, size, seeds)));
    }
    console.log('\nDeaths = fighters down at the end (summons excluded). Boss HP% = share of the boss removed.');
}

/** Only the finales: `--finales [seeds]`. */
export function runFinaleReport(seeds: number) {
    console.log(`${'Scenario'.padEnd(26)} Pty  Clear  Wipe  Boss HP%  Deaths  Summon%  STurn   MinHP  Rounds  Called`);
    for (const floor of CLAN_OBJECTIVE_FLOORS) for (const size of [1, 2, 4]) console.log(fmt(simulateObjectiveFinale(floor, size, seeds)));
}

/** `--trace <spiritId|pet> [bossIndex]`: one solo fight's log, every line about the summon, with the round. */
export function traceSummon(summon: Summon, bossIndex = 0) {
    const floor = CLAN_BOSS_FLOORS[bossIndex]!;
    const fighters = squad(1);
    (fighters[0]!.character as Record<string, unknown>).clanSpiritsUntil = Number.MAX_SAFE_INTEGER;
    const session = buildTowerEncounter({ floor, squad: fighters, runId: 'spirit-trace', seed: 41_000 + bossIndex * 1_000, partySize: 1, towerId: 'clan-boss', clanBossRulesVersion: 2, now: 0 });
    if (summon === 'pet') session.pendingCompanion = referencePetSeal('rare-23');
    configureClanBossEncounter(session, floor, BOSS_HP, { rulesVersion: 2, poolAtStart: BOSS_HP, poolMax: BOSS_HP });
    const rounds: number[] = [];
    const push = session.log.push.bind(session.log);
    session.log.push = (...lines: string[]) => { for (const _ of lines) rounds.push(session.round); return push(...lines); };
    fight(session, floor, { 'sq-0': summon }, session.phaseState.bossId!, BOSS_HP);
    const name = summon === 'pet' ? referencePetSeal('rare-23').name : CLAN_SPIRITS.find((s) => s.id === summon)!.name;
    session.log.forEach((line, i) => { if (line.includes(name)) console.log(`r${rounds[i] ?? '?'}  ${line}`); });
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/clan-spirit-balance-sim.ts')) {
    if (process.argv[2] === '--trace') traceSummon(process.argv[3] ?? 'inkstorm', Number(process.argv[4] ?? 0));
    else if (process.argv[2] === '--finales') runFinaleReport(Math.max(1, Math.floor(Number(process.argv[3]) || 6)));
    else runClanSpiritReport();
}
