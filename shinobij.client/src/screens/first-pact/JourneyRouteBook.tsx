import { useState } from 'react';
import { HABITATS, hasCompleteWildlifeJournal, wildlifeObserver } from '../../../../shared/first-pact-wildlife';
import { JOURNEY_PARTY_SIZE, JOURNEY_ROADS, journeyHasSeal, keeperMemory, resolveJourneyParty, type JourneyChoice, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { currentDestination, localDirections, openItinerary, townErrandLead, wildlifeTrail, type AtlasMark } from './journey-directions';
import { PET_SCENIC_PORTRAITS } from '../../lib/pet-portrait-assets.generated';
import { JourneyFieldNotes } from './JourneyFieldNotes';
import { JourneyRequests } from './JourneyRequests';
import { HabitatPainting } from './JourneyHabitatVisit';
import { ShrineImprints } from './JourneyInsignia';
import { JourneyBattleGrowth } from './JourneyTrainingRecord';

type ErrandProps = {
    lead: NonNullable<ReturnType<typeof townErrandLead>>;
    marked?: AtlasMark;
    markPlace: (area?:string,site?:string)=>void;
};

export function JourneyErrandLead({lead, marked, markPlace}: ErrandProps) {
    const following = marked?.errandTown === lead.town;
    return <>
        <p>{lead.step === 0 ? '“'+lead.invitation+'”' : lead.stop.directions}</p>
        <button type="button" aria-pressed={following} onClick={()=>following ? markPlace() : markPlace(lead.town,'errand')}>
            {following ? 'Stop following this errand' : 'Follow this errand on the atlas'}
        </button>
    </>;
}

const partyPlace=(i:number)=>i<2?'Lead '+(i+1):'Reserve '+(i-1);

export function JourneyPartnerOffer({district,journey,choices,marked,markPlace,takeAlong,busy}:{
    district:string;journey:JourneyProgress;choices:JourneyChoice[];marked?:AtlasMark;markPlace:ErrandProps['markPlace'];
    takeAlong?:(restingKey?:string)=>void;busy?:boolean
}){
    const [resting,setResting]=useState('');
    const habitat=HABITATS[district], key='loan:habitat-'+district, traveling=journey.party.includes(key);
    const partner=choices.find(option=>option.key===key);
    const bowls=journeyArea(district+'-rest')!;
    const markedBowls=marked?.area.id===bowls.id && marked.site?.id==='bowls';
    const canAdd=takeAlong&&partner&&!traveling&&typeof resolveJourneyParty([...journey.party,key],choices)!=='string';
    const seats=takeAlong&&partner&&!traveling?journey.party.flatMap((keyOut,i)=>{
        const party=journey.party.map(k=>k===keyOut?key:k);
        if(typeof resolveJourneyParty(party,choices)==='string')return [];
        const name=choices.find(c=>c.key===keyOut)?.name??'Unavailable companion';
        const level=journey.members.find(m=>m.key===keyOut)?.level??1;
        return [{key:keyOut,label:partyPlace(i)+' · '+name+' · Lv '+level}];
    }):[];
    return <>
        {takeAlong&&partner?<p>{canAdd||seats.length?'Take it with you now, or meet it later at '+bowls.name+'.':'You can meet it at '+bowls.name+'.'}</p>:<>
            <p><strong>{habitat.partner}</strong> · {traveling?'Traveling with you.':'Waiting at the bowls. Choose who travels next at '+bowls.name+'.'}</p>
            {partner&&<small>{partner.battleStyle} · Journey Lv {journey.members.find(member=>member.key===key)?.level??1}</small>}
        </>}
        {canAdd&&<button type="button" disabled={busy} onClick={()=>takeAlong?.()}>
            Add the {habitat.partner} to {partyPlace(journey.party.length)}
        </button>}
        {seats.length>0&&<details className="journey-directions"><summary>Travel with the {habitat.partner}</summary>
            <label>Who will rest at the bowls? <select value={resting} disabled={busy} onChange={e=>setResting(e.target.value)}>
                <option value="">Choose a companion</option>
                {seats.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}
            </select></label>
            <p>Your resting companion keeps its levels and learned arts.</p>
            <button disabled={busy||!seats.some(s=>s.key===resting)} onClick={()=>takeAlong?.(resting)}>Bring the {habitat.partner}</button>
        </details>}
        {habitat.visitingPartner&&choices.some(c=>c.key===habitat.visitingPartner?.key)&&
            <p>Take both rabbits to the Ropewalk or Signal Notch for a practice bout together.</p>}
        {!traveling && partner && <button type="button" aria-pressed={markedBowls}
            onClick={()=>markedBowls?markPlace():markPlace(bowls.id,'bowls')}>{markedBowls?'Remove bowls mark':'Mark the bowls at '+bowls.name}</button>}
    </>;
}

export function JourneyPartnerAtBowls({district,journey,choices,order,setOrder,busy}:{
    district:string;journey:JourneyProgress;choices:JourneyChoice[];order:string[];setOrder:(keys:string[])=>void;busy:boolean
}){
    const key='loan:habitat-'+district;
    const partner=choices.find(option=>option.key===key&&!option.disabled);
    if(!partner||journey.party.includes(key))return null;
    const index=order.indexOf(key);
    const level=(k:string)=>journey.members.find(member=>member.key===k)?.level??1;
    return <fieldset className="journey-arriving-partner" disabled={busy}>
        <legend>{partner.name} at the bowls</legend>
        <img src={PET_SCENIC_PORTRAITS[partner.species]||partner.image} alt=""/>
        <p>{HABITATS[district].atBowls}<br/><small>{partner.battleStyle} · Journey Lv {level(key)}</small></p>
        {index>=0?<p role="status">Ready in {partyPlace(index)}. Confirm companions to travel together.</p>
            :order.length<JOURNEY_PARTY_SIZE?<button onClick={()=>setOrder([...order,key])}>Add to {partyPlace(order.length)}</button>
            :<><p>Who will sit this trip out?</p><div className="journey-options">{order.map((previous,i)=>{
                const next=order.map((k,slot)=>slot===i?key:k);
                if(typeof resolveJourneyParty(next,choices)==='string')return null;
                const old=choices.find(option=>option.key===previous);
                return <button key={previous} aria-label={'Take '+(old?.name??'unavailable companion')+'’s place in '+partyPlace(i)} onClick={()=>setOrder(next)}><strong>{old?.name??'Unavailable companion'}</strong>
                    <small>{partyPlace(i)} · {old?.battleStyle} · Lv {level(previous)}</small></button>;
            })}</div></>}
    </fieldset>;
}

export function JourneyDirections({ journey, destination, siteId }: { journey: JourneyProgress; destination: string; siteId?: string }) {
    const [reading,setReading]=useState(false);
    const legs = openItinerary(journey, destination);
    if (!legs) return null;
    const target = journeyArea(destination)!;
    const local = target.sites.find(site => site.id === siteId);
    return <details className="journey-directions" onToggle={event=>setReading(event.currentTarget.open)}>
        <summary>Directions from {journeyArea(journey.position.area)!.name}</summary>
        {legs.length > 0 ? <>
            <ol aria-label="Open crossings">{legs.map(({from,exit},index)=><li key={from.id}>
                {index>0 && <span>{from.name} · </span>}<strong>{exit.name}</strong>
                {index===0 && reading && <p>{localDirections(journey,exit)}</p>}
            </li>)}</ol>
            {local && <p>{target.name} · <strong>{local.name}</strong></p>}
        </> : local
            ? <p><strong>{local.name}</strong>{reading && <><br/>{localDirections(journey,local)}</>}</p>
            : <p>You are in {target.name}.</p>}
    </details>;
}

type BookProps={journey:JourneyProgress; choices:JourneyChoice[]; marked?:AtlasMark; markPlace:ErrandProps['markPlace']};

function WildlifeBook({journey,choices,marked,markPlace}:BookProps){
    const [selected,choose]=useState(()=>JOURNEY_ROADS[
        marked?.site?.kind==='animal'?marked.area.district:journeyArea(journey.position.area)!.district
    ]?.id);
    const found=JOURNEY_ROADS.filter(r=>journey.wildlife?.[r.id+'-road'] || journey.wildlife?.[HABITATS[r.id].area]);
    const road=found.find(r=>r.id===selected)??found[0];
    if(!road)return null;
    const observer=(area:string)=>wildlifeObserver(journey,area,choices)??'Your companion';
    const habitat=HABITATS[road.id],home=journeyArea(habitat.area)!;
    const roadside=journey.wildlife?.[road.id+'-road'], local=journey.wildlife?.[home.id];
    const illustrated=roadside&&local;
    const trail=wildlifeTrail(journey,road.id),following=marked?.wildlife===road.id;
    const roadId=road.id+'-road',roadMarked=marked?.area.id===roadId && marked.site?.kind==='animal';
    const resident=home.sites.find(s=>s.id===habitat.resident)!;
    const friend=journey.habitatFriends?.[road.id];
    const visitor=choices.find(option=>option.key===friend?.key && !option.disabled);
    return <details className="journey-directions">
        <summary>Wildlife journal · {Object.keys(journey.wildlife!).length}/12 sightings</summary>
        {found.length>1&&<label className="journey-page-picker">Habitat page <select value={road.id} onChange={e=>choose(e.target.value)}>
            {found.map(r=><option key={r.id} value={r.id}>{r.road} · {HABITATS[r.id].species}</option>)}
        </select></label>}
        <div className="journey-field-note" key={road.id}>
            <header className={illustrated?'journey-habitat-plate':'journey-wildlife-heading'}>
                {illustrated?<HabitatPainting district={road.id}/>:<img src={PET_SCENIC_PORTRAITS[habitat.template]} width="60" height="60" alt="" loading="lazy"/>}
                <strong>{habitat.species}</strong>
            </header>
            {roadside&&<><small>{road.road} · {observer(roadId)}</small><p>{habitat.trail}</p></>}
            {local&&<><small>{home.name} · {observer(home.id)}</small><p>{habitat.sighting}</p></>}
            {trail ? <>
                {local&&<p>Meet the {habitat.species} at {home.name} for a friendly bout.</p>}
                <button type="button" aria-pressed={following} onClick={()=>following?markPlace():markPlace(home.id,'wildlife')}>
                    {following?'Stop following':'Follow the '+habitat.species.toLowerCase()+' on the atlas'}
                </button>
                <JourneyDirections journey={journey} destination={trail.area.id} siteId={trail.site.id}/>
            </> : journey.cleared.includes(road.id+'-habitat')&&<><JourneyPartnerOffer district={road.id} journey={journey} choices={choices} marked={marked} markPlace={markPlace}/>
                    {friend && <p>{friend.name} won the first friendly bout.</p>}
                    <p>Visit the {resident.name.toLowerCase()} at {home.name}{visitor?' with '+visitor.name+' or the '+habitat.partner: ' with a companion'}.</p>
                    <JourneyDirections journey={journey} destination={home.id} siteId={resident.id}/></>}
            {local&&!roadside&&<details className="journey-directions">
                <summary>Another sighting on {road.road}</summary>
                <p>{habitat.fromHabitat}</p>
                <button type="button" aria-pressed={roadMarked} onClick={()=>roadMarked?markPlace():markPlace(roadId,'wildlife')}>
                    {roadMarked?'Remove roadside mark':'Mark the roadside sighting'}</button>
            </details>}
        </div>
        {hasCompleteWildlifeJournal(journey)&&<div className="journey-field-note">
            <strong>Show Fen what you found</strong><p>Bring the journal down to the slipway at Home Bank. Fen can read it with you there.</p>
            <button type="button" onClick={()=>markPlace('home-bank','fen')}>Mark Fen on the atlas</button>
        </div>}
    </details>;
}

export function JourneyRouteBook({journey,choices,marked,markPlace,unfoldNotes}:BookProps & {unfoldNotes:()=>void}) {
    const goal = currentDestination(journey);
    const restored = JOURNEY_ROADS.filter((_, i) => journeyHasSeal(journey, i));
    const area = journeyArea(journey.position.area)!;
    const markedGoal = marked?.area.id === goal.area && marked.site?.id === goal.site && !marked.animal;
    const last = journey.lastWild;
    // Everyone who fought is on the page. Older results name one companion.
    const trained = (last?.team ?? (last ? [last] : [])).flatMap(row => row.gain ? [{ ...row, ...row.gain, gain: row.gain }] : []);
    const chapter = JOURNEY_ROADS[area.district]?.id;
    const plate = ['home','bank'].includes(area.kind) ? 'slipway-dawn' : (chapter || 'avatar') + '-challenge';
    return <>
        <header className="pact-journal-stamps">
            <strong>Shrine seals · {restored.length} / {JOURNEY_ROADS.length}</strong>
            <ShrineImprints journey={journey}/>
        </header>
        <section className="journey-book-entry pact-objective" aria-label="Current objective">
            <div className="pact-objective-heading" style={{backgroundImage:
                'linear-gradient(90deg,#1a120dee,#1b120e80 52%,transparent),url("/scenes/story/first-pact-'+plate+'-v1.webp")'}}>
                <small>{area.name}</small>
                <h3>{goal.title}</h3>
            </div>
            <p>{goal.action}</p>
            {(goal.site || goal.area !== area.id) && <button type="button" className="pact-objective-mark" onClick={() => markedGoal ? markPlace() : markPlace(goal.area,goal.site)}>
                {markedGoal ? 'Clear destination' : 'Mark destination'}
            </button>}
            <JourneyDirections journey={journey} destination={goal.area} siteId={goal.site}/>
        </section>
        {trained.length > 0 && <details className="journey-directions pact-last-bout">
            <summary>Last wild encounter · {trained.length > 1 ? trained.length + ' companions' : trained[0].name} +{trained.reduce((sum, row) => sum + row.gained, 0).toLocaleString('en-US')} XP</summary>
            <JourneyBattleGrowth levels={trained} experience={trained.map(row => row.gain)}
                choices={choices} portrait={choice=>choice && PET_SCENIC_PORTRAITS[choice.species]}/>
        </details>}
        {marked && <section className="journey-book-entry" aria-label="Atlas mark">
            <small><span className="journey-mark-key" aria-hidden="true">◇</span> Marked on your atlas{marked.site||marked.animal?' · '+marked.area.name:''}</small><h3>{marked.animal?.name??marked.site?.name??marked.area.name}</h3>
            {openItinerary(journey,marked.area.id) ? <JourneyDirections journey={journey} destination={marked.area.id} siteId={marked.site?.id}/>
                : <p>There is no open crossing from here.</p>}
            <button type="button" onClick={()=>markPlace()}>Remove atlas mark</button>
        </section>}
        {(journey.seenJobs.length > 0 || Object.keys(journey.townErrands ?? {}).length > 0) &&
            <section aria-label="People on the road"><h3>People on the road</h3>
                {JOURNEY_ROADS.map((road, district) => {
                    const town=road.id+'-town';
                    if(journey.seenJobs.includes(town))return <details className="journey-directions" key={town}>
                        <summary>{road.returnSite} · Complete</summary><p>{road.returnLine}</p>
                    </details>;
                    const lead=townErrandLead(journey,district);
                    return lead && lead.step>0 && <div className="journey-field-note" key={town}>
                        <strong>{road.returnSite}</strong>
                        <JourneyErrandLead lead={lead} marked={marked} markPlace={markPlace}/>
                        <JourneyDirections journey={journey} destination={lead.area.id} siteId={lead.site.id}/>
                    </div>;
                })}
            </section>}
        <JourneyRequests journey={journey} marked={marked} markPlace={markPlace}/>
        {restored.length > 0 && <details className="journey-directions journey-town-records">
            <summary>Restored towns · {restored.length}/6</summary>
            {restored.map(road => {
                const memory=keeperMemory(journey,road.id+'-keeper');
                const lead=townErrandLead(journey,JOURNEY_ROADS.indexOf(road));
                return <div key={road.id} className="journey-field-note"><strong>{road.town}</strong><p>{road.restoredStreet}</p>
                    {memory&&<p>{memory.line}</p>}
                    {lead?.step===0&&<details className="journey-directions">
                        <summary>{road.id==='skyweir'?'Adra':road.witness} · {road.returnSite}</summary>
                        <JourneyErrandLead lead={lead} marked={marked} markPlace={markPlace}/>
                        <JourneyDirections journey={journey} destination={lead.area.id} siteId={lead.site.id}/>
                    </details>}</div>;
            })}
        </details>}
        <WildlifeBook journey={journey} choices={choices} marked={marked} markPlace={markPlace}/>
        {Object.keys(journey.passages??{}).length>0&&<details className="journey-directions">
            <summary>Paths your companions opened</summary>
            {(['moth-orchard','tile-yard'] as const).map(id=>{
                const area=journeyArea(id)!,exit=area.sites.find(s=>s.workSide)!;
                const helper=journey.passages?.[exit.passage!];
                return helper&&<div key={id} className="journey-field-note"><strong>{area.name} ↔ {journeyArea(exit.target!.area)!.name}</strong>
                    <p>{helper.name} {id==='moth-orchard'?'held the loop on the pear gate.':'helped lower the last load of tiles.'}</p>
                    <JourneyDirections journey={journey} destination={id} siteId={exit.id}/></div>;
            })}
        </details>}
        <JourneyFieldNotes journey={journey} unfold={unfoldNotes} marked={marked} markPlace={markPlace}/>
        {!journey.notes.length && <p className="pact-note-hint">Look for one field note on each road. Visit it again after earning the local seal.</p>}
    </>;
}
