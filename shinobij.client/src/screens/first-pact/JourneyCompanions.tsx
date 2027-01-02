import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { JOURNEY_PARTY_SIZE, JOURNEY_ROADS, earnedJourneyLevel, journeyBond, keeperMemory, type JourneyChoice, type JourneyCompanionRecord, type JourneyProgress, type JourneyMember } from '../../../../shared/first-pact-journey';
import { journeyLevelXp, journeyMemberXp, journeyTrainingLimit, journeyNextXp } from '../../../../shared/first-pact-experience';
import { journeyHealthShare, journeyStartingHp } from '../../../../shared/first-pact-health';
import { SHOWDOWN_ELEMENT_BEATS } from '../../../../shared/pet-showdown-contract';

import { JourneyExperienceBar, WildTrainingPreview } from './JourneyExperience';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { hasJourneyCompanions } from '../../lib/first-pact-api';
import { healthNote, hurtPercent } from './journey-health';
import { journeyPointsLeft, trainingTrail } from './journey-training-plan';
import { PetModelBoundary } from '../../components/PetModelBoundary';
import { PET_SCENIC_PORTRAITS } from '../../lib/pet-portrait-assets.generated';
import type { Pet } from '../../types/pet';
import { journeyPetArt } from './journey-follower';

const CompanionStage = lazy(() => import('./JourneyCompanionStage'));

function InspectCompanion({ identity, image }: { identity: ReturnType<typeof journeyPetArt>; image?: string }) {
    const [opened, setOpened] = useState(false);
    const [failed, setFailed] = useState(false);
    const fail = useCallback(() => setFailed(true), []);
    return <div className={opened && !failed ? "pact-inspect pact-inspect-open" : "pact-inspect"}>
        {opened && !failed ? <PetModelBoundary onFail={fail}>
            <Suspense fallback={<p role="status">Loading companion…</p>}>
                <CompanionStage identity={identity} portrait={image} fail={fail}/>
            </Suspense>
        </PetModelBoundary> : <figure className="pact-portrait">
            {image && <img src={image} alt="" width="376" height="376"/>}
        </figure>}
        {failed ? <p role="status">The 3D view is unavailable on this device.</p> :
            <button type="button" className="pact-view" aria-expanded={opened} onClick={() => setOpened(!opened)}>
                <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                    <path d="m3 7 9-5 9 5v10l-9 5-9-5zm0 0 9 5 9-5m-9 5v10"/>
                </svg>{opened ? 'Close 3D view' : 'View in 3D'}
            </button>}
    </div>;
}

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

/** The Pet Yard charges the same. The server sets the price. */
const RENAME_SHARDS = 10;
const talentNotes:Record<string,string>={
    Aggressive:'Stronger attacks',Loyal:'Faster signature charge',Swift:'Higher speed',
    Guardian:'Stronger guard',Lucky:'Better damage rolls',Battleborn:'Starts with signature charge',
    Fateweaver:'Stronger attacks and faster charge',Hollowborn:'Recovers HP on hits',Boonbringer:'Stronger partner synergy',
};
type Props={
    equip?:(key:string,useGear:boolean,useTrait:boolean)=>Promise<JourneyProgress|null>;
    journey:JourneyProgress; choices:JourneyChoice[]; pets?:readonly Pet[];
    /** Carried and stored travelers, for the artwork. Only a carried companion can be renamed. */
    art?:readonly Pet[];
    portrait:(choice:JourneyChoice|undefined)=>string|undefined;
    load:()=>Promise<JourneyCompanionRecord[]>;
    children?:ReactNode;
    busy:boolean; swap:(first:string,second:string)=>Promise<boolean>;
    recruit: (key:string,restingKey?:string)=>Promise<boolean>;
    train: (area:string, site:string, trainee:string)=>void;
    arrange?:(key:string,order:string[])=>Promise<JourneyProgress|null>;
    favorite?:(key:string)=>Promise<JourneyProgress|null>;
    rename?:{shards:number;busy:boolean;error:string;save:(pet:Pet,name:string)=>Promise<boolean>};
};

/** The four slots at the top of the battle menu. Choosing an art that is already placed trades the two. */
function BattleSet({ arts, busy, save }: { arts: string[]; busy: boolean; save: (order: string[]) => void }) {
    if (arts.length < 2) return null;
    return <details className="journey-directions"><summary>Battle set</summary>
        <p>These arts open the battle menu. Everything else stays available below them.</p>
        <div className="pact-set">{arts.slice(0, 4).map((name, slot) => <label key={slot}>Slot {slot + 1}
            <select data-gamepad-horizontal-select="true" disabled={busy} value={name} onChange={event => {
                const next = [...arts], from = next.indexOf(event.target.value);
                [next[slot], next[from]] = [next[from], next[slot]];
                save(next.slice(0, 4));
            }}>{arts.map(art => <option key={art}>{art}</option>)}</select>
        </label>)}</div>
    </details>;
}

