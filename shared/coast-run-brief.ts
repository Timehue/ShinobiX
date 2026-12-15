import type { CoastExpeditionDef } from './coast-expeditions.js';
import { COAST_TRIAL_CLEAR_RYO, COAST_TRIAL_LEVEL, COAST_WARLORD_RUNS, THRONE_OF_EXILES } from './coast-warlord-trials.js';
import { COAST_REGION_LEVELS } from './world-maps.js';

/** Public details for the gate. Eligibility and rewards are checked again
 * on the server for each member, including the stamps and first clear. */
export function coastRunBrief(def: CoastExpeditionDef) {
    const trial = COAST_WARLORD_RUNS[def.id];
    const throne = def.id === THRONE_OF_EXILES.id;
    return {
        id: def.id, name: def.name, sector: def.sector, region: def.region, keeper: def.keeper,
        trial: !!trial, champion: def.champion.name, quest: def.requiresQuest?.name,
        level: trial ? COAST_TRIAL_LEVEL : COAST_REGION_LEVELS[def.region - 1]?.[0] ?? 100,
        ...(trial && { title: trial.title, throne, firstClearRyo: throne ? 0 : COAST_TRIAL_CLEAR_RYO }),
    };
}

export type CoastRunBriefing = ReturnType<typeof coastRunBrief>;
