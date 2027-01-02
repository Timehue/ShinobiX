import { safeName } from '../_utils.js';
import { onlineStore } from '../_realtime/online-store.js';
import { pushRoadRoster } from '../_realtime/notify.js';
import { journeyArea, waitingJourneyEncounter } from '../../shared/first-pact-journey-world.js';
import type { JourneyProgress } from '../../shared/first-pact-journey.js';
import type { RoadRoster, RoadTraveler } from '../../shared/first-pact-travelers.js';
import { isPlayerModel, readStarterWorldModel } from '../../shared/player-model-ref.js';

type Visit={ area:string; revision:number; lastSeen:number; traveler:RoadTraveler; tab:string };
const visits=new Map<string,Visit>();
const timeout=45_000;
function currentVisit(name:string,now:number){
    const key=safeName(name), visit=visits.get(key);
    if(!visit)return undefined;
    const world=onlineStore.get(key,now);
    if(visit.lastSeen+timeout<now || (world && (world.lastWorldSeenAt??world.lastSeenAt)>=visit.lastSeen)){
        visits.delete(key);
        return undefined;
    }
    return visit;
}
/** A saved step or formation change invalidates the frozen teams in a
 * pending challenge. A missing visit alone says nothing about its revision. */
export function passedRoadInvitation(names: readonly string[], revisions: readonly number[]) {
    return names.some((name, i) => (visits.get(safeName(name))?.revision ?? -1) > revisions[i]!);
}
export function journeyOccupied(j:JourneyProgress):boolean{
    if(j.scene||j.fight||j.drill||j.spar)return true;
    const {area,x,y}=j.position,map=journeyArea(area);
    return !!(map&&waitingJourneyEncounter(map,j,[x,y]));
}
function roster(name:string,area:string,now:number):RoadRoster {
    const travelers:RoadTraveler[]=[];
    for(const [other,v] of visits){
        if(!currentVisit(other,now))continue;
        if(other!==name&&v.area===area)travelers.push(v.traveler);
    }
    return {area,travelers};
}
function broadcast(area:string,except:string,now:number){
    for(const [name,v] of visits)if(name!==except&&v.area===area&&v.lastSeen+timeout>=now){
        pushRoadRoster(name,roster(name,area,now));
    }
}
export function leaveJourney(name:string,tab:string,now=Date.now()){
    const key=safeName(name),visit=visits.get(key);
    if(!visit||visit.tab!==tab)return;
    visits.delete(key);broadcast(visit.area,key,now);
}
export function endJourneyForWorldAction(name:string,source:'activity'|'presence'='activity',now=Date.now()){
    const key=safeName(name),visit=visits.get(key);
    const player=onlineStore.get(key,now);
    const activeField=player?.lastFieldActionAt!==undefined && player.lastFieldActionAt+timeout>=now;
    if(player && player.sector>0 && (source==='activity' || visit || activeField)){
        player.lastWorldSeenAt=player.lastFieldActionAt=now;
    }
    if(visit){visits.delete(key);broadcast(visit.area,key,now);}
}
export function readJourneyRoster(name:string,j:JourneyProgress,now:number):RoadRoster {
    const key=safeName(name),area=j.position.area;
    return currentVisit(key,now)?.area===area ? roster(key,area,now) : {area,travelers:[]};
}
/** A keepalive can extend only the same tab's current visit. */
export function heartbeatJourney(name:string,tab:string,j:JourneyProgress,now:number,character:Record<string,unknown>){
    const visit=currentVisit(name,now);
    if(!visit || visit.tab!==tab)return {area:j.position.area,travelers:[]};
    return visitJourney(name,tab,j,now,character);
}
export function visitJourney(name:string,tab:string,j:JourneyProgress,now=Date.now(),character?:Record<string,unknown>):RoadRoster{
    const key=safeName(name),old=visits.get(key),{area,x,y}=j.position;
    const player=onlineStore.get(key,now);
    if(player?.sector && player.lastFieldActionAt!==undefined && player.lastFieldActionAt+timeout>=now)return {area,travelers:[]};
    if(old&&old.revision>j.revision&&old.lastSeen+timeout>=now)return roster(key,old.area,now);
    const facing=old?.area!==area?'down':x<old.traveler.x?'left':x>old.traveler.x?'right':
        y<old.traveler.y?'up':y>old.traveler.y?'down':old.traveler.facing;
    const equipped=character?character.playerModel:player?.playerModel;
    const traveler:RoadTraveler={name:player?.displayName||name,x,y,facing,busy:journeyOccupied(j)||!!player?.inBattle,
        playerModel:isPlayerModel(equipped)?{assetId:equipped.assetId,version:equipped.version}:undefined,
        starterWorldModel:character?readStarterWorldModel(character.starterWorldModel,character.avatarImage):player?.starterWorldModel};
    visits.set(key,{area,traveler,tab,revision:j.revision,lastSeen:now});
    if(old?.area!==area&&old)broadcast(old.area,key,now);
    if(!old||old.area!==area||old.traveler.x!==x||old.traveler.y!==y||old.traveler.busy!==traveler.busy||
        old.traveler.starterWorldModel!==traveler.starterWorldModel||old.traveler.playerModel?.assetId!==traveler.playerModel?.assetId||
        old.traveler.playerModel?.version!==traveler.playerModel?.version)broadcast(area,key,now);
    return roster(key,area,now);
}
/** Null delegates both modern players to normal world admission. */
export function journeyChallengeLocation(a:string,b:string,now=Date.now()):'allowed'|string|null{
    const left=currentVisit(a,now),right=currentVisit(b,now);
    if(!left&&!right)return null;
    if(!left||!right||left.area!==right.area)return 'Meet on the same First Pact road first.';
    if(journeyArea(left.area)?.kind!=='road')return 'This part of the crossing is safe.';
    if(left.traveler.busy||right.traveler.busy)return 'A traveler is already occupied.';
    for(const name of [a,b]){
        const online=onlineStore.get(name);
        if(online?.inBattle||Number(online?.travelingUntil)>now)return 'A traveler is already occupied.';
    }
    return 'allowed';
}