function RenameCompanion({ pet, rename, done }: { pet: Pet; rename: NonNullable<Props['rename']>; done: () => void }) {
    const [name, setName] = useState(pet.nickname ?? '');
    const next = name.trim();
    return <details className="journey-directions pact-rename"><summary>Rename</summary>
        <label>New name<input type="text" maxLength={24} value={name} onChange={event => setName(event.target.value)}/></label>
        <p>A new name costs {RENAME_SHARDS} Fate Shards. You have {rename.shards.toLocaleString('en-US')}.</p>
        <button type="button" disabled={rename.busy || !next || next === pet.nickname || rename.shards < RENAME_SHARDS}
            onClick={async () => { if (await rename.save(pet, next)) done(); }}>Rename for {RENAME_SHARDS} Fate Shards</button>
        {rename.error && <p role="alert">{rename.error}</p>}
    </details>;
}

function TrainingTip({ journey, member, element, limit, train }: Pick<Props,'journey'|'train'> & {
    member: JourneyMember; element?: string; limit: number;
}) {
    const [open,setOpen] = useState(false);
    const needed = journeyNextXp(member.level) - journeyMemberXp(member);
    const trail = open && trainingTrail(journey, member, limit, element);
    return <details className="journey-directions pact-lesson" onToggle={event=>setOpen(event.currentTarget.open)}>
        <summary>Training · {needed.toLocaleString('en-US')} XP to Lv {member.level + 1}</summary>
        <p>The whole party earns XP on your first win. Switch in for a bonus. Beat a road handler again to help new companions catch up.</p>
        {trail ? <>
            <div className="pact-quarry">
                <img src={PET_SCENIC_PORTRAITS[trail.animal.template] || '/ui/icon-96/petTamer.webp'} alt="" width="48" height="48"/>
                <strong>{trail.animal.name}<small>{trail.area.name}</small></strong>
            </div>
            <WildTrainingPreview forecast={trail.forecast} element={element} opponent={trail.opponent}/>
            <button type="button" onClick={()=>train(trail.area.id, 'tracks-'+trail.slot+'-'+trail.animal.template, member.key)}>
                Track {trail.animal.name}
            </button>
        </> : <p>Visit a road with fresh tracks to train in the wild.</p>}
    </details>;
}

export function JourneyCompanions(props:Props) {
    if(!props.journey.party.length)return <p>Visit the bowls to choose companions for the road.</p>;
    // Welcoming a newcomer keeps this sheet open on them, so the roster is not used as a key.
    return <CompanionProfiles {...props}/>;
}

