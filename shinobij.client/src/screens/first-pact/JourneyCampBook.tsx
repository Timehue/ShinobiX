import { lazy, Suspense, useState } from 'react';
import { campCipher, campStock, earnedHonors, roadHonors } from '../../../../shared/first-pact-camp';
import { FIELD_ARTS, JOURNEY_ROADS, earnedJourneyLevel, type JourneyChoice, type JourneyProgress, type FieldElement } from '../../../../shared/first-pact-journey';
import { journeyTrainingLimit } from '../../../../shared/first-pact-experience';
import { healthNote, hurtPercent, mealNews } from './journey-health';
import { openItinerary } from './journey-directions';
import { CourtRecords } from './CourtRecords';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { playGameSfx } from '../../lib/game-audio';
import { setPetHomeTabHint, clearPetHomeTabHint } from '../../components/PetHomeTabs';
import './JourneyCampBook.css';

const Fishing=lazy(()=>import('../../components/KunaiFishing'));
type Props={
    journey:JourneyProgress; choices:JourneyChoice[]; busy:boolean;
    mark:(area:string,site?:string)=>void; close:()=>void;
    canVisitHouse?:boolean; visit?:(destination:'home'|'pets'|'sunscarFestival'|'villageHome')=>boolean;
    run:(body:Record<string,unknown>)=>Promise<JourneyProgress|null>;
};

