/*
 * Offline Catacombs boss balance evidence (owner, 2026-12-04: "simulate the
 * boss fights but make sure the players have everything they need like armor,
 * maxed out jutsu levels items and such").
 *
 * Uses the shipped encounter builder (`buildCatacombsBossEncounter`), the Tower
 * engine, the boss AI and each boss's signature move, with the audited, legal,
 * fully kitted fixture the Clan Boss audit uses and its public-state player
 * policy. It is a tuning signal, not a substitute for people playing.
 *
 *   node --import tsx scripts/catacombs-boss-balance-sim.ts [seeds] [levels] [json-out] [boss-health-factor] [fighters] [enemy-damage-factor]
 *
 * `boss-health-factor` is a what-if: it multiplies the built boss's health, to try a tuning before it is written.
 */
import { writeFileSync } from 'node:fs';
import { CATACOMBS_BOSSES, buildCatacombsBossEncounter, catacombsBossBracket, catacombsBossFloor, catacombsBossGuards, type CatacombsBoss } from '../api/catacombs/_bosses.js';
import { clanBossAcceptanceFixture } from './clan-boss-balance-sim.js';
import { runAuditedBossTeam } from './_pve-boss-acceptance-policy.js';

/** The deepest floor each depth's bosses can stand on (five floors): the hardest case. */
const FLOOR: Record<CatacombsBoss['tier'], number> = { upper: 2, bone: 4, vault: 5 };

const runIdCache = new Map<string, string>();
/** A run id whose guard roll for this boss is exactly `guards`. */
function runIdWithGuards(bossId: string, guards: number): string | undefined {
    const key = `${bossId}:${guards}`;
    if (!runIdCache.has(key)) {
        for (let n = 0; n < 500; n += 1) {
            const id = `tower-${n.toString(16).padStart(32, '0')}`;
            if (catacombsBossGuards(id, bossId) === guards) { runIdCache.set(key, id); break; }
        }
    }
    return runIdCache.get(key);
}

const fixtures = new Map<number, ReturnType<typeof clanBossAcceptanceFixture>['hydrated']>();
function fighter(level: number) {
    if (!fixtures.has(level)) fixtures.set(level, clanBossAcceptanceFixture(level, 'maxed', true).hydrated);
    return structuredClone(fixtures.get(level)!);
}

export type CatacombsBossBalanceRow = {
    boss: string; tier: string; floor: number; level: number; bracket: number; fighters: number; guards: number; seeds: number;
    clearPct: number; wipePct: number; timeoutPct: number; avgRounds: number; avgClearRounds: number | null; avgBossHpLeftPct: number; avgSurvivors: number; avgFinalHpPct: number; bossHp: number;
};

export function simulateCatacombsBoss(boss: CatacombsBoss, level: number, fighters: number, guards: number, seeds: number, healthFactor = 1, damageFactor = 1): CatacombsBossBalanceRow | undefined {
    const catacombsRunId = runIdWithGuards(boss.id, guards);
    if (!catacombsRunId) return undefined;
    const floorNumber = FLOOR[boss.tier];
    const floor = catacombsBossFloor(boss, floorNumber, guards);
    let clears = 0, wipes = 0, rounds = 0, clearRounds = 0, hpLeft = 0, survivors = 0, finalHp = 0, bossHp = 0;
    for (let index = 0; index < seeds; index += 1) {
        const session = buildCatacombsBossEncounter({
            boss, floor: floorNumber, catacombsRunId,
            squad: Array.from({ length: fighters }, (_, i) => ({ id: `sq-${i}`, name: `Hero${i}`, ownerSlug: `hero${i}`, ai: false, character: fighter(level) })),
            entryHp: {}, runId: `catacombs-sim-${boss.id}-${level}-${fighters}-${guards}-${index}`,
            // The same seeds for every scenario of a boss, so only the named thing changes.
            seed: 73_000 + CATACOMBS_BOSSES.indexOf(boss) * 1_000 + index * 17, now: 0,
        });
        if (healthFactor !== 1) {
            const actor = session.actors.find((candidate) => candidate.id === session.phaseState.bossId)!;
            actor.maxHp = actor.hp = Math.round(actor.maxHp * healthFactor);
        }
        if (damageFactor !== 1) for (const actor of session.actors) if (actor.side === 'enemy') actor.character.towerDmgScale = damageFactor;
        const fight = runAuditedBossTeam(session, floor);
        bossHp = fight.bossMaxHp;
        rounds += fight.rounds;
        hpLeft += Math.max(0, fight.bossRemainingHp) / fight.bossMaxHp * 100;
        survivors += fight.survivors;
        finalHp += fight.players.reduce((sum, player) => sum + Math.max(0, player.finalHp) / player.maxHp * 100, 0) / fighters;
        if (fight.winner === 'squad') { clears += 1; clearRounds += fight.rounds; }
        else if (fight.survivors === 0) wipes += 1;
    }
    const one = (value: number) => Math.round(value * 10) / 10;
    return {
        boss: boss.name, tier: boss.tier, floor: floorNumber, level, bracket: catacombsBossBracket([level]), fighters, guards, seeds,
        clearPct: Math.round(clears / seeds * 100), wipePct: Math.round(wipes / seeds * 100), timeoutPct: Math.round((seeds - clears - wipes) / seeds * 100),
        avgRounds: one(rounds / seeds), avgClearRounds: clears ? one(clearRounds / clears) : null, avgBossHpLeftPct: one(hpLeft / seeds),
        avgSurvivors: one(survivors / seeds), avgFinalHpPct: one(finalHp / seeds), bossHp,
    };
}

export function runCatacombsBossBalanceReport(argv = process.argv.slice(2)): void {
    const seeds = Math.max(1, Math.min(200, Math.floor(Number(argv[0]) || 8)));
    const levels = (argv[1] || '50,60,70,80,90,100').split(',').map(Number).filter((level) => level >= 1);
    const healthFactor = Number(argv[3]) || 1;
    const damageFactor = Number(argv[5]) || 1;
    const parties = (argv[4] || '1,2,3').split(',').map(Number);
    const rows: CatacombsBossBalanceRow[] = [];
    console.log(`\nCatacombs boss balance: fully kitted squads, ${seeds} seeds a cell, full health on entry, deepest floor of each depth`);
    console.log('Boss                    Lvl  Ftr  Grd  Clear  Wipe  Time  Rounds  ClearRnd  BossLeft  Alive  SquadHP');
    for (const boss of CATACOMBS_BOSSES) {
        for (const level of levels) for (const fighters of parties) for (const guards of [0, 1, 2, 3]) {
            const row = simulateCatacombsBoss(boss, level, fighters, guards, seeds, healthFactor, damageFactor);
            if (!row) continue;
            rows.push(row);
            console.log(`${row.boss.padEnd(23)} ${String(level).padStart(3)}  ${fighters}    ${guards}    ${String(row.clearPct).padStart(3)}%  ${String(row.wipePct).padStart(3)}%  ${String(row.timeoutPct).padStart(3)}%  ${String(row.avgRounds).padStart(6)}  ${String(row.avgClearRounds ?? '-').padStart(8)}  ${String(row.avgBossHpLeftPct).padStart(7)}%  ${String(row.avgSurvivors).padStart(5)}  ${String(row.avgFinalHpPct).padStart(6)}%`);
        }
    }
    if (argv[2]) writeFileSync(argv[2], JSON.stringify(rows));
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/catacombs-boss-balance-sim.ts')) runCatacombsBossBalanceReport();
