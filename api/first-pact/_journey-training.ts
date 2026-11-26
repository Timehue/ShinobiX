import { gainServerPetXp } from '../pet/_progress.js';
import { derivePetGrowthStats, growthPointsEarned, PET_MAX_LEVEL } from '../pet/_growth.js';
import type { JourneyTrainingGrant } from '../../shared/first-pact-journey.js';

type Character = Record<string, unknown>;
export function journeyTrainingPreview(pet: Character) {
    const from = Math.max(1, Math.floor(Number(pet.level) || 1));
    const cap = Math.floor(Number(pet.maxLevel) || PET_MAX_LEVEL);
    const to = Math.max(from, Math.min(PET_MAX_LEVEL, cap, from + 10));
    return { from, to, points: growthPointsEarned(to) - growthPointsEarned(from) };
}
/** Runs inside the character save mutation, including when a pending pet returns from Sanctuary. */
export function settleJourneyTraining(character: Character, completed?: { proof: string; finalists: string[] }): Character {
    let grant = character.firstPactJourneyTraining as JourneyTrainingGrant | undefined;
    const fresh = !grant && Boolean(completed);
    if (!grant && completed) {
        grant = { proof: completed.proof, owed: [...new Set(completed.finalists.filter(k => k.startsWith('owned:')).map(k => k.slice(6)))], receipts: [] };
    }
    if (!grant || (!grant.owed.length && !fresh)) return character;
    const owes = new Set(grant.owed);
    const receipts = [...grant.receipts];
    const pets = (Array.isArray(character.pets) ? character.pets : []).map((pet: Character) => {
        const id = String(pet.id);
        if (!owes.delete(id)) return pet;
        const {from,to,points}=journeyTrainingPreview(pet);
        const cost = 50 * (to - from) * (to + from - 1);
        const trained=cost ? gainServerPetXp(pet,cost) : pet;
        // Compare on the same growth rules. A legacy stat migration must never
        // appear on the receipt as extra power earned by winning the final.
        const after=derivePetGrowthStats(trained);
        const before=derivePetGrowthStats({...trained,level:from});
        receipts.push({petId:id,from,to,points,statGains:{
            hp:after.hp-before.hp,attack:after.attack-before.attack,
            defense:after.defense-before.defense,speed:after.speed-before.speed,
        }});
        return trained;
    });
    if (!fresh && owes.size === grant.owed.length) return character;
    return { ...character, pets, firstPactJourneyTraining: { proof: grant.proof, owed: [...owes], receipts } };
}
