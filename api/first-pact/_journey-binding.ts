import {randomBytes, randomInt} from 'node:crypto';
import {withKvLock} from '../_lock.js';
import {wildEncounterLimitReached} from '../pet/_encounter-quota.js';
import {kv} from '../_storage.js';
import {firstPactStateKey, FIRST_PACT_STATE_TTL_SECONDS, readFirstPactProgress} from './_state.js';
import {JourneyError} from './_journey-party.js';
import type {FirstPactProgress} from '../../shared/first-pact-contract.js';
import {meadowSlot, canApproachWild, WILD_ARRIVAL_GRACE_MS} from '../../shared/first-pact-meadows.js';
import {groveWildLevel, wildSlotLevel} from '../../shared/first-pact-wild-levels.js';
import {PET_CATALOG} from '../pet/_catalog.js';
import {GROVE_AREA, GROVE_CLEARING, groveDay} from '../../shared/first-pact-grove.js';
import {rollOwnedPetTrait} from '../pet/_owned-pet.js';
import {PET_CHROMATIC_VARIANT_ID} from '../pet/_breeding.js';
import {petEncounterActiveKey, petEncounterRequestKey, PET_ENCOUNTER_POINTER_TTL_SECONDS} from '../pet/_encounter-pointer.js';
import {readActivePetEncounter} from '../pet/_active-encounter.js';
import {isIncapacitated} from '../_elapsed-state.js';

export async function pendingMeadowBinding(player:string, progress:FirstPactProgress) {
    const slots=progress.journey?.wildVisit?.slots;
    if(!slots || !Object.keys(slots).length)return null;
    const active=await readActivePetEncounter(player);
    if(!active?.token || !active.pet || !Object.values(slots).includes(active.token))return null;
    return {token:active.token,pet:active.pet};
}

export async function openMeadowBinding(player:string, area:unknown, rawSlot:unknown, revision:unknown, now=Date.now()) {
    return withKvLock(petEncounterActiveKey(player),()=>claimMeadowSlot(player,area,rawSlot,revision,now),{failClosed:true});
}

async function claimMeadowSlot(player:string,area:unknown,rawSlot:unknown,revision:unknown,now:number) {
    // The raw row is only what the write compares against. An older save's tile means nothing until it is read
    // through the save move, and a change between the two reads fails that comparison.
    const key=firstPactStateKey(player),stored=await kv.get<unknown>(key),current=await readFirstPactProgress(player,now),j=current.journey;
    if(!j || area!==j.position.area || typeof rawSlot!=='number')throw new JourneyError('This trail is no longer here.');
    const saveKey='save:'+player;
    const save=await kv.get<{character:Record<string,unknown>}>(saveKey);
    if(!save?.character || isIncapacitated(save.character,now))throw new JourneyError('Recover at the hospital before approaching a wild pet.');
    const grove=area===GROVE_AREA;
    if(grove && (!j.finalists?.length || rawSlot!==0 || !j.groveVisitor))throw new JourneyError('The keeper has closed the gate.');
    const animal=meadowSlot(j.position.area,rawSlot,j.wildVisit?.rareSlots,j.wildVisit?.templates);
    if(!grove&&!animal)throw new JourneyError('There is no wild pet at that spot.');
    const visit=j.wildVisit??{enteredAt:0,slots:{}};
    const prior=grove?j.groveVisitor?.token:visit.slots[rawSlot];
    if(prior){
        const binding=await pendingMeadowBinding(player,current);
        if(binding?.token===prior)return {progress:current,binding};
        throw new JourneyError('That animal has already left the field.');
    }
    const day=groveDay(now);
    if(grove && j.groveVisitor?.day!==day)throw new JourneyError('A new day has begun in the clearing. Check the tracks again.');
    if(!grove && j.meadowDay && j.meadowDay.day!==day)throw new JourneyError('A new day has begun. Check the field again.');
    const habitat=animal?.terrain??'forest';
    const inReach=animal?canApproachWild(animal,j.position.x,j.position.y)
        :Math.abs(j.position.x-GROVE_CLEARING[0])+Math.abs(j.position.y-GROVE_CLEARING[1])<=1;
    if(j.revision!==revision || j.scene || j.fight || j.drill || j.spar || j.lastResult || !j.party.length ||
        now-visit.enteredAt<WILD_ARRIVAL_GRACE_MS || !inReach)
        throw new JourneyError(habitat==='water'?'Approach the animal from its bank.':'Step into the field and approach the animal.');
    if(await wildEncounterLimitReached(player,day))throw new JourneyError('Daily wild-pet search limit reached. Searches reset at midnight UTC.',429);
    const template=PET_CATALOG[grove?j.groveVisitor!.template:animal!.template];
    if(!template || animal&&template.rarity!==animal.rarity || template.wildSpawnable===false)throw new JourneyError('That species is unavailable.');
    const elder=!grove&&!!visit.elders?.includes(rawSlot),color=!grove&&!!visit.colors?.includes(rawSlot);
    const token=randomBytes(20).toString('hex'),requestId='pactwild_'+token;
    const pet:Record<string,unknown>={...template,templateId:template.id,id:template.id+'-'+now,trait:rollOwnedPetTrait(template.rarity,randomInt),
        ...(elder&&{elder}),...(color&&{paletteVariantId:PET_CHROMATIC_VARIANT_ID})};
    // Sealed here, so changing the lead or retrying the fight meets the same animal.
    const journeyLevel=grove?groveWildLevel(j.groveVisitor!.template):wildSlotLevel(j.position.area,rawSlot,visit);
    const proof={playerName:player,token,pet,requestId,sector:0,mintedAt:now,battleRequired:true,journeyArea:area,journeySlot:rawSlot,journeyHabitat:habitat,journeyLevel};
    const species=String(template.id);
    const priorSightings=j.sightings?.[species]??{name:String(template.name),seen:0,bound:0,defeated:0,first:{area:j.position.area,at:now}};
    const sightings={...j.sightings,[species]:{...priorSightings,seen:priorSightings.seen+1,
        ...(elder&&{elders:(priorSightings.elders??0)+1}),...(color&&{colors:(priorSightings.colors??0)+1})}};
    const progress={...current,journey:{...j,sightings,revision:j.revision+1,...(grove&&{groveVisitor:{...j.groveVisitor!,token}}),
        wildVisit:{...visit,slots:{...visit.slots,[rawSlot]:token}}}};
    const ex=PET_ENCOUNTER_POINTER_TTL_SECONDS;
    if(await readActivePetEncounter(player))throw new JourneyError('Finish your current encounter or try approaching again.');
    if(!kv.compareSetMany)throw new JourneyError('Wild encounters are temporarily unavailable.',503);
    const ok=await kv.compareSetMany([
        {op:'assert',key:saveKey,expected:save},
        {op:'cas',key,expected:stored,value:progress,ex:FIRST_PACT_STATE_TTL_SECONDS},
        {op:'cas',key:petEncounterActiveKey(player),expected:null,value:{...proof,outcome:'hit'},ex},
        {op:'cas',key:'pet-encounter:'+player+':'+token,expected:null,value:proof,ex},
        {op:'cas',key:petEncounterRequestKey(player,requestId),expected:null,value:{...proof,version:1,day},ex},
    ]);
    if(!ok)throw new JourneyError('Finish your current encounter or try approaching again.');
    return {progress,binding:{token,pet}};
}