function CompanionProfiles({journey,choices,pets,art=pets,portrait,load,busy,swap,recruit,train,children,arrange,equip,favorite,rename}:Props) {
    const [placing, setPlacing] = useState(false);
    const [recruited, setRecruited] = useState('');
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
    },[load,attempt,recruited]);
    const option=(id:string)=>choices.find(o=>o.key===id);
    const name=(id:string)=>records?.find(r=>r.key===id)?.name??option(id)?.name??journey.finalistNames?.[id]??'Companion away';
    const record=records?.find(r=>r.key===key),member=journey.members.find(m=>m.key===key);
    const priority=journey.artOrder?.[key]??[];
    const gearOn=!!(record?.gear&&member?.useGear),traitOn=!!(record?.talent&&member?.useTrait);
    async function changeKit(gear:boolean,trait:boolean){
        if(await equip?.(key,gear,trait))retry(n=>n+1);
    }
    const rank=(name:string)=>priority.includes(name)?priority.indexOf(name):priority.length;
    const owned=pets?.find(p=>'owned:'+p.id===key), kept=!!journey.camp?.favorites?.includes(key);
    const selected=option(key),image=portrait(selected),memories=roadMemories(journey,key);
    const slot=(id:string)=>{
        const index=journey.party.indexOf(id);
        return index<2?'Lead '+(index+1):'Reserve '+(index-1);
    };
    const points = journeyPointsLeft(member);
    const bond = member && journeyBond(member);
    const level = record?.level ?? member?.level ?? 1;
    const limit = journeyTrainingLimit(earnedJourneyLevel(journey), !!journey.finalists);
    const available = option(journey.lastWild?.recruit ?? '');
    const full = journey.party.length >= JOURNEY_PARTY_SIZE;
    async function welcome(newcomer:JourneyChoice, restingKey?:string) {
        if (await recruit(newcomer.key, restingKey)) {
            setPlacing(false);
            setChanging(false);
            select(newcomer.key);
            setRecruited(newcomer.key);
            setReceipt(newcomer.name + ' joined your party.');
        }
    }
    const element = record && ['Fire','Earth','Wind','Water','Lightning'].find(id=>id.toLowerCase()===record.element.toLowerCase());
    const weakTo = element && Object.keys(SHOWDOWN_ELEMENT_BEATS).find(id=>SHOWDOWN_ELEMENT_BEATS[id]===element);
    const untilNext = record?.next && journeyLevelXp(record.next.level) - journeyLevelXp(level) - (member ? journeyMemberXp(member) : 0);
    return <>
        <h2>Your companions</h2>
        {available && !available.disabled && !journey.party.includes(available.key) && !journey.lobbyReturn && <aside className="pact-invite">
            <img src={portrait(available)} width="46" height="46" alt=""/>
            <strong>{available.name} · Lv {journey.members.find(m=>m.key===available.key)?.level ?? 1}<small>Ready to join your party</small></strong>
            <button type="button" disabled={busy} aria-expanded={full ? placing : undefined}
                onClick={()=>full ? setPlacing(!placing) : void welcome(available)}>
                {full ? 'Switch into party' : 'Add to party'}
            </button>
            {placing && <fieldset disabled={busy} className="journey-options">
                <legend>Who should rest at the bowls?</legend>
                {journey.party.map(id=><button type="button" key={id} onClick={()=>void welcome(available,id)}>
                    {name(id)}<small>{slot(id)}</small>
                </button>)}
            </fieldset>}
        </aside>}
        <div className="journey-companion-picker" role="group" aria-label="Traveling companions">
            {journey.party.map(id=>{
                const thumbnail=portrait(option(id));
                const level=journey.members.find(member=>member.key===id)?.level??1;
                const health=healthNote(hurtPercent(journey,id)),position=slot(id)+' · Lv '+level;
                return <button key={id} type="button" disabled={busy} aria-pressed={id===key} data-pact-start={id===key||undefined}
                    aria-label={name(id)+health} aria-description={position} onClick={()=>{select(id);setChanging(false);setReceipt('');}}>
                    {thumbnail&&<img src={thumbnail} alt="" width="52" height="52"/>}<span>{name(id)}<small>{position}{health.replace('% ', '%\u00a0')}</small></span>
                </button>;
            })}
        </div>
        <section aria-label={name(key)} className="journey-companion-profile" key={key}>
            <div className="pact-companion-art">
                {selected && <InspectCompanion identity={journeyPetArt(selected,art)} image={image}/>}
                {journey.party.length>1&&!journey.lobbyReturn&&selected&&!selected?.disabled&&<div className="journey-field-order">
                    {journey.party[0]!==key && !option(journey.party[0])?.disabled && option(journey.party[0]) &&
                        <button type="button" disabled={busy} onClick={async()=>{
                            if(await swap(key,journey.party[0])){setChanging(false);setReceipt(name(key)+' now leads on the road.');}
                        }}>Make lead</button>}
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
            </div>
            <div className="pact-companion-notes">
                <header>
                    <small>{selected?.stored?'From your Sanctuary':key.startsWith('owned:')?'Owned companion':key.startsWith('loan:habitat-')?'Met on the road':'Stable loan'}</small>
                    <h3>{name(key)}</h3>
                    <strong><span>Journey </span>Lv {level}</strong>
                    {record && <p className="journey-companion-role">
                        {element && <img src={'/ui/icon-96/element'+element+'.webp'} width="24" height="24" alt=""/>}
                        {record.element} · {record.role}
                    </p>}
                </header>
                {favorite && selected && <button type="button" className="pact-keep" disabled={busy} aria-pressed={kept} onClick={()=>void favorite(key)}>
                    {kept?'Favorite':'Mark as favorite'}</button>}
                {owned && rename && <RenameCompanion key={owned.id+(owned.nickname??'')} pet={owned} rename={rename} done={()=>retry(n=>n+1)}/>}
                <JourneyExperienceBar level={level} xp={member ? journeyMemberXp(member) : 0} limit={limit}/>
                {member && bond && <p><strong>Bond · {bond.title}</strong>
                    {bond.bonus > 0 && <> · +{bond.bonus}% participation XP</>}
                    {bond.next > 0 && <small> · Win {bond.next - (member.roadWins ?? 0)} more with {name(key)} on the field to deepen your bond.</small>}
                </p>}
                {level>=limit && level<99 && <small>Win the next story battle to raise the training limit.</small>}
            {error?<div role="alert">{error} <button onClick={()=>{setError('');retry(n=>n+1);}}>Try again</button></div>
                :!records?<p role="status">Reading battle records…</p>
                :!record?<p>{option(key)?.disabled??'This companion is away. Visit the bowls to change your party.'}</p>
                :<>
                    <dl className="journey-companion-stats">
                        {([['HP',hurtPercent(journey,key)===undefined?record.hp:journeyStartingHp(journeyHealthShare(journey,key),record.hp)+' / '+record.hp,'healer'],['Attack',record.attack,'attack'],
                            ['Defense',record.defense,'guard'],['Speed',record.speed,'speed']] as const)
                            .map(([label,value,icon])=><div key={label}>
                                <dt><img src={'/ui/icon-96/'+icon+'.webp'} width="22" height="22" alt=""/>{label}</dt>
                                <dd data-hurt={typeof value==='string'||undefined}>{value}</dd>
                            </div>)}
                    </dl>
                    {hurtPercent(journey,key)!==undefined&&<p>A bed restores everyone. A trail meal restores the companion who eats it.</p>}
                    {points>0&&<p className="pact-points"><strong>{points} Growth {points===1?'Point':'Points'}</strong> to spend at a refuge.</p>}
                    {member && level<limit && !journey.lobbyReturn &&
                        <TrainingTip key={key} journey={journey} member={member} element={element} limit={limit} train={train}/>}
                    {equip && selected?.owned && <details className="journey-directions">
                        <summary>Road equipment · {Number(gearOn)+Number(traitOn)} active</summary>
                        <p>Use your companion’s own gear and talent for the journey. Friendly spars and Keeper replays use the standard kit.</p>
                        <div className="pact-lines">
                            {record.gear?<button disabled={busy} aria-pressed={gearOn} onClick={()=>void changeKit(!gearOn,traitOn)}>
                                {gearOn?'Remove':'Use'} {record.gear}<small>{record.gearEffect}</small></button>:
                                <p>{selected.stored?'Bring this companion back to your carried roster to equip arena gear.':'Equip arena gear at the Pet Yard through Camp.'}</p>}
                            {record.talent && <button disabled={busy} aria-pressed={traitOn} onClick={()=>void changeKit(gearOn,!traitOn)}>
                                {traitOn?'Disable':'Use'} {record.talent}<small>{talentNotes[record.talent]}</small></button>}
                        </div>
                    </details>}
                    <div className="journey-companion-arts"><h4>Learned arts</h4>
                    {priority.length>0 && arrange && <button disabled={busy} onClick={()=>void arrange(key,[])}>Restore battle order</button>}
                    {arrange && <BattleSet busy={busy} save={order=>void arrange(key,order)}
                        arts={record.arts.filter(a=>!a.signature).map(a=>a.name).sort((a,b)=>rank(a)-rank(b))}/>}
                    {[...record.arts].sort((a,b)=>rank(a.name)-rank(b.name)).map(art=><details className="journey-directions" key={art.name}>
                        <summary>{art.name}{art.mastery?' · Mastered':art.signature?' · Signature':''}</summary><p>{art.effect}</p>
                        {!art.signature && arrange && <button type="button" disabled={busy||priority[0]===art.name}
                            onClick={()=>void arrange(key,[art.name,...priority.filter(n=>n!==art.name)])}>
                            {priority[0]===art.name?'First in battle menu':'Move to front in battle'}</button>}
                    </details>)}
                    {record.next&&<details className="pact-next-art">
                        <summary>At Lv {record.next.level} · {record.next.mastery?'Master ':'Learn '}{record.next.name}</summary>
                        <p>{record.next.effect}</p>
                        {untilNext && untilNext>0 && <p>{untilNext.toLocaleString('en-US')} XP to go.
                            {record.next.level>limit && ' Win story battles to raise the training limit.'}</p>}
                    </details>}</div>
                    {element && weakTo && <details className="journey-directions pact-matchups">
                        <summary>{element} matchups</summary>
                        <p><img src={'/ui/icon-96/element'+SHOWDOWN_ELEMENT_BEATS[element]+'.webp'} width="22" height="22" alt=""/>
                            {element} attacks hit {SHOWDOWN_ELEMENT_BEATS[element]} harder.</p>
                        <p><img src={'/ui/icon-96/element'+weakTo+'.webp'} width="22" height="22" alt=""/>
                            {weakTo} attacks deal more damage to {name(key)}.</p>
                    </details>}
                </>}
            </div>
            {memories.length>0&&<div className="journey-companion-memories"><h4>On the road together</h4><ul>{memories.map(line=><li key={line}>{line}</li>)}</ul></div>}
        </section>
        <footer className="pact-party-links">{children}</footer>
    </>;
}
