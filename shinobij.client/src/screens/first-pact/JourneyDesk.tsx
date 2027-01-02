import { useState } from 'react';
import { CourtRecords } from './CourtRecords';
import { usePanelConfirm } from '../../components/GameAlert';
import { expectedFirstPactStandingCourtRound, expectedFirstPactUnbrokenRound, FIRST_PACT_STANDING_COURT_LENGTH, FIRST_PACT_UNBROKEN_ROUNDS, type FirstPactProgress } from '../../../../shared/first-pact-contract';
import { courtPartyKeys, JOURNEY_REPLAYS, journeyEncounter, weeklySitting } from '../../../../shared/first-pact-journey';
import type { FirstPactExhibitionView } from '../../lib/first-pact-api';
import type { JourneyChoice } from '../../../../shared/first-pact-journey';
import type { Character } from '../../types/character';
import type { Pet } from '../../types/pet';
import { petScenicPortraitImage } from '../../lib/pet-scenic-portrait';
import { activeCarriedPets } from '../../lib/entitlements';
import { useBreedingParentIds } from '../../lib/use-breeding-parents';
import { isPetAvailableForColosseum } from '../../lib/pet';

function fightingStyle(pet: Pet) {
    const role = pet.role && pet.role[0].toUpperCase() + pet.role.slice(1);
    return [pet.element, role].filter(Boolean).join(' · ');
}

function courtPet(pet: Pet) {
    return { id: pet.id, name: pet.nickname || pet.name, image: petScenicPortraitImage(pet),
        level: pet.level, style: fightingStyle(pet), unavailable: undefined };
}

