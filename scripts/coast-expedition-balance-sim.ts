/*
 * Plays the coast expeditions and the Warlord trials through the real Tower
 * engine and reports how often Rill wins.
 *
 * THE FIGHTER IS RILL, the owner's own character (scripts/maxed-fighter-fixture.ts):
 * real stats, jutsu, bloodline and gear. Owner ruling 2026-12-09: balance sims
 * are run from that character. An offense school is flavour, so a sim never
 * builds a fighter from a school and never reports results by school.
 *
 * Each case is played two ways, which bracket a real run:
 *   - fresh:  the champion (or trial boss) alone, at full health.
 *   - run:    every fight of the run in order on the Intercept route, health
 *             carried from fight to fight, with no shrine boon and nothing
 *             bought from Hagino's pack.
 * scripts/coast-maxed-sim.ts plays the careful run (best boon, dressings).
 *
 * Run it for a table:
 *   node --import tsx scripts/coast-expedition-balance-sim.ts [seeds]
 * It changes nothing.
 */
import { pathToFileURL } from 'node:url';
import { buildCoastExpeditionEncounter } from '../api/coast/_expedition-fight.js';
import { makeRng } from '../api/towers/_sim.js';
import type { TowerSession } from '../api/towers/_tower-session.js';
import { COAST_EXPEDITIONS, COAST_INFAMY, coastExpeditionFoes, type CoastExpeditionDef, type CoastExpeditionFoe, type CoastExpeditionStage, type CoastInfamyId } from '../shared/coast-expeditions.js';
import { COAST_TRIAL_LEVEL, COAST_WARLORD_RUNS } from '../shared/coast-warlord-trials.js';
import { runFloorSmart } from './spire-balance-sim.js';
import { maxedSquad } from './maxed-fighter-fixture.js';

export const ALL_INFAMY: readonly CoastInfamyId[] = COAST_INFAMY.map((option) => option.id);
const RUN_STAGES: readonly CoastExpeditionStage[] = ['act1', 'act2', 'act3', 'champion'];

export type CoastSimCase = { def: CoastExpeditionDef; level: number; size: number; infamy: readonly CoastInfamyId[] };
export type CoastSimResult = { wins: number; seeds: number; winRate: number; rounds: number; hpLeft: number };

function fight(c: CoastSimCase, foe: CoastExpeditionFoe, hpPct: Record<string, number>, seed: number, index: number): TowerSession {
    const squad = maxedSquad(c.size);
    const session = buildCoastExpeditionEncounter({
        foe, expeditionName: c.def.name, stageTitle: foe.name, level: c.level, infamyIds: c.infamy, boons: [],
        expeditionRunId: `sim-${c.def.id}`, squad, entryHpPct: hpPct, runId: `sim-${c.def.id}-${seed}-${index}`,
        seed, now: 0, admin: null, gapClosingJutsu: [],
    });
    runFloorSmart(session, session.encounterFloor!, makeRng(seed), { catalogUtility: true, useItems: true });
    if (session.status !== 'done') throw new Error(`${c.def.id}/${foe.key} stalled`);
    return session;
}

const squadOf = (session: TowerSession) => session.actors.filter((actor) => actor.side === 'squad' && !actor.ai && actor.ownerSlug);

/** Play one case `seeds` times. `whole` plays the run; otherwise the champion alone, fresh. */
export function simulateCoastCase(c: CoastSimCase, seeds: number, whole: boolean): CoastSimResult {
    let wins = 0, rounds = 0, hpLeft = 0;
    for (let index = 0; index < seeds; index++) {
        const seed = 211 + index * 7919;
        const foes = whole ? RUN_STAGES.flatMap((stage) => coastExpeditionFoes(c.def, stage, 'intercept')) : [c.def.champion];
        let hpPct: Record<string, number> = {};
        let won = true, last: TowerSession | null = null;
        for (const [step, foe] of foes.entries()) {
            last = fight(c, foe, hpPct, seed + step, step);
            rounds += last.round;
            if (last.winner !== 'squad') { won = false; break; }
            // A fighter who fell is carried at 1%, as the expedition's own settle does for the living party.
            hpPct = Object.fromEntries(squadOf(last).map((actor) => [actor.ownerSlug!, Math.max(1, Math.round(actor.hp / actor.maxHp * 100))]));
        }
        if (won) {
            wins++;
            const party = squadOf(last!);
            hpLeft += party.reduce((sum, actor) => sum + Math.max(0, actor.hp) / actor.maxHp, 0) / party.length;
        }
    }
    return { wins, seeds, winRate: wins / seeds, rounds: rounds / seeds, hpLeft: wins ? hpLeft / wins : 0 };
}

/** The cases the table reports: each expedition at Infamy 0 and 8, then each trial, for Rill alone and three of Rill. */
export function coastSimCases(): Array<{ label: string; case: CoastSimCase }> {
    const out: Array<{ label: string; case: CoastSimCase }> = [];
    for (const size of [1, 3]) {
        for (const def of Object.values(COAST_EXPEDITIONS).sort((a, b) => a.region - b.region)) {
            out.push({ label: `${def.id} L100 I0 x${size}`, case: { def, level: 100, size, infamy: [] } });
            out.push({ label: `${def.id} L100 I8 x${size}`, case: { def, level: 100, size, infamy: ALL_INFAMY } });
        }
        for (const def of Object.values(COAST_WARLORD_RUNS)) {
            out.push({ label: `${def.id} L${COAST_TRIAL_LEVEL} x${size}`, case: { def, level: COAST_TRIAL_LEVEL, size, infamy: [] } });
        }
    }
    return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const seeds = Math.max(1, Number(process.argv[2]) || 6);
    const pct = (value: number) => `${Math.round(value * 100)}%`;
    console.table(coastSimCases().map(({ label, case: c }) => {
        const fresh = simulateCoastCase(c, seeds, false), run = simulateCoastCase(c, seeds, true);
        return { case: label, 'boss fresh': pct(fresh.winRate), 'boss rounds': fresh.rounds.toFixed(1), 'whole run': pct(run.winRate), 'hp left': pct(run.hpLeft) };
    }));
}
