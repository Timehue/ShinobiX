import { useEffect, useState, type ReactNode } from 'react';
import { JOURNEY_ROADS, keeperMemory, type JourneyChoice, type JourneyCompanionRecord, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { hasJourneyCompanions } from '../../lib/first-pact-api';
import { petGrowthPointsEarned } from '../../lib/pet-balance';

function roadMemories(j:JourneyProgress,key:string) {
    const lines:string[]=[];
    for(const road of JOURNEY_ROADS){
        const habitat=HABITATS[road.id];
        const memory=keeperMemory(j,road.id+'-keeper');
        if(memory?.petId===key)lines.push(road.town+' · '+memory.line);
        for(const id of [road.id+'-road',habitat.area]){
            if(j.wildlife?.[id]===key)lines.push(journeyArea(id)!.name+' · '+(id===habitat.area?habitat.habitatMemory:habitat.roadMemory));
        }
        if(j.habitatFriends?.[road.id]?.key===key)lines.push('Won the friendly bout with the '+habitat.partner+'.');
        if(key==='loan:habitat-'+road.id&&j.cleared.includes(road.id+'-habitat'))lines.push(journeyArea(habitat.area)!.name+' · You met after a friendly bout.');
    }
    if(j.passages?.['pear-gate']?.key===key)lines.push('Held the loop while you opened the pear gate.');
    if(j.passages?.['tile-hoist']?.key===key)lines.push('Held the brake while you lowered the tiles.');
    return lines;
}

type Props={
    journey:JourneyProgress; choices:JourneyChoice[];
    portrait:(choice:JourneyChoice|undefined)=>string|undefined;
    load:()=>Promise<JourneyCompanionRecord[]>;
    children?:ReactNode;
    busy:boolean; swap:(first:string,second:string)=>Promise<boolean>;
};
export function JourneyCompanions(props:Props) {
    if(!props.journey.party.length)return <p>Visit the bowls to choose companions for the road.</p>;
    // Keep the traveler selected when swapping places. A changed roster needs
    // its own records, selection and pending swap confirmation.
    return <CompanionProfiles key={JSON.stringify([...props.journey.party].sort())} {...props}/>;
}

function CompanionProfiles({journey,choices,portrait,load,busy,swap,children}:Props) {
    const [key,select]=useState(journey.party[0]);
    const [records,setRecords]=useState<JourneyCompanionRecord[]>();
    const [error,setError]=useState(''),[attempt,retry]=useState(0);
    const [changing,setChanging]=useState(false),[receipt,setReceipt]=useState('');
    useEffect(()=>{
        let current=true;
        load().then(rows=>{
            if(!current)return;
            if(!hasJourneyCompanions(rows))throw new Error('Incomplete companion records.');
            setRecords(rows);
            setError('');
        }).catch(()=>{
            if(current)setError('Couldn’t load your companions’ battle records.');
        });
        return ()=>{current=false;};
    },[load,attempt]);
    const option=(id:string)=>choices.find(o=>o.key===id);
    const name=(id:string)=>records?.find(r=>r.key===id)?.name??option(id)?.name??journey.finalistNames?.[id]??'Companion away';
    const record=records?.find(r=>r.key===key),member=journey.members.find(m=>m.key===key);
    const image=portrait(option(key)),memories=roadMemories(journey,key);
    const slot=(id:string)=>{
        const index=journey.party.indexOf(id);
        return index<2?'Lead '+(index+1):'Reserve '+(index-1);
    };
    const points=petGrowthPointsEarned(record?.level??member?.level??1)-Object.values(member?.allocation??{}).reduce((n,v)=>n+v,0);
    return <>
        <h2>Your companions</h2>
        {children}
        <div className="journey-companion-picker" role="group" aria-label="Traveling companions">
            {journey.party.map(id=>{
                const thumbnail=portrait(option(id));
                return <button key={id} type="button" disabled={busy} aria-pressed={id===key} onClick={()=>{select(id);setChanging(false);setReceipt('');}}>
                    {thumbnail&&<img src={thumbnail} alt="" width="32" height="32"/>}<span>{name(id)}</span>
                </button>;
            })}
        </div>
        <section aria-label={name(key)} className="journey-companion-profile" key={key}>
            <header>{image&&<img src={image} alt="" width="112" height="112"/>}<div>
                <small>{key.startsWith('owned:')?'Owned companion':key.startsWith('loan:habitat-')?'Met on the road':'Stable loan'}</small>
                <h3>{name(key)}</h3><p>Journey Lv {record?.level??member?.level??1}</p>
                {record&&<p className="journey-companion-role">{record.element} · {record.role}</p>}
            </div></header>
            {journey.party.length>1&&!journey.lobbyReturn&&option(key)&&!option(key)?.disabled&&<div className="journey-field-order">
                <button type="button" aria-expanded={changing} disabled={busy} onClick={()=>{setChanging(!changing);setReceipt('');}}>
                    {slot(key)} · Switch places</button>
                {changing&&<fieldset className="journey-options" disabled={busy}><legend>Swap {name(key)} with</legend>
                    {journey.party.filter(id=>id!==key).map(id=><button key={id} disabled={!option(id)||!!option(id)?.disabled}
                        onClick={async()=>{
                            const destination=slot(id);
                            if(await swap(key,id)){setChanging(false);setReceipt(name(key)+' is now '+destination+'.');}
                        }}><strong>{name(id)}</strong><small>{slot(id)} · Journey Lv {journey.members.find(m=>m.key===id)?.level??1}</small></button>)}
                </fieldset>}
                {receipt&&<p role="status">{receipt}</p>}
            </div>}
            {error?<div role="alert">{error} <button onClick={()=>{setError('');retry(n=>n+1);}}>Try again</button></div>
                :!records?<p role="status">Reading battle records…</p>
                :!record?<p>{option(key)?.disabled??'This companion is away. Visit the bowls to change your party.'}</p>
                :<>
                    <div className="journey-companion-numbers"><dl className="journey-companion-stats">{([['HP',record.hp],['Attack',record.attack],['Defense',record.defense],['Speed',record.speed]] as const)
                        .map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                    {points>0&&<p>{points} Growth {points===1?'Point':'Points'} to spend at a refuge.</p>}</div>
                    <div className="journey-companion-arts"><h4>Learned arts</h4>
                    {record.arts.map(art=><details className="journey-directions" key={art.name}>
                        <summary>{art.name}{art.mastery?' · Mastered':art.signature?' · Signature':''}</summary><p>{art.effect}</p>
                    </details>)}
                    {record.next&&<p><strong>At Lv {record.next.level}</strong> · {record.next.mastery?'Master ':'Learn '}{record.next.name}</p>}</div>
                </>}
            {memories.length>0&&<div className="journey-companion-memories"><h4>On the road together</h4><ul>{memories.map(line=><li key={line}>{line}</li>)}</ul></div>}
        </section>
    </>;
}
