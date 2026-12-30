import { activeCarriedPets } from '../_entitlements.js';
import { petPvpGearById, petTraits, ultraPetTraits } from '../_pet-sim/pet-config.js';
import { petUnlockLeftWithoutCopy } from '../pet/_pet-unlocks.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import { canonicalPetTemplate, projectCurrentPetSpecies, resolvePetTemplateId } from '../pet/_owned-pet.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { storedSanctuaryPetIds } from '../pet/_sanctuary.js';
import { kv } from '../_storage.js';
import { isStoredCompanion, journeyPets, journeyStorageKeys, withStoredCompanions } from './_journey-storage.js';
import { gainServerPetXp } from '../pet/_progress.js';
import { applyGrowthAllocation, normalizePetGrowth } from '../pet/_growth.js';
import { showdownBusyIssue } from '../pet/_showdown-readiness.js';
import { canResetJourneyPoints, courtPartyKeys, JOURNEY_LOANS, JOURNEY_STANDARD_BASE_BONUS_PERCENT, journeyPointsSpent, resolveJourneyParty, validJourneyPartySize, type JourneyChoice, type JourneyLook, type JourneyMember, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { withJourneyHealth } from '../../shared/first-pact-health.js';
import { journeyLevelXp, journeyMemberXp } from '../../shared/first-pact-experience.js';
import { journeyArea, journeySiteDistance } from '../../shared/first-pact-journey-world.js';
import { journeyTrainingPreview } from './_journey-training.js';
import { HABITATS } from '../../shared/first-pact-wildlife.js';
import { fenElement } from '../../shared/first-pact-rival.js';

export class JourneyError extends Error {
    constructor(message: string, readonly status = 409) { super(message); }
}
type SavePet = Record<string, unknown>;
/** Only the original onboarding companion leads the first walk. Legacy saves
 * without a ready starter can still use the bowls. */
export function beginWithStarter(j: JourneyProgress, character: SavePet): JourneyProgress {
    if (j.party.length || j.members.length || j.cleared.length) return j;
    const starter = activeCarriedPets<SavePet>(character).find(p =>
        (p.origin === 'starter' || (p.origin == null && String(p.id).startsWith('starter-'))) &&
        resolvePetTemplateId(p)?.startsWith('starter-'));
    if (!starter) return j;
    const choices = journeyOptions(character,j);
    const choice = choices.find(c=>c.key === 'owned:'+starter.id && !c.disabled);
    return choice ? withRivalElement(chooseJourneyParty(j,[choice.key],choices),character) : j;
}
/** Story battles rebuild each pet from its species, even if the owned pet
 * has an older role or element recorded on its real-world save. */
function battleStyle(species: string) {
    const template=PET_CATALOG[species];
    const role=String(template.role ?? 'defender');
    return template.element+' · '+role[0].toUpperCase()+role.slice(1);
}
/** Uploaded pictures can be megabytes. A stored companion falls back to its species art. */
const lightImage = (value: unknown) => typeof value === 'string' && value && !value.startsWith('data:') ? value : undefined;
/** The browser has no copy of a stored pet, so its choice carries what a portrait and a model need. */
function journeyLook(pet: SavePet): JourneyLook {
    const {evolutionStage:stage}=pet;
    const words=Object.fromEntries((['templateId','nickname','rarity','element','paletteVariantId','evolutionForm'] as const)
        .flatMap(field => typeof pet[field] === 'string' && pet[field] ? [[field,pet[field]]] : []));
    const image=lightImage(pet.image), spriteImage=lightImage(pet.spriteImage);
    return {id:String(pet.id),name:String(pet.name),...words,...(image && {image}),...(spriteImage && {spriteImage}),
        ...((stage===0||stage===1||stage===2) && {evolutionStage:stage})};
}
/** One owned companion as the bowls show it. Nothing when its species no longer exists. */
export function journeyChoice(character: SavePet, raw: SavePet): JourneyChoice | undefined {
    const pet = projectCurrentPetSpecies(raw);
    const species = resolvePetTemplateId(pet);
    if (!species) return undefined;
    const key = 'owned:' + pet.id;
    const stored = isStoredCompanion(character, key);
    const image = stored ? lightImage(pet.image) : String(pet.image || '');
    const disabled = showdownBusyIssue(character, [pet as Pet]);
    return { key, species, name: String(pet.nickname || pet.name), ...(image !== undefined && { image }),
        owned: true, rarity:String(pet.rarity), realLevel: Number(pet.level) || 1, cap: Number(pet.maxLevel) || 100, training:journeyTrainingPreview(pet),
        ...(disabled ? { disabled } : {}), ...(stored && { stored, look: journeyLook(pet) }), battleStyle: battleStyle(species) };
}
export function journeyOptions(character: SavePet, journey?: JourneyProgress): JourneyChoice[] {
    const options: JourneyChoice[] = journeyPets(character).flatMap(pet => journeyChoice(character, pet) ?? []);
    // Retain previously sealed loans and the veteran practice team on existing saves.
    const retained = journey ? new Set([...journey.party, ...courtPartyKeys(journey)]) : new Set<string>();
    for (const species of JOURNEY_LOANS) {
        if (!retained.has('loan:' + species)) continue;
        const pet = PET_CATALOG[species];
        options.push({ key: 'loan:' + species, species, name: String(pet.name), image: String(pet.image || ''), rarity:String(pet.rarity), owned: false, battleStyle: battleStyle(species) });
    }
    for(const [district,habitat] of Object.entries(HABITATS)){
        if(!journey?.cleared.includes(district+'-habitat'))continue;
        const pet=PET_CATALOG[habitat.template];
        options.push({key:'loan:habitat-'+district,species:habitat.template,name:habitat.partner,
            image:String(pet.image||''),rarity:String(pet.rarity),owned:false,battleStyle:battleStyle(habitat.template)});
    }
    return options;
}
/** Fen's first companion beats the element the player started with. It is settled
 * once, from the party or the companions left resting, so no swap can redraw it.
 * Attach `journeyStorageKeys(j)` first. */
export function withRivalElement(j: JourneyProgress, character: SavePet): JourneyProgress {
    if (j.rival?.element || !j.party.length) return j;
    const species = new Map(journeyOptions(character, j).map(choice => [choice.key, choice.species]));
    // A resting starter that was not attached still names its species in its id.
    const speciesOf = (key: string) => species.get(key)
        ?? (key.startsWith('owned:') ? resolvePetTemplateId({ id: key.slice('owned:'.length) }) : null);
    const known = [...j.party, ...j.members.map(member => member.key)].map(speciesOf);
    // Nothing is settled from a party that cannot be read. The next call tries again.
    const lead = known.find(id => id?.startsWith('starter-')) ?? known.slice(0, j.party.length).find(Boolean);
    return lead ? { ...j, rival: { ...j.rival, element: fenElement(String(PET_CATALOG[lead]?.element)) } } : j;
}
export function chooseJourneyParty(j: JourneyProgress, keys: unknown, choices: JourneyChoice[], ownedKeys: Iterable<string> = []) {
    const selected = resolveJourneyParty(keys, choices);
    if (typeof selected === 'string') throw new JourneyError(selected);
    const party = selected.map(p => p.key);
    const retained = new Set([...choices.map(choice => choice.key), ...ownedKeys, ...(j.finalists ?? [])]);
    const members = new Map(j.members.filter(member => retained.has(member.key)).map(member => [member.key, member]));
    for (const key of party) if (!members.has(key)) members.set(key, { key, level: 1 });
    // Accepting at the bowls consumes the same invitation as a roadside welcome.
    const accepted = j.lastWild?.recruit && party.includes(j.lastWild.recruit);
    // Choosing restores nobody. The record of a companion who left the roster goes with it.
    return withJourneyHealth({ ...j, party, members: [...members.values()],
        ...(accepted && { lastWild: { ...j.lastWild!, recruit: undefined } }) }, j.health);
}
export async function choosePlayerJourneyParty(playerName: string, j: JourneyProgress, keys: unknown, character: SavePet) {
    // The old party is attached only while Fen's companion is still unsettled.
    character = await withStoredCompanions(playerName, character,
        [...(Array.isArray(keys) ? keys : []), ...(j.rival?.element ? [] : journeyStorageKeys(j))], { recheck: true });
    const owned = new Set<string>();
    if (Array.isArray(character.pets)) for (const pet of character.pets) {
        if (typeof pet?.id === 'string') owned.add('owned:' + pet.id);
    }
    const resting = new Set(j.members.map(member => member.key).filter(key => key.startsWith('owned:') && !owned.has(key)));
    const stored = await storedSanctuaryPetIds(playerName, [...resting].map(key => key.slice('owned:'.length)));
    for (const id of stored) owned.add('owned:' + id);
    // A companion moving home between those two reads is in neither. Look once
    // more before its earned level is dropped.
    if ([...resting].some(key => !owned.has(key))) {
        const latest = await kv.get<{ character?: { pets?: unknown } }>('save:' + playerName);
        const pets = latest?.character?.pets;
        if (Array.isArray(pets)) for (const pet of pets) if (typeof pet?.id === 'string') owned.add('owned:' + pet.id);
    }
    const next = chooseJourneyParty(withRivalElement(j, character), keys, journeyOptions(character, j), owned);
    // A first party has nothing to settle from until it is chosen.
    return withRivalElement(next, character);
}
export function roadEquipment(choice:JourneyChoice,character:SavePet) {
    const owned=choice.owned?journeyPets(character).find(p=>'owned:'+p.id===choice.key):undefined;
    const gear=petPvpGearById((owned?.loadout as Pet['loadout'])?.pvp);
    const talent=[...petTraits,...ultraPetTraits].find(t=>t===owned?.trait);
    return {talent,gear:gear&&!petUnlockLeftWithoutCopy(character,gear.id)?gear:undefined};
}
export function buildJourneyMember(choice: JourneyChoice, member: JourneyMember, character: SavePet): Pet {
    const template = canonicalPetTemplate(choice.species);
    if (!template) throw new JourneyError('This companion’s species could not be found.');
    const owned = choice.owned ? journeyPets(character).find(p => 'owned:' + p.id === choice.key) : undefined;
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
    const grown = gainServerPetXp(base, journeyLevelXp(member.level) + journeyMemberXp(member));
    const result=normalizePetGrowth({ ...grown, growthAllocation: member.allocation ?? {} }) as Pet;
    if(member.useGear||member.useTrait){
        const {gear,talent}=roadEquipment(choice,character);
        if(member.useGear&&gear)result.loadout={pvp:gear.id};
        if(member.useTrait&&talent)result.trait=talent;
    }
    return result;
}
export function journeyTeam(j: JourneyProgress, order: unknown, character: SavePet, standardKit=false): Pet[] {
    if (!Array.isArray(order) || !validJourneyPartySize(order.length) || order.length !== j.party.length || new Set(order).size !== order.length || order.some(id => !j.party.includes(id))) {
        throw new JourneyError('Arrange all the companions in your saved party.');
    }
    const options = journeyOptions(character,j);
    return order.map(key => {
        const selected = options.find(p => p.key === key && !p.disabled);
        const member = j.members.find(p => p.key === key);
        if (!selected || !member) throw new JourneyError('Return to refuge to change party.');
        return buildJourneyMember(selected, standardKit?{...member,useGear:false,useTrait:false}:member, character);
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
    return journeyTeam(j,order,character,true);
}
function trainee(j: JourneyProgress, key: unknown, character: SavePet) {
    const member = j.members.find(p => p.key === key && j.party.includes(p.key));
    const option = journeyOptions(character,j).find(p => p.key === key && !p.disabled);
    if (!member || !option) throw new JourneyError('Select a companion in your party.');
    return { member, option };
}
/** Gives back every saved point, once, to a companion trained before critical hits existed. */
export function resetJourneyGrowth(j: JourneyProgress, key: unknown, character: SavePet): JourneyProgress {
    const { member } = trainee(j, key, character);
    if (!canResetJourneyPoints(member)) throw new JourneyError('This companion has no free reset.');
    const { allocation: _saved, ...rest } = member;
    return { ...j, members: j.members.map(p => p === member ? { ...rest, pointRules: 2 } : p) };
}
export function allocateJourneyGrowth(j: JourneyProgress, key: unknown, allocation: unknown, character: SavePet): JourneyProgress {
    const { member, option } = trainee(j, key, character);
    const result = applyGrowthAllocation(buildJourneyMember(option, member, character), allocation);
    if (!result.ok) throw new JourneyError(result.error);
    const trained: JourneyMember = { ...member, allocation: result.pet.growthAllocation as Record<string, number> };
    // First points spent under today's rules are permanent. Older ones keep their free reset.
    if (!journeyPointsSpent(member) && journeyPointsSpent(trained)) trained.pointRules = 2;
    return { ...j, members: j.members.map(p => p === member ? trained : p) };
}
