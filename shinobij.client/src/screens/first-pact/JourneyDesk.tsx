import { useState } from 'react';
import { expectedFirstPactStandingCourtRound, expectedFirstPactUnbrokenRound, FIRST_PACT_STANDING_COURT_LENGTH, FIRST_PACT_UNBROKEN_ROUNDS, type FirstPactProgress } from '../../../../shared/first-pact-contract';
import { courtPartyKeys, JOURNEY_REPLAYS, journeyEncounter } from '../../../../shared/first-pact-journey';
import type { FirstPactExhibitionView } from '../../lib/first-pact-api';
import type { JourneyChoice } from '../../../../shared/first-pact-journey';
import type { Character } from '../../types/character';
import { activeCarriedPets } from '../../lib/entitlements';
import { useBreedingParentIds } from '../../lib/use-breeding-parents';
import { isPetAvailableForColosseum } from '../../lib/pet';

type Props={
    progress: FirstPactProgress; character: Character; choices: JourneyChoice[]; exhibition?: FirstPactExhibitionView;
    busy: boolean; manage:(action:string,extra?:Record<string,unknown>)=>Promise<boolean>;
    fight:(id:string,party:string[],replay?:'hard'|'unbroken'|'chronicle',runId?:string)=>Promise<void>;
};
export function JourneyDesk({progress,character,choices,exhibition:run,busy,manage,fight}:Props){
    const j=progress.journey!,standing=expectedFirstPactStandingCourtRound(progress);
    const formerRound=expectedFirstPactUnbrokenRound(progress);
    const [tab,setMode]=useState<'standing'|'exhibition'|'replay'|'chronicle'>('standing');
    const mode=tab==='chronicle'&&!formerRound?'replay':tab;
    const [ordered,setOrdered]=useState<string[]|null>(null),[outgoing,out]=useState(''),[incoming,take]=useState('');
    const [hardId,hard]=useState(JOURNEY_REPLAYS[0]);
    const courtParty=courtPartyKeys(j);
    const practice=!!j.lobbyReturn && j.veteran && !j.closed;
    const breedingParents=useBreedingParentIds(mode==='chronicle'?character:undefined);
    const options=mode==='chronicle'?activeCarriedPets(character).filter(p=>isPetAvailableForColosseum(p,breedingParents)).map(p=>({id:p.id,name:p.nickname||p.name})):
        mode!=='exhibition'?courtParty.map(id=>{const c=choices.find(o=>o.key===id);return {id,name:c?.name??id,unavailable:c?.disabled};}):
        (run?.status==='drafting'?run.pool:run?.team??[]).map(o=>({id:o.id,name:o.name}));
    const reasonFor=(id:string)=>(options.find(o=>o.id===id) as {unavailable?:string}|undefined)?.unavailable;
    const fields=ordered?.filter(key=>options.some(o=>o.id===key));
    function team(defaults:string[]){
        const chosen=fields??defaults;
        const blocked=chosen.filter(id=>reasonFor(id));
        return <fieldset disabled={busy}><legend>Leads first, then reserves</legend>
            {options.map(o=>{const reason=reasonFor(o.id);return <button key={o.id} aria-pressed={chosen.includes(o.id)}
                disabled={!chosen.includes(o.id)&&(chosen.length>=4||!!reason)} title={reason}
                onClick={()=>setOrdered(chosen.includes(o.id)?chosen.filter(k=>k!==o.id):[...chosen,o.id])}>
                {chosen.includes(o.id)?(chosen.indexOf(o.id)+1)+'. ':''}{o.name}{reason?' · unavailable':''}</button>;})}
            {blocked.map(id=><p key={id} role="note">{options.find(o=>o.id===id)?.name}: {reasonFor(id)}</p>)}
        </fieldset>;
    }
    const returning=run?.team.some(p=>p.id===outgoing)?outgoing:'';
    const recruiting=run?.offered?.some(p=>p.id===incoming)?incoming:'';
    function clearDraft(){setOrdered(null);out('');take('');}
    const defaults=mode==='chronicle'?options.slice(0,4).map(p=>p.id):mode!=='exhibition'?courtParty:run?.team.map(o=>o.id)??[];
    const selection=fields??defaults;
    const courtReady = selection.length > 0 && selection.length === courtParty.length && !selection.some(id=>reasonFor(id));
    return <div><h2>Tournament registrar</h2>
        <nav aria-label="Tournament events">{(['standing','exhibition','replay'] as const).map((m,i)=><button key={m}
            aria-pressed={mode===m} onClick={()=>{setMode(m);setOrdered(null);}}>{['Standing Court','Stable Exhibition','Keeper replays'][i]}</button>)}
            {formerRound&&<button aria-pressed={mode==='chronicle'} onClick={()=>{setMode('chronicle');setOrdered(null);}}>Unfinished Court run</button>}</nav>
        {practice&&(mode==='standing'||mode==='replay')&&<p>The registrar lends you four level-100 companions with their Growth Points assigned. They stay at the stable when you return to the road.</p>}
        {mode==='chronicle'&&formerRound&&progress.replays.run&&<>
            <h3>{formerRound.opponent} · round {progress.replays.run.round+1} of {FIRST_PACT_UNBROKEN_ROUNDS.length}</h3>
            <p>Your {progress.replays.run.hard?'Hard ':''}Unbroken run is still open. Choose four carried companions to continue. A loss ends this run.</p>
            {team(defaults)}
            {options.length<4&&<p>Return four available companions to your carried roster to enter.</p>}
            <button disabled={busy||selection.length!==4} onClick={()=>void fight(formerRound.id,selection,'chronicle')}>Resume Court round</button>
            <button disabled={busy} onClick={()=>{if(window.confirm('Give up this Unbroken run? Its progress will be lost.'))void manage('replay-unbroken-abandon');}}>Give up this run</button>
        </>}
        {mode==='standing'&&standing&&<><h3>Sitting {progress.standingCourt.round+1} of {FIRST_PACT_STANDING_COURT_LENGTH} · {standing.opponent}</h3>
            <p>Choose the order your companions will enter. A loss sends you back to the first sitting.</p>
            {team(defaults)}<button disabled={busy||!courtReady} onClick={()=>void fight(standing.id,selection)}>Enter the sitting</button></>}
        {mode==='exhibition'&&<>
            {(!run||run.status==='won'||run.status==='lost')&&<><p>{run?'Your last run ended after '+run.round+' victories.':'Draft four of the stable’s six rentals. After a win, you may take one companion from the opposing stable.'}</p>
                <button disabled={busy} onClick={()=>{clearDraft();void manage('exhibition-start');}}>Start a draft</button></>}
            {run?.status==='drafting'&&<>{team([])}<button disabled={busy||selection.length!==4} onClick={()=>void manage('exhibition-draft',{runId:run.runId,petIds:selection})}>Seal these four rentals</button></>}
            {run?.status==='active'&&<><h3>Exhibition round {run.round+1} of {run.length}</h3>
                {team(defaults)}
                {run.offered&&<fieldset disabled={busy}><legend>Trade one companion</legend>
                    <label>Return <select value={returning} onChange={e=>out(e.target.value)}><option value="">Choose your rental</option>{run.team.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                    <label>Recruit <select value={recruiting} onChange={e=>take(e.target.value)}><option value="">Choose an opponent</option>{run.offered.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                    <button disabled={!returning||!recruiting} onClick={async()=>{
                        if(await manage('exhibition-swap',{runId:run.runId,outPetId:returning,inPetId:recruiting}))clearDraft();
                    }}>Confirm trade</button></fieldset>}
                <button disabled={busy||selection.length!==4||!run.nextRoundId} onClick={async()=>{
                    if(run.nextRoundId && await manage('exhibition-order',{runId:run.runId,petIds:selection})) {
                        await fight(run.nextRoundId,selection,undefined,run.runId);
                    }
                }}>Begin round</button></>}
            {run&&(run.status==='drafting'||run.status==='active')&&<>
                {options.length<4&&<p role="alert">Fewer than four rentals are available. Give up this run to start a new draft.</p>}
                <button disabled={busy} onClick={async()=>{
                    if(window.confirm('Give up this Exhibition? Your rentals and progress in this run will be lost.')
                        &&await manage('exhibition-abandon',{runId:run.runId}))clearDraft();
                }}>Give up this run</button>
            </>}
        </>}
        {mode==='replay'&&<><h3>Keepers and the Avatar</h3><p>Hard opponents field level-100 teams. In Unbroken, one defeat resets the seven-battle sequence.</p>
            {team(defaults)}<label>Hard opponent <select value={hardId} onChange={e=>hard(e.target.value)}>{JOURNEY_REPLAYS.map(id=><option key={id} value={id}>{journeyEncounter(id)?.name}{j.hardWins?.includes(id)?' · cleared':''}</option>)}</select></label>
            <button disabled={busy||!courtReady} onClick={()=>void fight(hardId,selection,'hard')}>Begin Hard replay</button>
            <button disabled={busy||!courtReady} onClick={()=>void fight(JOURNEY_REPLAYS[j.unbrokenRound??0],selection,'unbroken')}>Unbroken · round {(j.unbrokenRound??0)+1} of 7</button></>}
    </div>;
}
