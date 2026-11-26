import { useEffect, useState } from 'react';
import type { Character } from '../../types/character';
import { fetchSoloPveState, type SoloPveSession } from '../../lib/solo-pve-api';
import { soloPveArenaTransport, soloPveSessionForArena } from '../../lib/solo-pve-arena-adapter';
import { MissionArenaFight } from '../MissionArenaFight';

export default function JourneyDrill({sessionId,name,character,sharedImages,settle}:{
    sessionId:string;name:string;character:Character;sharedImages:Record<string,string>;settle:()=>Promise<void>;
}){
    const [session,setSession]=useState<SoloPveSession|null>(null);
    const [error,setError]=useState(''),[attempt,setAttempt]=useState(0);
    useEffect(()=>{
        let current=true;
        void fetchSoloPveState(sessionId,character.name).then(state=>{if(current)setSession(state);})
            .catch((e:Error)=>{if(current)setError(e.message);});
        return ()=>{current=false;};
    },[sessionId,character.name,attempt]);
    if(!session)return <section className="journey-sheet"><h2>{name}’s field drill</h2><p role="status">{error||'Entering the training ground…'}</p>
        {error&&<button onClick={()=>{setError('');setAttempt(n=>n+1);}}>Resume field drill</button>}</section>;
    return <MissionArenaFight character={character} runId={sessionId} initialSession={soloPveSessionForArena(session)}
        transport={soloPveArenaTransport} missionName={name+'’s field drill'} sharedImages={sharedImages} settleOnAnyDone
        settleFn={settle} onExit={()=>void settle()} renderResult={({retry,settleState})=><section className="journey-sheet">
            <h2>Field drill complete</h2><p role="status">Recording the outcome at the Court.</p>
            {settleState==='failed'&&<button onClick={retry}>Recover result</button>}</section>}/>;
}
