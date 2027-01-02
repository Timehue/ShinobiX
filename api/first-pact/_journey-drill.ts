import { randomUUID } from 'node:crypto';
import type { FirstPactProgress } from '../../shared/first-pact-contract.js';
import { FIRST_PACT_MIN_LEVEL } from '../../shared/first-pact-entry.js';
import { healJourney } from '../../shared/first-pact-health.js';
import type { JourneyProgress } from '../../shared/first-pact-journey.js';
import { offeredJourneyDrill } from '../../shared/first-pact-journey-world.js';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { battleStateKey, type BattleStateProjection } from '../_realtime/battle-projection.js';
import { sealCompanionFromSave } from '../combat-core/companion.js';
import { canonicalPetTemplate } from '../pet/_owned-pet.js';
import { gainServerPetXp } from '../pet/_progress.js';
import { withCombatAdmissionSave, CombatAdmissionConflictError } from '../pve/_combat-admission-save.js';
import { settlePveFightOutcome } from '../pve/_fight-outcome-settlement.js';
import { settleHeldFights } from '../pve/_held-fights.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';
import { terminalizeLapsedSoloPveSession } from '../solo-pve/_abandon.js';
import { readSoloPveSession, repairSoloPveSessionPublication, soloPveRowTtlSeconds, soloPveSessionKey } from '../solo-pve/_store.js';
import { firstPactStateKey, readFirstPactProgress, updateFirstPactProgress } from './_state.js';
import { JourneyError } from './_journey-party.js';
import { nearbyJourneySite } from './_journey-world.js';
import type { SoloPveSession } from '../solo-pve/_session.js';

export async function recordTerminalDrill(session:SoloPveSession){
    const progress=await readFirstPactProgress(session.ownerSlug);
    if(progress.journey?.drill?.sessionId===session.sessionId)await recoverJourneyDrill(session.ownerSlug,progress);
}

/** Accept the actual offer on this tile. The sealed opponent never comes from the request. */
export async function startJourneyDrill(name:string,revision:unknown,siteId:unknown='drill') {
    return withKvLock(firstPactStateKey(name), () => enrollJourneyDrill(name, revision,siteId), {failClosed:true,ttlSec:30});
}

async function enrollJourneyDrill(name:string,revision:unknown,siteId:unknown) {
    // Read through the save move: an older save can stand where a town's painting now has a wall.
    const key=firstPactStateKey(name),raw=await kv.get(key),progress=await readFirstPactProgress(name),j=progress.journey;
    if(!j)throw new JourneyError('Enter the crossing first.');
    if(j.drill)return progress;
    if(j.revision!==revision||j.scene||j.spar||j.fight||j.lobbyReturn)throw new JourneyError('Return to the field drill offer.');
    const definition=offeredJourneyDrill(j,nearbyJourneySite(j,siteId));
    if(!definition)throw new JourneyError('Talk to the field instructor first.');
    const projection=await kv.get<BattleStateProjection>(battleStateKey(name));
    if(projection&&projection.expiresAt>Date.now())throw new JourneyError('Finish your active battle first.');
    const held=await settleHeldFights(name);
    if(!held.ok)throw new JourneyError(held.error,held.status);
    const admin=await loadAdminCombatContent();
    try{
        return await withCombatAdmissionSave(name,async save=>{
            const character=save.character as Record<string,unknown>;
            if(!(Number(character.level)>=FIRST_PACT_MIN_LEVEL)||isIncapacitated(character))throw new JourneyError('Recover at the hospital before entering a field drill.');
            const now=Date.now(),level=Math.min(100,Math.floor(Number(character.level)));
            const sessionId=randomUUID(),id='first-pact-drill-'+j.position.area;
            const school=definition.school.toLowerCase();
            const session=buildSoloPveAiEncounter({sessionId,playerName:name,save,admin,now,continuousVitals:true,
                profile:{id,name:definition.name,level,stats:{[school+'Offense']:level*3,[school+'Defense']:level*2}},
                encounter:{kind:'first-pact-drill',id,sourceId:j.position.area,metadata:{summonCue:definition.cue}}});
            const template=canonicalPetTemplate(definition.species);
            if(!template)throw new JourneyError('The instructor’s companion is unavailable.',503);
            const pet=gainServerPetXp({...template,id:definition.species,templateId:definition.species,level:1,xp:0,maxLevel:100},50*level*(level-1));
            const seal=sealCompanionFromSave({level,activePetId:pet.id,pets:[pet]},now);
            if(!seal)throw new JourneyError('The instructor’s companion could not take the field.',503);
            session.pendingEnemyCompanion=seal;
            const next={...progress,journey:{...j,revision:j.revision+1,drill:{sessionId,area:j.position.area}}};
            if(!kv.compareSetMany||!await kv.compareSetMany([
                {op:'cas',key,expected:raw,value:next,ex:5*365*86400},
                {op:'cas',key:soloPveSessionKey(sessionId),expected:null,value:session,ex:soloPveRowTtlSeconds(session)},
            ]))throw new JourneyError('Your journey changed. Return to the instructor.');
            await repairSoloPveSessionPublication(sessionId);
            return next;
        });
    }catch(error){
        if(error instanceof CombatAdmissionConflictError)throw new JourneyError(error.message);
        throw error;
    }
}

export async function recoverJourneyDrill(name:string,progress:FirstPactProgress) {
    const binding=progress.journey?.drill;
    if(!binding)return progress;
    let session=await readSoloPveSession(binding.sessionId);
    if(session&&(session.ownerSlug!==name||session.encounter.kind!=='first-pact-drill'||session.encounter.sourceId!==binding.area))
        throw new JourneyError('This field drill has another binding.',409);
    if(session?.status==='active'){
        if(session.expiresAt>Date.now()){
            if(!await kv.get(battleStateKey(name)))await repairSoloPveSessionPublication(binding.sessionId);
            return progress;
        }
        const result=await terminalizeLapsedSoloPveSession(binding.sessionId);
        if(!result.ok)throw new JourneyError(result.error,result.status);
        session=result.session;
    }
    if(session){
        const settled=await settlePveFightOutcome(session,name);
        if(!settled.ok)throw new JourneyError(settled.error,settled.status);
    }
    const outcome=session?.outcome??'expired';
    return updateFirstPactProgress(name,p=>{
        if(p.journey?.drill?.sessionId!==binding.sessionId)return p;
        const {drill,...journey}=p.journey;
        const next:JourneyProgress={...journey,revision:journey.revision+1,
            position:outcome==='win'?journey.position:{...journey.refuge},
            drillsWon:outcome==='win'?[...new Set([...(journey.drillsWon??[]),drill.area])]:journey.drillsWon??[],
            drillResult:{...drill,outcome}};
        // A drill costs the companions nothing. Waking at the refuge restores them.
        return {...p,journey:outcome==='win'?next:healJourney(next)};
    });
}
