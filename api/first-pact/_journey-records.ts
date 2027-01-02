import { JOURNEY_ROADS, type JourneyProgress } from '../../shared/first-pact-journey.js';
import type { RegionRecord, TechniqueRecord } from '../../shared/first-pact-records.js';
import { sealShowdownPet, showdownPetView } from '../_pet-showdown/engine.js';
import { buildJourneyMember, journeyOptions } from './_journey-party.js';
import { districtSpecies } from './_wild-roster.js';

/** Counts only. Which species are still missing stays for the traveler to find out. */
export function regionRecords(j: JourneyProgress): RegionRecord[] {
    return JOURNEY_ROADS.map((road, district) => {
        const species = [...districtSpecies(road.id, district)];
        return { district, total: species.length, seen: species.filter(id => j.sightings?.[id]).length,
            bound: species.filter(id => (j.sightings?.[id]?.bound ?? 0) > 0).length };
    });
}

/** Every technique someone on the traveler's roster has learned, and who knows it. */
export function techniqueRecords(j: JourneyProgress, character: Record<string, unknown>): TechniqueRecord[] {
    const found = new Map<string, TechniqueRecord>();
    const choices = journeyOptions(character, j).filter(choice => !choice.disabled);
    for (const member of j.members) {
        const choice = choices.find(option => option.key === member.key);
        if (!choice) continue;
        const view = showdownPetView(sealShowdownPet(buildJourneyMember(choice, member, character), 'progression-v3'));
        for (const move of view.moves) {
            if (move.abilityId === 'universal:tackle' || move.abilityId === 'unavailable:signature'
                || move.unlockLevel === undefined || move.unlockLevel > view.level) continue;
            const row = found.get(move.name);
            if (row) row.known.push(view.name);
            else found.set(move.name, { name: move.name, element: String(move.element ?? view.element), effect: move.effect, signature: move.signature, known: [view.name] });
        }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