export function JourneyCampBook({journey:j,choices,busy,mark,run,close,visit,canVisitHouse}:Props){
    const [answer,setAnswer]=useState<FieldElement[]>([]);
    const [notice,setNotice]=useState('');
    const [playing,play]=useState(false);
    const area=j.position.area,road=JOURNEY_ROADS.find(r=>r.id+'-road'===area);
    const camp=j.camp??{},stock=campStock(camp),cipher=campCipher(area);
    const honors=roadHonors(j),complete=honors.every(row=>row.count>=row.total);
    const limit=journeyTrainingLimit(earnedJourneyLevel(j),!!j.finalists);
    const cast=camp.catch;
    const ready=choices.filter(o=>!o.disabled && j.members.some(m=>m.key===o.key));
    const hurt=ready.filter(o=>j.party.includes(o.key)&&hurtPercent(j,o.key)!==undefined);
    async function submit(task:string,message:string,extra:Record<string,unknown>={}){
        setNotice('');
        const next=await run({task,...extra});
        if(!next){
            if(task==='haul')play(false);
            return;
        }
        if(task!=='cast')playGameSfx(task==='rub'||task==='display'?'chapter-seal':task==='fold'?'paper':'refuge-bowl');
        if(next.scene){close();return;}
        if(task==='cast')play(true);
        else if(task==='haul') {play(false);setNotice('Landed a '+next.camp?.fish?.[area]+'. The fire is ready.');}
        else setNotice(message);
    }
    return <section className="pact-camp">
        <header className="pact-heading"><span>{road?.road??'Six Shrines'}</span><h2>Road camp</h2></header>
        <div className="camp-ledger" role="group" aria-label="Camp supplies">
            <span>Fish <b>{stock.fish}</b></span><span>Rubbings <b>{stock.paper}</b></span>
            <span>Meals <b>{stock.meals}</b></span><span>Charms <b>{stock.charms}</b></span>
        </div>
        <p role="status">{notice}</p>
        {road && cipher ? <>
            <h3>At the water</h3>
            {camp.fish?.[area]?<p>Recorded here · {camp.fish[area]}</p>:playing && cast?
                <div onKeyDown={e=>{if(e.key!=='Escape')e.stopPropagation();}}>
                    <Suspense fallback={<p>Uncoiling the line…</p>}>
                        <Fishing key={cast.started} busy={busy} attempt={{id:'pact-'+cast.started,startedAt:cast.started,
                            hookAt:cast.seed,template:0,mode:'active',skillLevel:10,fishingShoal:'ranked'}}
                            resolve={({events})=>void submit('haul','',{seed:cast.seed,shots:events})}/>
                    </Suspense>
                    <button disabled={busy} onClick={()=>play(false)}>Put away the line</button>
                </div>:<><p>Three throws per cast. Keep one fish per road for the cooking fire.</p>
                    <button disabled={busy} onClick={()=>void submit('cast','')}>Cast the tether</button></>}
            <h3>Seal rubbing</h3>
            {camp.rubbings?.includes(area)?<p>Copied into your book.</p>:!j.notes.includes(road.id)?
                <button onClick={()=>mark(area,'field-note')}>Find the field note</button>:<>
                <p>Order the five arts from the center out. Each pair sits side by side.</p>
                <ul>{cipher.clues.map(line=><li key={line}>{line}</li>)}</ul>
                <div className="camp-glyphs">{(Object.keys(FIELD_ARTS) as FieldElement[]).map(e=>
                    <button key={e} disabled={busy||answer.includes(e)} onClick={()=>setAnswer([...answer,e])}>
                        {FIELD_ARTS[e][0]}<small>{e}</small></button>)}</div>
                <p aria-live="polite">{answer.map(e=>FIELD_ARTS[e][0]).join(' → ')||'Choose the first art.'}</p>
                <button disabled={busy||!answer.length} onClick={()=>setAnswer(answer.slice(0,-1))}>Undo</button>
                <button disabled={busy||answer.length!==5} onClick={()=>void submit('rub','Rubbing copied. Fold it into a training charm.',{answer})}>Press the paper</button>
            </>}
        </>:<p>Travel to a road to fish or copy a field note. Pick a destination below.</p>}
        <h3>Campfire</h3>
        <div className="pact-lines">
            <button disabled={busy||stock.fish<1} onClick={()=>void submit('cook','One grilled meal ready.')}>Grill a meal <small>1 fish</small></button>
            <button disabled={busy||stock.paper<1} onClick={()=>void submit('fold','One training charm ready.')}>Fold a training charm <small>1 rubbing</small></button>
        </div>
        <p>A meal restores a traveler’s health and gives half a level’s XP. Charms give a resting companion one level’s XP. Training stops at Lv {limit}.</p>
        {stock.meals<1&&hurt.length>0&&<p>Hurt travelers: {hurt.map(o=>o.name+' '+hurtPercent(j,o.key)+'% health').join(', ')}.</p>}
        {stock.charms>0&&!ready.some(o=>!j.party.includes(o.key))&&<p>Let a companion rest at the bowls to train them here.</p>}
        <div className="pact-lines">{ready.map(o=>{
            const member=j.members.find(m=>m.key===o.key)!;
            const active=j.party.includes(o.key),percent=active?hurtPercent(j,o.key):undefined;
            if(!(active?stock.meals:stock.charms))return null;
            return <button key={o.key} disabled={busy||member.level>=limit&&percent===undefined}
                onClick={()=>void submit(active?'feed':'teach',mealNews(o.name,percent!==undefined,member.level>=limit),{key:o.key})}>
                {active?'Feed':'Train'} {o.name}<small>Lv {member.level} · {member.xp??0}/{member.level*100} XP{healthNote(percent)}</small></button>;
        })}</div>
        {visit && <details className="pact-sightings">
            <summary>Home, Pet Yard, nursery &amp; trading</summary>
            <p>Your road position is saved. These services use your main roster. Companions in your Sanctuary can still travel with you. Breeding parents and listed pets may become unavailable for battle.</p>
            <div className="pact-lines">
                {([['breeding','Hatchery','Pair parents and tend eggs'],['sanctuary','Sanctuary','Store or withdraw pets'],['collection','Collection','Inspect your roster']] as const).map(([tab,label,help])=>
                    <button key={tab} disabled={busy||playing} onClick={()=>{
                        setPetHomeTabHint(tab);
                        if(!visit('home'))clearPetHomeTabHint();
                    }}>{label}<small>{help}</small></button>)}
                <button disabled={busy||playing} onClick={()=>visit('pets')}>Pet Yard<small>Train and equip</small></button>
                <button disabled={busy||playing||!canVisitHouse} onClick={()=>visit('villageHome')}>Village Home<small>{canVisitHouse?'Practice with a companion':'Return to your village first'}</small></button>
                <button disabled={busy||playing} onClick={()=>visit('sunscarFestival')}>Pet Exchange<small>Browse player listings in ryo</small></button>
            </div>
        </details>}
        <h3>Road ledger</h3>
        <div className="pact-lines">{JOURNEY_ROADS.map(r=>{
            const id=r.id+'-road';
            if(area!==id&&!openItinerary(j,id))return null;
            return <button key={id} onClick={()=>mark(id,'field-note')}><span>{r.road}
                <small>{camp.fish?.[id]??'No catch'} · {camp.rubbings?.includes(id)?'Copied':'Uncopied'}</small></span>Mark</button>;
        })}</div>
        <details className="pact-sightings">
            <summary>Friendly spars · {j.sparRecord?.win??0} wins</summary>
            <p>Meet a traveler on a road and choose Challenge companions. Friendly matches leave your Court run untouched.</p>
            {j.sparRecord && <>
                <p>{j.sparRecord.loss} losses · {j.sparRecord.draw} draws · Current streak {j.sparRecord.streak} · Best {j.sparRecord.best}</p>
                <ol>{j.sparRecord.recent.map((bout,i)=><li key={i}>{bout.rival} · {journeyArea(bout.area)?.name} · {bout.outcome}</li>)}</ol>
            </>}
        </details>
        <h3>{complete?'Keeper of the Six Roads':'Road honors'}</h3>
        <p>{complete?'Hang your final honor at the slipway house to see Fen again.':'Earn every mark to sign the book as Keeper of the Six Roads.'}</p>
        {earnedHonors(j).length>0 && (area==='home'?<div className="pact-lines">
            <p>Choose an honor for the cover of your travel book.</p>
            {earnedHonors(j).map(title=><button key={title} aria-pressed={camp.display===title} disabled={busy||camp.display===title}
                onClick={()=>void submit('display',title+' displayed.',{title})}>{title}</button>)}
        </div>:<button onClick={()=>mark('home')}>Mark the slipway house</button>)}
        {honors.map(h=><div key={h.name} className="camp-honor"><strong>{h.name}</strong>
            <progress aria-label={h.name} value={Math.min(h.total,h.count)} max={h.total}/>{Math.min(h.total,h.count)}/{h.total}</div>)}
        {!!j.finalists?.length && <><h3>First championship</h3>
            <p>{j.finalists.map(key=>j.finalistNames?.[key]??choices.find(o=>o.key===key)?.name??'Companion').join(' · ')}</p>
            <CourtRecords journey={j}/></>}
    </section>;
}
