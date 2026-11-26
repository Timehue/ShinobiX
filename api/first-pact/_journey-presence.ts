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
export function journeyOccupied(j:JourneyProgress):boolean{
    if(j.scene||j.fight||j.drill||j.spar)return true;
    const {area,x,y}=j.position,map=journeyArea(area);
    return !!(map&&waitingJourneyEncounter(map,j,[x,y]));
}
function roster(name:string,area:string,now:number):RoadRoster {
    const travelers:RoadTraveler[]=[];
    for(const [other,v] of visits){
        if(v.lastSeen+timeout<now){visits.delete(other);continue;}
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
export function visitJourney(name:string,tab:string,j:JourneyProgress,now=Date.now(),character?:Record<string,unknown>):RoadRoster{
    const key=safeName(name),old=visits.get(key),{area,x,y}=j.position;
    if(old&&old.revision>j.revision&&old.lastSeen+timeout>=now)return roster(key,old.area,now);
    const player=onlineStore.get(key);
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
    function fresh(key:string){const v=visits.get(safeName(key));return v&&v.lastSeen+timeout>=now?v:undefined;}
    const left=fresh(a),right=fresh(b);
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
