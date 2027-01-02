import {
    emptyPetGrowthAllocation, petGrowthPointsEarned, petSpecializationGrowth, type GrowthAttribute,
} from '../../lib/pet-balance';
import { JOURNEY_CRIT_CAP, journeyCritFromGrowth } from '../../../../shared/pet-showdown-contract';
import type { JourneyMember, JourneyProgress } from '../../../../shared/first-pact-journey';
import { wildLevelForecast } from '../../../../shared/first-pact-experience';
import { freshWildTracks } from './journey-directions';
import { journeySpecies } from './journey-follower';

/** Prefer an animal near the companion's own level, then the closest open road.
 * On that road look for a good matchup, then a level-up, then the nearest
 * clearing. No search is spent here. */
export function trainingTrail(j: JourneyProgress, member: JourneyMember, limit: number, element?: string) {
    if (member.level >= limit || !j.party.includes(member.key) || j.lobbyReturn) return;
    const options = freshWildTracks(j).map(track => {
        const species = journeySpecies(track.animal.template);
        const affinity = !element ? 0 : species?.weakTo === element ? 1 : species?.strongAgainst === element ? -1 : 0;
        const forecast = wildLevelForecast(member, limit, track.animal.rarity === 'rare', track.level);
        const suitable = forecast.above >= -5 && forecast.above <= 3;
        return { ...track, opponent: species?.element, forecast, affinity, suitable };
    });
    return options.sort((a,b) => Number(b.suitable) - Number(a.suitable) || a.steps - b.steps || b.affinity - a.affinity
        || Number(b.forecast.levelUp) - Number(a.forecast.levelUp) || a.distance - b.distance).at(0);
}

export const trainingPlans = [
    { name: 'Even', icon: 'petTamer', weights: { vitality: 1, power: 1, guard: 1, agility: 1 } },
    { name: 'Strike', icon: 'attack', weights: { vitality: 1, power: 4, guard: 1, agility: 2 } },
    { name: 'Guard', icon: 'guard', weights: { vitality: 3, power: 1, guard: 4, agility: 1 } },
    { name: 'Swift', icon: 'speed', weights: { vitality: 1, power: 2, guard: 1, agility: 4 } },
] as const;

const stats: GrowthAttribute[] = ['vitality', 'power', 'guard', 'agility'];

export function journeyPointsLeft(member: JourneyMember | undefined) {
    if (!member) return 0;
    return petGrowthPointsEarned(member.level) - stats.reduce((sum, key) => sum + (member.allocation?.[key] ?? 0), 0);
}

/** What the Agility points on screen are worth. The bench says what a critical hit does and where there are none. */
export function agilityCritText(points: number) {
    const chance = journeyCritFromGrowth(petSpecializationGrowth(points));
    return Number((chance * 100).toFixed(2)) + '% chance of a critical hit'
        + (chance >= JOURNEY_CRIT_CAP ? ', the most possible.' : '.');
}

/** Build a draft from the last save each time. Fill the lowest weighted stat
 * first, keeping the player's committed points even after a change of plan. */
export function planJourneyTraining(member: JourneyMember, plan: typeof trainingPlans[number]) {
    const next = emptyPetGrowthAllocation();
    let left = journeyPointsLeft(member);
    for (const stat of stats) next[stat] = member.allocation?.[stat] ?? 0;
    const { weights } = plan;
    while (left-- > 0) {
        const focus = stats.reduce((best, stat) =>
            (next[stat] + 1) * weights[best] < (next[best] + 1) * weights[stat] ? stat : best);
        next[focus]++;
    }
    return next;
}
