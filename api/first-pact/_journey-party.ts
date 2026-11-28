import { activeCarriedPets } from '../_entitlements.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import { canonicalPetTemplate, projectCurrentPetSpecies, resolvePetTemplateId } from '../pet/_owned-pet.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { storedSanctuaryPetIds } from '../pet/_sanctuary.js';
import { gainServerPetXp } from '../pet/_progress.js';
import { applyGrowthAllocation, normalizePetGrowth } from '../pet/_growth.js';
import { showdownBusyIssue } from '../pet/_showdown-readiness.js';
import { courtPartyKeys, JOURNEY_LOANS, JOURNEY_STANDARD_BASE_BONUS_PERCENT, resolveJourneyParty, validJourneyPartySize, type JourneyChoice, type JourneyMember, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea, journeySiteDistance } from '../../shared/first-pact-journey-world.js';
import { journeyTrainingPreview } from './_journey-training.js';
import { HABITATS } from '../../shared/first-pact-wildlife.js';

export class JourneyError extends Error {
    constructor(message: string, readonly status = 409) { super(message); }
}
type SavePet = Record<string, unknown>;
export function journeyOptions(character: SavePet, journey?: JourneyProgress): JourneyChoice[] {
    const options: JourneyChoice[] = [];
    for (const raw of activeCarriedPets<SavePet>(character)) {
        const pet = projectCurrentPetSpecies(raw);
        const species = resolvePetTemplateId(pet);
        if (!species) continue;
        const disabled = showdownBusyIssue(character, [pet as Pet]);
        options.push({ key: 'owned:' + pet.id, species, name: String(pet.nickname || pet.name), image: String(pet.image || ''),
            owned: true, rarity:String(pet.rarity), realLevel: Number(pet.level) || 1, cap: Number(pet.maxLevel) || 100, training:journeyTrainingPreview(pet),
            ...(disabled ? { disabled } : {}) });
    }
    // Retain previously sealed loans and the veteran practice team on existing saves.
    const retained = journey ? new Set([...journey.party, ...courtPartyKeys(journey)]) : new Set<string>();
    for (const species of JOURNEY_LOANS) {
        if (!retained.has('loan:' + species)) continue;
        const pet = PET_CATALOG[species];
        options.push({ key: 'loan:' + species, species, name: String(pet.name), image: String(pet.image || ''), rarity:String(pet.rarity), owned: false });
    }
    for(const [district,habitat] of Object.entries(HABITATS)){
        if(!journey?.cleared.includes(district+'-habitat'))continue;
        const pet=PET_CATALOG[habitat.template];
        options.push({key:'loan:habitat-'+district,species:habitat.template,name:habitat.partner,
            image:String(pet.image||''),rarity:String(pet.rarity),owned:false});
    }
    // Story battles rebuild each pet from its species, even if the carried pet
    // has an older role or element recorded on its real-world save.
    for(const choice of options){
        const species=PET_CATALOG[choice.species];
        const role=String(species.role ?? 'defender');
        choice.battleStyle=species.element+' · '+role[0].toUpperCase()+role.slice(1);
    }
    return options;
}
export function chooseJourneyParty(j: JourneyProgress, keys: unknown, choices: JourneyChoice[], ownedKeys: Iterable<string> = []) {
    const selected = resolveJourneyParty(keys, choices);
    if (typeof selected === 'string') throw new JourneyError(selected);
    const party = selected.map(p => p.key);
    const retained = new Set([...choices.map(choice => choice.key), ...ownedKeys, ...(j.finalists ?? [])]);
    const members = new Map(j.members.filter(member => retained.has(member.key)).map(member => [member.key, member]));
    for (const key of party) if (!members.has(key)) members.set(key, { key, level: 1 });
    return { ...j, party, members: [...members.values()] };
}
export async function choosePlayerJourneyParty(playerName: string, j: JourneyProgress, keys: unknown, character: SavePet) {
    const owned = new Set<string>();
    if (Array.isArray(character.pets)) for (const pet of character.pets) {
        if (typeof pet?.id === 'string') owned.add('owned:' + pet.id);
    }
    const resting = new Set(j.members.map(member => member.key).filter(key => key.startsWith('owned:') && !owned.has(key)));
    const stored = await storedSanctuaryPetIds(playerName, [...resting].map(key => key.slice('owned:'.length)));
    for (const id of stored) owned.add('owned:' + id);
    return chooseJourneyParty(j, keys, journeyOptions(character, j), owned);
}
export function buildJourneyMember(choice: JourneyChoice, member: JourneyMember, character: SavePet): Pet {
    const template = canonicalPetTemplate(choice.species);
    if (!template) throw new JourneyError('This companion’s species could not be found.');
    const owned = choice.owned ? activeCarriedPets<SavePet>(character).find(p => 'owned:' + p.id === choice.key) : undefined;
    const identity = Object.fromEntries(['image','spriteImage','nickname','paletteVariantId','evolutionStage','evolutionForm']
        .filter(key => owned?.[key] != null).map(key => [key, owned![key]]));
    const base = { ...template, ...identity, id: choice.key, templateId: choice.species, name: choice.name, level: 1,
        xp: 0, maxLevel: 100, trait: undefined, loadout: {}, growthAllocation: {} };
    // The keepers are paced against the four rare road loans. Give standard
    // species a comparable start while preserving each species' stat spread.
    if (template.rarity === 'standard') {
        const roadBase = Object.fromEntries((['hp','attack','defense','speed'] as const)
            .map(stat=>[stat,Math.round(Number(template[stat])*(1+JOURNEY_STANDARD_BASE_BONUS_PERCENT/100))]));
        Object.assign(base,roadBase,{growthBaseStats:roadBase});
    }
    const grown = gainServerPetXp(base, 50 * member.level * (member.level - 1));
    return normalizePetGrowth({ ...grown, growthAllocation: member.allocation ?? {} }) as Pet;
}
export function journeyTeam(j: JourneyProgress, order: unknown, character: SavePet): Pet[] {
    if (!Array.isArray(order) || !validJourneyPartySize(order.length) || order.length !== j.party.length || new Set(order).size !== order.length || order.some(id => !j.party.includes(id))) {
        throw new JourneyError('Arrange all the companions in your saved party.');
    }
    const options = journeyOptions(character,j);
    return order.map(key => {
        const selected = options.find(p => p.key === key && !p.disabled);
        const member = j.members.find(p => p.key === key);
        if (!selected || !member) throw new JourneyError('Return to refuge to change party.');
        return buildJourneyMember(selected, member, character);
    });
}
export function requireCourtRegistrar(j:JourneyProgress) {
    const desk=journeyArea(j.position.area)?.sites.find(site=>site.kind==='desk');
    if(!desk||journeySiteDistance(desk,[j.position.x,j.position.y])>1||j.scene||j.drill||j.spar||j.fight)
        throw new JourneyError('Speak with the tournament registrar first.');
}
export function courtTeam(j:JourneyProgress,order:unknown,character:SavePet):Pet[] {
    requireCourtRegistrar(j);
    if(!j.closed && j.veteran && j.lobbyReturn){
        const party=courtPartyKeys(j);
        return journeyTeam({...j,party,members:party.map(key=>({key,level:100,
            allocation:{vitality:99,power:99,guard:50,agility:49}}))},order,character);
    }
    return journeyTeam(j,order,character);
}
export function allocateJourneyGrowth(j: JourneyProgress, key: unknown, allocation: unknown, character: SavePet) {
    const member = j.members.find(p => p.key === key && j.party.includes(p.key));
    const option = journeyOptions(character,j).find(p => p.key === key && !p.disabled);
    if (!member || !option) throw new JourneyError('Select a companion in your party.');
    const result = applyGrowthAllocation(buildJourneyMember(option, member, character), allocation);
    if (!result.ok) throw new JourneyError(result.error);
    return { ...j, members: j.members.map(p => p === member ? { ...p, allocation: result.pet.growthAllocation as Record<string, number> } : p) };
}
