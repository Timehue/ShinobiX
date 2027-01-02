import scenes from '../../shared/first-pact-scenes.json';
import { campAction } from './_journey-camp.js';
import { TOWN_ERRANDS } from '../../shared/first-pact-town-errands.js';
import { fenFirstDue, JOURNEY_ROADS, journeyEncounter, journeyHasSeal, journeyMayFight, journeyRoadNote, newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { COURT_LOBBY, courierRide, journeyArea, journeyDistance, journeySiteDistance, journeyStepAllowed, journeyWindowScene, siteAvailable, siteEncounter, siteLockText, waitingFieldRecruit, waitingJourneyEncounter, walkableJourneyTile, type JourneySite, type Tile } from '../../shared/first-pact-journey-world.js';
import { allocateJourneyGrowth, beginWithStarter, choosePlayerJourneyParty, JourneyError, journeyOptions, resetJourneyGrowth, withRivalElement } from './_journey-party.js';
import { journeyStorageKeys, withStoredCompanions } from './_journey-storage.js';
import { arriveInWildArea, updateFirstPactProgress, readFirstPactProgress } from './_state.js';
import {roadMeadows} from '../../shared/first-pact-meadows.js';
import {GROVE_AREA, groveDay} from '../../shared/first-pact-grove.js';
import {pendingMeadowBinding} from './_journey-binding.js';
import { kv } from '../_storage.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { dischargedJourneySession } from '../../shared/first-pact-recovery.js';
import { healJourney } from '../../shared/first-pact-health.js';
import { type JourneyPerformance, recordJourneyResult, fieldNoteRewards, fieldArt, type FieldElement } from '../../shared/first-pact-journey.js';
import { applyJourneyExperience } from '../../shared/first-pact-experience.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import type { ShowdownSession } from '../_pet-showdown/engine.js';
import { battleStateKey, type BattleStateProjection } from '../_realtime/battle-projection.js';
import { clearPendingRunBattle, pendingRunBattleKey, type PendingRunBattle, settleBoundCourtOutcome, settlePendingRunBattle } from './_pending-run-battle.js';
import { recoverJourneySpar } from './_journey-spar.js';
import { recoverJourneyDrill, startJourneyDrill } from './_journey-drill.js';
import { applyBarter } from '../../shared/first-pact-barter.js';
import { tickJourneyClock } from '../../shared/first-pact-records.js';
import { applyFrontierTouch, openFrontierWay } from '../../shared/first-pact-requests.js';

/** The elements a party can bring to a field art. A companion of the element just knows it. */
export function partyElements(j: JourneyProgress, character: Record<string,unknown>): string[] {
    return journeyOptions(character,j).filter(c=>!c.disabled&&j.party.includes(c.key))
        .map(c=>String(PET_CATALOG[c.species]?.element??''));
}

const pageCounts = new Map(scenes.map(scene => [scene.id.slice('first-pact-'.length), scene.vnPages.length]));
export async function previousCourtBattle(name:string):Promise<string|undefined>{
    const [pending,projection,progress]=await Promise.all([
        kv.get<PendingRunBattle>(pendingRunBattleKey(name)),
        kv.get<BattleStateProjection>(battleStateKey(name)),
        readFirstPactProgress(name),
    ]);
    const prefix='sd-fp:'+name+':';
    // A finishing turn can retire presence just before its campaign write.
    // Only the initial cutover needs to look up retained bindings by owner.
    const bindings=progress.journey?[]:await kv.keys(prefix+'*');
    const candidates=new Set([pending?.sessionId,projection?.kind==='pet-showdown'?projection.sessionId:undefined,
        ...bindings.map(key=>key.slice(prefix.length))]);
    let live:string|undefined;
    for(const id of candidates){
        if(!id)continue;
        const [session,binding]=await Promise.all([
            kv.get<ShowdownSession>('pet:showdown:'+name+':'+id),
            kv.get<Omit<PendingRunBattle,'sessionId'>>(prefix+id),
        ]);
        if(!session){
            if(pending?.sessionId===id)await settlePendingRunBattle(name,id);
            continue;
        }
        if(session.bindingKind!=='first-pact'&&(session.bindingKind||!binding))continue;
        if(!session.finished){live??=id;continue;}
        const sealed=binding??(pending?.sessionId===id?pending:null);
        if(!sealed||!session.outcome)throw new JourneyError('Restoring the original Court battle record. Try the crossing again.',503);
        await settleBoundCourtOutcome(name,{...sealed,sessionId:id},session.outcome,session.player.map(pet=>pet.id));
        await clearPendingRunBattle(name,id);
    }
    return live;
}
function play(j: JourneyProgress, id: string): JourneyProgress {
    if (j.scenes.includes(id) || !pageCounts.has(id)) return j;
    return { ...j, scene: { id, page: 0 } };
}
function siteInReach(j: JourneyProgress, id: unknown): JourneySite {
    const a = journeyArea(j.position.area);
    const stopped = a && waitingJourneyEncounter(a,j,[j.position.x,j.position.y]);
    if(stopped?.watch){
        if(stopped.id===id)return stopped;
        throw new JourneyError(stopped.name+' is waiting for your party.');
    }
    const site = a?.sites.find(s => s.id === id);
    if (!site || journeySiteDistance(site,[j.position.x,j.position.y]) > 1) throw new JourneyError('Walk up to that spot first.');
    return site;
}
export function nearbyJourneySite(j: JourneyProgress, id: unknown): JourneySite {
    const site=siteInReach(j,id);
    if (!siteAvailable(site,j)) throw new JourneyError(siteLockText(site,j));
    return site;
}
function walk(j: JourneyProgress, raw: unknown, now: number): JourneyProgress {
    if (!Array.isArray(raw) || !raw.length || raw.length > 24) throw new JourneyError('Invalid walking path.',400);
    const a = journeyArea(j.position.area)!;
    const restored = journeyHasSeal(j,a.district);
    const creditAt = Math.max(now - 4000,j.travelCreditAt);
    if (creditAt + 140 * raw.length > now + 140) throw new JourneyError('Your position is catching up. Try again.');
    let last: Tile = [j.position.x,j.position.y], steps=0;
    const choke = (p: Tile) => waitingJourneyEncounter(a,j,p);
    for (const tile of raw) {
        const blocker=choke(last);
        if (blocker) throw new JourneyError(blocker.style==='turtle'?'The turtle blocks the stones. Interact to face it or retreat to your refuge.':'A handler is waiting. Choose your formation or return to your refuge.');
        if (!Array.isArray(tile) || tile.length!==2) throw new JourneyError('Invalid walking tile.',400);
        const next: Tile = [tile[0],tile[1]];
        if (!walkableJourneyTile(a,restored,next) || journeyDistance(last,next)!==1 || !journeyStepAllowed(a,last,next)) throw new JourneyError('The path is blocked here.');
        last=next; steps++;
        if (choke(last)) break;
    }
    return { ...j, position: {area:a.id,x:last[0],y:last[1]},travelCreditAt:creditAt+steps*140 };
}
function interact(j: JourneyProgress, body:Record<string,unknown>, character:Record<string,unknown>): JourneyProgress {
    const a=journeyArea(j.position.area)!, site=nearbyJourneySite(j,body.site);
    if(j.lobbyReturn){
        if(site.id==='return'){
            const {lobbyReturn,...road}=j;
            return {...road,position:lobbyReturn.position,scene:lobbyReturn.scene,lastResult:lobbyReturn.lastResult??null};
        }
        return j;
    }
    // Asking a keeper for a bed is not an answer to the request they have open.
    const touched=body.rest===true&&site.kind==='refuge'?j:applyFrontierTouch(j,a.id,site,partyElements(j,character));
    if(touched!==j)return touched;
    if(site.kind==='door' && site.target){
        if(a.id==='home-bank' && site.target.area.endsWith('-road')){
            if(!j.party.length) throw new JourneyError('Choose at least one companion at the bowls first.');
            if(fenFirstDue(j)) throw new JourneyError('Fen is waiting by the slipway for a quick bout. Win or lose, you can go on afterwards.');
        }
        const target=journeyArea(site.target.area)!;
        let next={...j,position:{...site.target}};
        if(target.frontier&&target.kind!=='road'&&!j.frontier?.visited?.includes(target.id))
            next.frontier={...j.frontier,visited:[...(j.frontier?.visited??[]),target.id]};
        if(site.style==='cellar-stairs')next.orchardCellarOpen=true;
        if(target.arrivalScene) return play(next,target.arrivalScene);
        if(target.kind==='bank') next=play(next,'doorstep');
        if(target.kind==='shrine') next=play(next,JOURNEY_ROADS[target.district].id+'-entry');
        if(target.kind==='town' && target.district>0) next=play(next,JOURNEY_ROADS[target.district].id+'-arrival');
        if(a.id==='floodbell-town' && target.id==='lanternwood-road') next=play(next,'ferry');
        if(a.id==='reedglass-town' && target.id==='embervault-road') next=play(next,'reedglass-orders');
        if(target.kind==='city') next=play(next,'tournament-arrival');
        return next;
    }
    // A bed restores everyone, for nothing and as often as they like.
    if(site.kind==='refuge')return healJourney({...j,refuge:{area:a.id,x:site.tile[0],y:site.tile[1]}});
    if(site.kind==='animal'){
        if(j.wildlife?.[a.id])return j;
        const key=body.companion===undefined?j.party[0]:body.companion;
        if(!key&&!j.party.length)return j;
        const observer=journeyOptions(character,j).find(c=>c.key===key&&!c.disabled);
        if(!observer||!j.party.includes(observer.key))
            throw new JourneyError('Choose a traveling companion who is ready to watch with you.');
        return {...j,wildlife:{...j.wildlife,[a.id]:observer.key},observerNames:{...j.observerNames,[a.id]:observer.name}};
    }
    if(site.kind==='note'){
        const district=JOURNEY_ROADS[a.district].id, previous=journeyRoadNote(j,district);
        const notes=[...new Set([...j.notes,district])];
        if(a.id==='wick-hollow')return {...j,notes,sawKitchenWindow:true,
            roadNotes:previous?{...j.roadNotes,[district]:previous}:j.roadNotes};
        const version=journeyHasSeal(j,a.district)?'after':'before';
        return {...j,notes,roadNotes:{...j.roadNotes,[district]:previous&&previous!==version?'both':version}};
    }
    if(site.kind==='window' && site.scene) return play(j,journeyWindowScene(site,j)!);
    if(site.kind==='window' && j.finalists) return play(j,'homecoming');
    if(site.kind==='tower' && j.finalists) return play(j,'tower-return');
    if(site.kind==='desk' && j.closed) return play(j,'postgame');
    if (site.kind === 'job') {
        const road = JOURNEY_ROADS[a.district], town = road.id+'-town';
        if (j.seenJobs.includes(town)) return j;
        const step = j.townErrands?.[town] ?? 0;
        if (site.errandStep !== step) throw new JourneyError('Return to the errand recorded in your journal.');
        const stops = TOWN_ERRANDS[road.id];
        const townErrands = { ...j.townErrands };
        if (step + 1 < stops.length) {
            townErrands[town] = step + 1;
            return { ...j, townErrands };
        }
        delete townErrands[town];
        return { ...j, townErrands, seenJobs: [...j.seenJobs, town] };
    }
    if(site.kind==='person' && site.scene)return play(j,site.scene);
    if(site.kind==='battle' && site.scene){
        const e=journeyEncounter(siteEncounter(site,j)??'');
        if(e && !j.cleared.includes(e.id) && journeyMayFight(j,e))return play(j,site.scene);
    }
    return j;
}
/** A saved place the map no longer has (an area renamed or removed by a world
 * edit) would leave the screen loading forever. Put the party back at its
 * refuge, or at the start of the road if the refuge went too. */
export function repairJourneyPlace(j: JourneyProgress): JourneyProgress {
    if(journeyArea(j.position.area))return j;
    const position=journeyArea(j.refuge.area)?{...j.refuge}:{...newJourney().position};
    return healJourney({...j,revision:j.revision+1,position,
        ...(journeyArea(j.refuge.area)?{}:{refuge:{...position}})});
}
/** How a finished battle is written to the journey. An expired battle has nothing to report. */
export function journeyPerformance(session?: ShowdownSession | null): JourneyPerformance | undefined {
    return session?.player && {rounds:session.round,fallen:session.player.filter(pet=>pet.hp<=0).length,pets:session.player};
}
export async function recoverJourney(playerName: string) {
    let progress = await readFirstPactProgress(playerName);
    if(progress.journey && !journeyArea(progress.journey.position.area)){
        progress=await updateFirstPactProgress(playerName,p=>p.journey?{...p,journey:repairJourneyPlace(p.journey)}:p);
    }
    if(progress.journey?.drill)progress=await recoverJourneyDrill(playerName,progress);
    if(progress.journey?.spar)progress=await recoverJourneySpar(playerName,progress);
    const fight = progress.journey?.fight;
    if (!fight) return progress;
    const key='pet:showdown:'+playerName+':'+fight.sessionId;
    const session=await kv.get<ShowdownSession>(key);
    if (session && !session.finished) return progress;
    // The record of Fen's first bout is gone, so nobody won or lost it. He simply asks again.
    if (!session && fight.encounter==='fen-first') return updateFirstPactProgress(playerName,p =>
        p.journey?.fight?.sessionId===fight.sessionId ? {...p,journey:{...p.journey,revision:p.journey.revision+1,fight:null}} : p);
    return updateFirstPactProgress(playerName,p => p.journey ? {...p,journey:recordJourneyResult(p.journey,fight.sessionId,session?.outcome==='win',session?.keeperMoment??session?.wickMoment,session?.participationIds,
        journeyPerformance(session))} : p);
}
export async function actJourney(playerName: string, character: Record<string,unknown>, body: Record<string,unknown>, now=Date.now()){
    const action=String(body.action);
    if (action==='journey-state') {
        let p=await recoverJourney(playerName);
        const today=groveDay(now), prior=p.journey;
        const needsRoll=prior && (prior.position.area===GROVE_AREA ? prior.groveVisitor?.day!==today :
            roadMeadows(prior.position.area).length>0 && prior.meadowDay?.day!==today);
        if(needsRoll && !await pendingMeadowBinding(playerName,p)){
            p=await updateFirstPactProgress(playerName,latest=>{
                const j=latest.journey;
                if(!j || j.position.area!==prior.position.area || j.revision!==prior.revision)return latest;
                const migratedInPlace=j.position.area!==GROVE_AREA && !j.meadowDay &&
                    (!j.wildVisit?.enteredAt || groveDay(j.wildVisit.enteredAt)===today);
                return {...latest,journey:arriveInWildArea(j,{...j,revision:j.revision+(migratedInPlace?0:1)},now)};
            },now);
        }
        const id=!isIncapacitated(character)&&dischargedJourneySession(character);
        if(!id||!p.journey||p.journey.returnedFromHospital===id||await pendingMeadowBinding(playerName,p))return p;
        const dischargeRevision=p.journey.revision;
        return updateFirstPactProgress(playerName,latest=>{
            const j=latest.journey;
            if(!j||j.returnedFromHospital===id||j.revision!==dischargeRevision)return latest;
            return {...latest,journey:healJourney({...j,revision:j.revision+1,position:{...j.refuge},returnedFromHospital:id})};
        });
    }
    if (action==='journey-drill') return startJourneyDrill(playerName,body.revision,body.site);
    return updateFirstPactProgress(playerName,async p=>{
        if(action==='journey-enter'){
            const veteran=p.mainStep==='complete'||Array.isArray(character.serverTitles)&&character.serverTitles.includes('Pactbound');
            return p.journey?p:{...p,journey:{...newJourney(),veteran}};
        }
        const j=p.journey;
        if(!j)throw new JourneyError('Enter the crossing first.');
        if(j.revision!==body.revision)throw new JourneyError('Your journey was updated. Restoring your latest position.');
        if(j.fight||j.spar||j.drill)throw new JourneyError('Finish your current battle first.');
        if(isIncapacitated(character))throw new JourneyError('Recover at the hospital before returning to your refuge.');
        // Companions resting in the Sanctuary travel too. They are attached for reading only,
        // and a walk needs them just until Fen's companion is settled.
        const traveler=await withStoredCompanions(playerName,character,action!=='journey-walk'
            ? [...journeyStorageKeys(j),body.key,body.recruit,body.helper,body.companion]
            : j.rival?.element ? [] : journeyStorageKeys(j));
        let next=j;
        if(action==='journey-ack-result'){
            if(body.restingKey!==undefined||body.addPartner!==undefined){
                const recruit=waitingFieldRecruit(j);
                if(!recruit||j.lastResult?.sessionId!==body.sessionId){
                    throw new JourneyError('Choose a new field partner at the end of its first bout.');
                }
                const append=body.addPartner===true;
                if(body.addPartner!==undefined&&(!append||body.restingKey!==undefined))
                    throw new JourneyError('Choose one place for your new partner.');
                if(j.party.includes(recruit)||(!append&&(typeof body.restingKey!=='string'||!j.party.includes(body.restingKey))))
                    throw new JourneyError('Choose which traveling companion will rest at the bowls.');
                // Derive the new member and order here. The usual selection rules
                // enforce capacity and recheck the existing companions.
                const party=append?[...j.party,recruit]:j.party.map(key=>key===body.restingKey?recruit:key);
                next={...await choosePlayerJourneyParty(playerName,j,party,traveler),lastResult:null};
            }else if(j.sparResult && j.sparResult.room===body.sessionId)next={...j,sparResult:undefined};
            else if(j.drillResult && j.drillResult.sessionId===body.sessionId)next={...j,drillResult:undefined};
            else if(j.lastResult && j.lastResult.sessionId===body.sessionId)next={...j,lastResult:null};
        }else if(action==='journey-visit-lobby'){
            if(!j.veteran||j.lobbyReturn)throw new JourneyError('The registrar needs a completed Court record.');
            next={...j,veteranEntryChosen:true,lobbyReturn:{position:j.position,scene:j.scene,lastResult:j.lastResult},position:{...COURT_LOBBY},scene:null,lastResult:null};
        }else if(action==='journey-resume-road'&&j.lobbyReturn){
            if(j.position.area!==COURT_LOBBY.area)throw new JourneyError('Return through the tournament lobby.');
            const {lobbyReturn,...road}=j;
            next={...road,position:lobbyReturn.position,scene:lobbyReturn.scene,lastResult:lobbyReturn.lastResult??null};
        }else if(action==='journey-begin-road'&&j.veteran&&!j.veteranEntryChosen){
            next={...j,veteranEntryChosen:true};
        }else if(j.lobbyReturn&&action!=='journey-walk'&&action!=='journey-interact'){
            throw new JourneyError('Use the lobby threshold to return to your journey.');
        }else if(action==='journey-page'){
            const scene=j.scene;
            if(!scene || body.scene!==scene.id || body.page!==scene.page)throw new JourneyError('This conversation has already moved on.');
            const done=body.skip===true || scene.page+1>=pageCounts.get(scene.id)!;
            next=body.previous===true ? {...j,scene:{...scene,page:Math.max(0,scene.page-1)}}
                : done ? {...j,scene:null,scenes:[...new Set([...j.scenes,scene.id])],closed:j.closed||scene.id==='tower-return'}
                : {...j,scene:{...scene,page:scene.page+1}};
            if (done && body.previous!==true && scene.id==='tower-return') next=play(next,'credits');
            if (scene.id==='doorstep' && !next.scene) next=beginWithStarter(next,character);
        }else{
            if(j.scene)throw new JourneyError('Finish the conversation first.');
            if(action==='journey-walk')next=walk(j,body.tiles,now);
            else if(action==='journey-camp')next=campAction(j,traveler,body,now);
            else if(action==='journey-interact')next=interact(j,body,traveler);
            else if(action==='journey-recruit'){
                const recruit=j.lastWild?.recruit;
                if(!recruit || j.lobbyReturn || j.lastResult || j.party.includes(recruit) || recruit!==body.recruit)
                    throw new JourneyError('Open your party to see who is ready to travel.');
                if(body.restingKey!==undefined && (typeof body.restingKey!=='string'||!j.party.includes(body.restingKey)))
                    throw new JourneyError('Choose a traveling companion to rest at the bowls.');
                const party=body.restingKey===undefined?[...j.party,recruit]:j.party.map(key=>key===body.restingKey?recruit:key);
                next=await choosePlayerJourneyParty(playerName,j,party,traveler);
            }
            else if(action==='journey-swap'){
                const {first,second}=body;
                if(typeof first!=='string'||typeof second!=='string'
                    ||first===second||!j.party.includes(first)||!j.party.includes(second))
                    throw new JourneyError('Choose two different traveling companions.');
                const ready=journeyOptions(traveler,j).filter(option=>!option.disabled);
                if(![first,second].every(key=>ready.some(option=>option.key===key)))
                    throw new JourneyError('A companion is unavailable. Visit the bowls to change your party.');
                const party=[...j.party],a=party.indexOf(first),b=party.indexOf(second);
                [party[a],party[b]]=[party[b],party[a]];
                next={...j,party};
            }
            else if(action==='journey-field-art'){
                const site=siteInReach(j,body.site);
                if(site.kind!=='note'||site.id!=='field-note'||!siteAvailable(site,j))throw new JourneyError('Stand by an accessible field note.');
                const helper=journeyOptions(traveler,j).find(c=>c.key===body.helper&&!c.disabled&&j.party.includes(c.key));
                const member=j.members.find(m=>m.key===helper?.key);
                if(!helper||!member)throw new JourneyError('Choose an available traveling companion.');
                const element=PET_CATALOG[helper.species].element as FieldElement;
                const id=j.position.area+'/'+site.id+'/'+element;
                if(!fieldArt(element)||j.fieldFinds?.[id])throw new JourneyError('This trail has already been searched.');
                const gains=fieldNoteRewards(j,j.position.area,member.key);
                const gain=gains.find(row=>row.key===member.key);
                next={...interact(j,body,traveler),members:applyJourneyExperience(j.members,gains),
                    fieldFinds:{...j.fieldFinds,[id]:{element,name:helper.name,xp:gain?.gained??0}}};
            }
            else if(action==='journey-open-passage'){
                const site=siteInReach(j,body.site);
                if(!site.workSide || !site.passage || site.seal===undefined || !journeyHasSeal(j,site.seal))
                    throw new JourneyError('Find the working end of the passage after restoring its shrine.');
                const helper=journeyOptions(traveler,j).find(p=>p.key===body.helper&&!p.disabled&&j.party.includes(p.key));
                if(!helper)throw new JourneyError('Choose an available companion in your traveling party.');
                if(!j.passages?.[site.passage])next={...j,passages:{...j.passages,[site.passage]:{key:helper.key,name:helper.name}}};
            }
            else if(action==='journey-frontier-open'){
                const opened=openFrontierWay(j,siteInReach(j,body.site),partyElements(j,traveler));
                if(typeof opened==='string')throw new JourneyError(opened);
                next=opened;
            }
            else if(action==='journey-barter'){
                const site=nearbyJourneySite(j,body.site), traded=applyBarter(j,j.position.area,site.id,body.offer);
                if(typeof traded==='string')throw new JourneyError(traded);
                next=traded;
            }
            else if(action==='journey-refuge')next=healJourney({...j,position:{...j.refuge}});
            else if(action==='journey-courier'){
                const ride=courierRide(j,body.town);
                if(typeof ride==='string')throw new JourneyError(ride);
                next=ride;
            }
            else if(action==='journey-party' || action==='journey-growth'){
                const site=nearbyJourneySite(j,body.site);
                if(site.kind!=='refuge' && site.kind!=='party')throw new JourneyError('Change companions at home or a healer house.');
                if(!j.scenes.includes('doorstep'))throw new JourneyError('Talk to Mara at the slipway first.');
                next=action==='journey-party'?await choosePlayerJourneyParty(playerName,j,body.party,traveler)
                    :body.reset===true?resetJourneyGrowth(j,body.key,traveler):allocateJourneyGrowth(j,body.key,body.allocation,traveler);
                // Only here, where the party stands at the bowls or a healer house. A companion
                // welcomed on the road goes through the same choice and restores nobody.
                next=healJourney(next);
                const a=journeyArea(j.position.area)!;
                if(a.kind==='rest')next={...next,refuge:{area:a.id,x:4,y:5}};
            }else throw new JourneyError('Unknown journey action.',400);
        }
        if(next!==j)next=withRivalElement(next,traveler);
        return next===j?p:{...p,journey:{...next,revision:j.revision+1,clock:tickJourneyClock(j,now)}};
    },now);
}