type Props={
    progress: FirstPactProgress; character: Character; choices: JourneyChoice[]; exhibition?: FirstPactExhibitionView;
    portrait: (choice: JourneyChoice | undefined) => string | undefined;
    busy: boolean; manage:(action:string,extra?:Record<string,unknown>)=>Promise<boolean>;
    fight:(id:string,party:string[],replay?:'hard'|'unbroken'|'weekly'|'chronicle',runId?:string)=>Promise<void>;
};
export function JourneyDesk({progress,character,choices,portrait,exhibition:run,busy,manage,fight}:Props){
    const j=progress.journey!,standing=expectedFirstPactStandingCourtRound(progress);
    const formerRound=expectedFirstPactUnbrokenRound(progress);
    const [tab,setMode]=useState<'standing'|'exhibition'|'replay'|'weekly'|'chronicle'>('standing');
    const mode=tab==='chronicle'&&!formerRound?'replay':tab;
    const ask = usePanelConfirm(!busy && (mode === 'chronicle' ? progress.replays.run : mode === 'exhibition' && run?.runId));
    const [ordered,setOrdered]=useState<string[]|null>(null),[outgoing,out]=useState(''),[incoming,take]=useState('');
    const [week]=useState(()=>weeklySitting(Date.now()));
    const wonThisWeek=j.weekly?.week===week.week?j.weekly:undefined;
    const [hardId,hard]=useState(JOURNEY_REPLAYS[0]);
    const courtParty=courtPartyKeys(j);
    const practice=!!j.lobbyReturn && j.veteran && !j.closed;
    const breedingParents=useBreedingParentIds(mode==='chronicle'?character:undefined);
    const options = mode === 'chronicle'
        ? activeCarriedPets(character).filter(p => isPetAvailableForColosseum(p,breedingParents)).map(courtPet)
        : mode === 'exhibition' ? (run?.status === 'drafting' ? run.pool : run?.team ?? []).map(courtPet)
        : courtParty.map(id => {
            const choice = choices.find(o => o.key === id);
            return { id, name: choice?.name ?? j.finalistNames?.[id] ?? 'Companion away', image: portrait(choice),
                level: practice ? 100 : j.members.find(p => p.key === id)?.level,
                style: choice?.battleStyle, unavailable: choice?.disabled };
        });
    const reasonFor = (id:string) => options.find(o => o.id === id)?.unavailable;
    const fields=ordered?.filter(key=>options.some(o=>o.id===key));
    function team(defaults:string[]){
        const chosen=fields??defaults;
        const blocked=chosen.filter(id=>reasonFor(id));
        return <fieldset className="journey-roster-picker" disabled={busy}><legend>Leads first, then reserves</legend>
            <div className="journey-options">{options.map(o => {
                const slot = chosen.indexOf(o.id);
                const placed = slot >= 0;
                return <button key={o.id} type="button" aria-pressed={placed}
                    disabled={!placed && (chosen.length >= 4 || !!o.unavailable)} title={o.unavailable}
                    onClick={()=>setOrdered(placed ? chosen.filter(k => k !== o.id) : [...chosen,o.id])}>
                    {o.image && <img src={o.image} width="44" height="44" alt=""/>}
                    <span><strong>{o.name}</strong>
                        <small>{[placed && (slot < 2 ? 'Lead ' + (slot+1) : 'Reserve ' + (slot-1)), o.level && 'Lv ' + o.level].filter(Boolean).join(' · ')}</small>
                        <small>{o.unavailable || o.style}</small>
                    </span>
                    <b className="pact-order-mark" aria-hidden="true">{placed ? slot + 1 : '+'}</b>
                </button>;
            })}</div>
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
        <nav aria-label="Tournament events">{([
            ['standing','Standing Court'], ['exhibition','Stable Exhibition'], ['replay','Keeper replays'], ['weekly','Weekly sitting'], ['chronicle','Unfinished Court run'],
        ] as const).map(([id,label]) => (id !== 'chronicle' || formerRound) && <button key={id}
            aria-pressed={mode===id} onClick={()=>{if(mode!==id){setMode(id);setOrdered(null);}}}>{label}</button>)}</nav>
        {practice&&(mode==='standing'||mode==='replay'||mode==='weekly')&&<p>The registrar lends you four level-100 companions with their Growth Points assigned. They stay at the stable when you return to the road.</p>}
        {mode==='chronicle'&&formerRound&&progress.replays.run&&<>
            <h3>{formerRound.opponent} · round {progress.replays.run.round+1} of {FIRST_PACT_UNBROKEN_ROUNDS.length}</h3>
            <p>Your {progress.replays.run.hard?'Hard ':''}Unbroken run is still open. Choose four carried companions to continue. A loss ends this run.</p>
            {team(defaults)}
            {options.length<4&&<p>Return four available companions to your carried roster to enter.</p>}
            <button disabled={busy||selection.length!==4} onClick={()=>void fight(formerRound.id,selection,'chronicle')}>Resume Court round</button>
            <button type="button" disabled={busy} onClick={async () => {
                if (await ask('Giving up ends this Unbroken run. You will lose its progress.', {
                    title: 'Give up this run?', cancelLabel: 'Keep run', confirmLabel: 'Give up run',
                })) void manage('replay-unbroken-abandon');
            }}>Give up this run</button>
        </>}
        {mode==='standing'&&standing&&<><h3>Sitting {progress.standingCourt.round+1} of {FIRST_PACT_STANDING_COURT_LENGTH} · {standing.opponent}</h3>
            <p>Choose the order your companions will enter. A loss sends you back to the first sitting.</p>
            {team(defaults)}<button disabled={busy||!courtReady} onClick={()=>void fight(standing.id,selection)}>Enter the sitting</button></>}
        {mode==='exhibition'&&<>
            {(!run||run.status==='won'||run.status==='lost')&&<><p>{run?'Your last run ended after '+run.round+' victories.':'Draft four of the stable’s six rentals. After a win, you may take one companion from the opposing stable.'}</p>
                <button disabled={busy} onClick={()=>{clearDraft();void manage('exhibition-start');}}>Start a draft</button></>}
            {run?.status==='drafting'&&<>
                <div className="journey-party-confirm">
                    <span role="status">{selection.length} of 4 selected</span>
                    <button disabled={busy||selection.length!==4} onClick={()=>void manage('exhibition-draft',{runId:run.runId,petIds:selection})}>Seal these four rentals</button>
                </div>
                {team([])}
            </>}
            {run?.status==='active'&&<><h3>Exhibition round {run.round+1} of {run.length}</h3>
                {team(defaults)}
                {run.offered&&<fieldset disabled={busy}><legend>Trade one companion</legend>
                    <label>Return <select data-gamepad-horizontal-select="true" value={returning} onChange={e=>out(e.target.value)}><option value="">Choose your rental</option>{run.team.map(p=><option key={p.id} value={p.id}>{p.name} · {fightingStyle(p)}</option>)}</select></label>
                    <label>Recruit <select data-gamepad-horizontal-select="true" value={recruiting} onChange={e=>take(e.target.value)}><option value="">Choose an opponent</option>{run.offered.map(p=><option key={p.id} value={p.id}>{p.name} · {fightingStyle(p)}</option>)}</select></label>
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
                <button type="button" disabled={busy} onClick={async () => {
                    if (await ask('Giving up ends this Exhibition. You will lose your rentals and its progress.', {
                        title: 'Give up this run?', cancelLabel: 'Keep run', confirmLabel: 'Give up run',
                    }) && await manage('exhibition-abandon',{runId:run.runId})) clearDraft();
                }}>Give up this run</button>
            </>}
        </>}
        {mode==='weekly'&&<><h3>{journeyEncounter(week.encounter)?.name} · {week.element} week</h3>
            <p>Every traveler faces the same level-100 {week.element} team until {new Date(week.endsAt).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})}. You can sit as often as you like, and your best result stays in the book.</p>
            <p>{wonThisWeek?'Won this week · '+wonThisWeek.rounds+' rounds · '+wonThisWeek.fallen+' fallen':'Not won yet this week'} · {j.weekly?.weeks??0} weeks won</p>
            {team(defaults)}
            <button disabled={busy||!courtReady} onClick={()=>void fight(week.encounter,selection,'weekly')}>Enter the weekly sitting</button></>}
        {mode==='replay'&&<><h3>Keepers and the Avatar</h3><p>Hard opponents field level-100 teams. In Unbroken, one defeat resets the seven-battle sequence.</p>
            <p>Unbroken · Difficulty {(j.unbrokenClears??0)+1} · {j.unbrokenClears??0} clears. Each complete run adds 5% of the original opponent stats to the next challenge.</p>
            {team(defaults)}<label>Hard opponent <select data-gamepad-horizontal-select="true" value={hardId} onChange={e=>hard(e.target.value)}>{JOURNEY_REPLAYS.map(id=><option key={id} value={id}>{journeyEncounter(id)?.name}{j.hardWins?.includes(id)?' · cleared':''}</option>)}</select></label>
            <button disabled={busy||!courtReady} onClick={()=>void fight(hardId,selection,'hard')}>Begin Hard replay</button>
            <button disabled={busy||!courtReady} onClick={()=>void fight(JOURNEY_REPLAYS[j.unbrokenRound??0],selection,'unbroken')}>Unbroken · round {(j.unbrokenRound??0)+1} of 7</button>
            <CourtRecords journey={j}/></>}
    </div>;
}
