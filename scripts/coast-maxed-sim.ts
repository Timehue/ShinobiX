/**
 * Coast expeditions played by the maxed level 100 fighter (scripts/maxed-fighter-fixture.ts).
 *
 *   node --import tsx scripts/coast-maxed-sim.ts [seeds=8] [infamy sets] [party sizes] [pouch=1]
 *
 * Infamy sets are separated by `;`, each a comma list of option ids, or `none` / `all`:
 *   node --import tsx scripts/coast-maxed-sim.ts 8 "none;elites,hardened;all" "1,3"
 *
 * Careful play, the same as a player who prepares: the best shrine boon for each
 * expedition, a field dressing (35%) after acts I and II, a full mend before the
 * champion, and items used when they help. A run is won when the champion falls.
 */
import { buildCoastExpeditionEncounter } from '../api/coast/_expedition-fight.js';
import { makeRng } from '../api/towers/_sim.js';
import { COAST_BOONS, COAST_EXPEDITIONS, COAST_INFAMY, coastExpeditionFoes, type CoastExpeditionDef, type CoastInfamyId } from '../shared/coast-expeditions.js';
import { runFloorSmart } from './spire-balance-sim.js';
import { maxedSquad } from './maxed-fighter-fixture.js';

const STAGES = ['act1', 'act2', 'act3', 'champion'] as const;
const HEAL_AFTER: Partial<Record<(typeof STAGES)[number], number>> = { act1: 35, act2: 35, act3: 100 };

/** Plays one whole expedition; returns 'won' or the stage it was lost at. */
export function playMaxedRun(def: CoastExpeditionDef, size: number, infamy: readonly CoastInfamyId[], boon: string | null,
    seed: number, pouch = true): string {
    let hp: Record<string, number> = {};
    let step = 0;
    for (const stage of STAGES) {
        for (const foe of coastExpeditionFoes(def, stage, 'intercept')) {
            const session = buildCoastExpeditionEncounter({
                foe, expeditionName: def.name, stageTitle: foe.name, level: 100, infamyIds: [...infamy], boons: boon ? [boon] : [],
                expeditionRunId: `maxed-${def.id}`, squad: maxedSquad(size, pouch), entryHpPct: hp,
                runId: `maxed-${def.id}-${seed}-${step}`, seed: seed + step, now: 0, admin: null, gapClosingJutsu: [],
            });
            runFloorSmart(session, session.encounterFloor!, makeRng(seed + step), { catalogUtility: true, useItems: pouch });
            step++;
            if (session.winner !== 'squad') return stage;
            const party = session.actors.filter((actor) => actor.side === 'squad' && !actor.ai && actor.ownerSlug);
            hp = Object.fromEntries(party.map((actor) => [actor.ownerSlug!, Math.max(1, Math.round(actor.hp / actor.maxHp * 100))]));
        }
        const heal = HEAL_AFTER[stage];
        if (heal) hp = Object.fromEntries(Object.entries(hp).map(([slug, pct]) => [slug, Math.min(100, pct + heal)]));
    }
    return 'won';
}

/** Win rate per expedition with the best boon, in percent. */
export function maxedWinRates(size: number, infamy: readonly CoastInfamyId[], seeds: number, pouch = true): Record<string, number> {
    const boons = [null, ...COAST_BOONS.map((b) => b.id).filter((id) => id !== 'second-wind')];
    const out: Record<string, number> = {};
    for (const def of Object.values(COAST_EXPEDITIONS)) {
        let best = 0;
        for (const boon of boons) {
            let wins = 0;
            for (let i = 0; i < seeds; i++) if (playMaxedRun(def, size, infamy, boon, 211 + i * 7919, pouch) === 'won') wins++;
            best = Math.max(best, wins);
            if (best === seeds) break;
        }
        out[def.id] = Math.round(best / seeds * 100);
    }
    return out;
}

if (import.meta.url === `file:///${process.argv[1]!.replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('coast-maxed-sim.ts')) {
    const all = COAST_INFAMY.map((option) => option.id);
    const seeds = Number(process.argv[2]) || 8;
    const sets = (process.argv[3] ?? 'none;elites;elites,hardened;all').split(';')
        .map((set) => (set === 'all' ? all : set === 'none' ? [] : set.split(',')) as CoastInfamyId[]);
    const sizes = (process.argv[4] ?? '1,3').split(',').map(Number);
    const pouch = (process.argv[5] ?? '1') !== '0';
    const rows = [];
    for (const infamy of sets) for (const size of sizes) {
        const rates = maxedWinRates(size, infamy, seeds, pouch);
        const values = Object.values(rates);
        rows.push({ infamy: infamy.join('+') || 'none', party: size, won: `${Math.round(values.reduce((a, b) => a + b, 0) / values.length)}%`,
            each: Object.entries(rates).map(([id, pct]) => `${id.split('-')[0]} ${pct}`).join(' ') });
    }
    console.table(rows);
}
