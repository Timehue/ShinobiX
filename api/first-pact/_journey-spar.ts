import { randomInt,randomBytes } from 'node:crypto';
import { kv, type KvCasOp } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { arriveInWildArea, firstPactStateKey, readFirstPactProgress } from './_state.js';
import { normalizeFirstPactProgress, type FirstPactProgress } from '../../shared/first-pact-contract.js';
import { journeyChallengeLocation, journeyOccupied, passedRoadInvitation } from './_journey-presence.js';
import { JOURNEY_PARTY_SIZE, validJourneyPartySize } from '../../shared/first-pact-journey.js';
import { healJourney } from '../../shared/first-pact-health.js';
import { JourneyError, journeyTeam } from './_journey-party.js';
import { storedCompanionAsserts, withStoredCompanions } from './_journey-storage.js';
import { sealArenaTeam } from '../_pet-tactics/arena-showdown.js';
import { advanceTacticsSession,createArenaSession,joinArenaSession,tacticsRoomKey,tacticsPlayerKey,TACTICS_SESSION_TTL_SECONDS,
    type TacticsSession } from '../_pet-tactics/session.js';

type Invitation={from:string;to:string;area:string; revisions:number[];expires:number};
const invitationKey=(name:string)=>'first-pact-invite:'+name;
const life=5*365*86400;
async function commit(ops:KvCasOp[]){
    if(!kv.compareSetMany||!await kv.compareSetMany(ops))throw new JourneyError('The challenge changed. Return to the road and try again.');
}
export async function roadInvitation(name:string){
    const invitation=await kv.get<Invitation>(invitationKey(name));
    if(!invitation||invitation.expires<=Date.now())return null;
    if(passedRoadInvitation([invitation.from,name],invitation.revisions)){
        // A replacement can arrive while the heartbeat is still in flight.
        await kv.delIfEqual(invitationKey(name),invitation);
        return null;
    }
    if(journeyChallengeLocation(invitation.from,name)!=='allowed')return null;
    return {from:invitation.from,expires:invitation.expires};
}
export async function inviteOnRoad(from:string,raw:unknown){
    const to=safeName(String(raw??''));
    if(!to||from===to||journeyChallengeLocation(from,to)!=='allowed')throw new JourneyError('Meet an available traveler on the same road.');
    const states=await Promise.all([readFirstPactProgress(from),readFirstPactProgress(to)]);
    const journeys=states.map(p=>p.journey);
    if(journeys.some(j=>!j||!validJourneyPartySize(j.party.length)||journeyOccupied(j))||journeys[0]!.position.area!==journeys[1]!.position.area)
        throw new JourneyError('Both travelers need ready companions on the same road.');
    const expires=Date.now()+45_000;
    if(!await kv.set(invitationKey(to),{from,to,area:journeys[0]!.position.area,revisions:journeys.map(j=>j!.revision),expires},{nx:true,ex:45}))
        throw new JourneyError('That traveler is considering another invitation.');
}
export async function answerRoadInvite(name:string,from:string,accept:boolean,expires?:unknown){
    return withKvLock('pet:tactics:admission',async()=>{
        const key=invitationKey(name),invitation=await kv.get<Invitation>(key);
        if(!invitation||invitation.from!==from||invitation.to!==name)throw new JourneyError('This invitation has closed.');
        if(expires!==undefined&&invitation.expires!==expires)throw new JourneyError('The invitation has changed. Check the new challenge.');
        const consume:KvCasOp={op:'delete',key,expected:invitation};
        if(!accept){await commit([consume]);return;}
        const roomId=randomBytes(4).toString('hex');
        const ops:KvCasOp[]=[consume];
        const teams=await Promise.all([from,name].map(async(player,i)=>{
            const stateKey=firstPactStateKey(player),saveKey='save:'+player,pointerKey=tacticsPlayerKey(player);
            const [raw,save,pointer]=await Promise.all([kv.get(stateKey),kv.get<{character:Record<string,unknown>}>(saveKey),kv.get<string>(pointerKey)]);
            const progress=normalizeFirstPactProgress(raw),j=progress.journey;
            if(!save||!j||j.position.area!==invitation.area||j.revision!==invitation.revisions[i]||journeyOccupied(j))
                throw new JourneyError('A traveler moved or changed formation. Send a fresh invitation.');
            if(pointer){
                const current=await kv.get<TacticsSession>(tacticsRoomKey(pointer));
                if(current&&(current.phase!=='finished'||current.ranked&&!current.ranked.settled))throw new JourneyError('A traveler already has an arena match.');
            }
            ops.push({op:'assert',key:saveKey,expected:save},{op:'cas',key:stateKey,expected:raw,
                value:{...progress,journey:{...j,revision:j.revision+1,spar:{room:roomId,rival:i===0?name:from}}},ex:life},
                {op:'cas',key:pointerKey,expected:pointer,value:roomId,ex:TACTICS_SESSION_TTL_SECONDS});
            const traveler=await withStoredCompanions(player,save.character,j.party);
            ops.push(...storedCompanionAsserts(player,traveler,j.party));
            return sealArenaTeam(journeyTeam(j,j.party,traveler,true),i===0?'a':'b',JOURNEY_PARTY_SIZE);
        }));
        if(invitation.expires<=Date.now()||journeyChallengeLocation(from,name)!=='allowed')throw new JourneyError('The travelers are no longer available here.');
        const room=createArenaSession(roomId,from,teams[0],randomInt(0x7fffffff),Date.now());
        joinArenaSession(room,name,teams[1],Date.now());room.revision++;
        ops.push({op:'cas',key:tacticsRoomKey(roomId),expected:null,value:room,ex:TACTICS_SESSION_TTL_SECONDS});
        await commit(ops);
    },{failClosed:true});
}
export async function recoverJourneySpar(name:string,progress:FirstPactProgress){
    const spar=progress.journey?.spar;
    if(!spar)return progress;
    await withKvLock(tacticsRoomKey(spar.room),async()=>{
        const key=tacticsRoomKey(spar.room),raw=await kv.get<TacticsSession>(key);
        const room=raw?structuredClone(raw):null;
        if(room)advanceTacticsSession(room,Date.now());
        if(room&&room.phase!=='finished'){
            if(room.phase!==raw!.phase||room.deadline!==raw!.deadline||room.arena?.round!==raw!.arena?.round){
                room.revision++;
                await commit([{op:'cas',key,expected:raw,value:room,ex:TACTICS_SESSION_TTL_SECONDS}]);
            }
            return;
        }
        const ops:KvCasOp[]=[];
        if(room&&raw?.phase!=='finished'){room.revision++;ops.push({op:'cas',key,expected:raw,value:room,ex:TACTICS_SESSION_TTL_SECONDS});}
        for(const player of [name,spar.rival]){
            // Read through the save move, so a loser wakes in the bed where it stands now.
            const stateKey=firstPactStateKey(player),stored=await kv.get(stateKey),p=await readFirstPactProgress(player),j=p.journey;
            if(!j||j.spar?.room!==spar.room)continue;
            const result=room?.arenaResult,seat=room?.names.a===player?'a':'b';
            const outcome=!result||result==='draw'?'draw':result===seat?'win':'loss';
            const position=outcome==='loss'?j.refuge:j.position;
            const previous=j.sparRecord??{win:0,loss:0,draw:0,streak:0,best:0,recent:[]};
            const streak=outcome==='win'?previous.streak+1:0;
            const bout={rival:j.spar.rival,outcome,area:j.position.area} as const;
            // An expired room returns both travelers safely without logging a draw.
            const bouted={...j,revision:j.revision+1,spar:undefined,position,sparResult:{room:spar.room,rival:j.spar.rival,outcome},
                ...(result && {sparRecord:{...previous,[outcome]:previous[outcome]+1,streak,best:Math.max(previous.best,streak),
                    recent:[bout,...previous.recent].slice(0,8)}})} satisfies typeof j;
            // A spar costs the companions nothing. The loser wakes at the refuge, restored.
            const next=outcome==='loss'?healJourney(bouted):bouted;
            ops.push({op:'cas',key:stateKey,expected:stored,value:{...p,journey:position.area===j.position.area?next:arriveInWildArea(j,next,Date.now())},ex:life});
        }
        if(ops.length)await commit(ops);
    },{failClosed:true});
    return readFirstPactProgress(name);
}
