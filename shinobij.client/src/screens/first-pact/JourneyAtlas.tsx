import { useState } from 'react';
import { JOURNEY_ROADS, journeyHasSeal, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { courierStops, journeyArea, journeyAreas } from '../../../../shared/first-pact-journey-world';
import historicalAtlas from '../../assets/first-pact/journey/atlas.webp';
import presentAtlas from '../../assets/Maps/world_map-v2.webp';
import { JourneyDirections } from './JourneyRouteBook';
import { openItinerary, type AtlasMark } from './journey-directions';

// The first track sails out from Lowbank. The walking road begins at the opposite landing.
const tracks = [
    'M288 335 Q257 366 209 398',
    'M209 398 Q169 346 180 311 T154 245 Q178 218 235 174',
    'M235 174 Q318 175 356 218 T540 255',
    'M540 255 Q503 232 477 212 T527 146',
    'M527 146 Q624 197 671 254 T736 329 Q791 363 853 426',
    'M853 426 Q857 377 821 334 T773 260 Q773 207 805 146',
    'M805 146 Q735 199 716 249 T650 310 Q601 348 582 384 T459 485',
];
const places = [...JOURNEY_ROADS.map(r=>({name:r.town, pin:r.pin, region:r.region})),
    {name:'Tournament City',pin:[459,485],region:'Central basin'}];

type AtlasProps = { journey:JourneyProgress; marked?:AtlasMark; mark:(id?:string)=>void; courier?:(town:string)=>void; busy?:boolean };
function DistrictWalks({journey,district,marked,mark}:AtlasProps & {district:number}){
    const open=Array.from(journeyAreas()).filter(a=>a.district===district&&openItinerary(journey,a.id));
    const town=open.find(a=>a.kind==='town'||a.kind==='city');
    const [choice,choose]=useState(marked?.area.id);
    const destination=open.find(a=>a.id===choice)??town??open[0];
    if(!destination)return null;
    return <>
        {open.length>1&&<label>Walking destination <select value={destination.id} onChange={e=>choose(e.target.value)}>
            {open.map(a=><option key={a.id} value={a.id}>{a.name}{journey.position.area===a.id?' · here':''}</option>)}
        </select></label>}
        <button type="button" aria-pressed={marked?.area.id===destination.id}
            onClick={()=>mark(marked?.area.id===destination.id?undefined:destination.id)}>
            {marked?.area.id===destination.id?'Remove atlas mark':'Mark this place'}
        </button>
        <JourneyDirections journey={journey} destination={destination.id} siteId={marked?.area.id===destination.id?marked.site?.id:undefined}/>
    </>;
}

export function JourneyAtlas({ journey, marked, mark, courier, busy }: AtlasProps) {
    const here=journeyArea(journey.position.area)!, current=here.district;
    const stops=courierStops(journey);
    const markedPlace=marked?.area, markedLabel=marked?.animal?.name??marked?.site?.name??markedPlace?.name;
    const [selected,select]=useState(markedPlace?.district??current),[present,setPresent]=useState(false);
    const region=places[selected], road=JOURNEY_ROADS[selected];
    const passed=(i:number)=>journeyHasSeal(journey,i);
    const reached=(i:number)=>i===0||passed(i-1);
    return <>
        <h2>Atlas of the Sunken Court</h2>
        <div className="journey-atlas-controls" role="group" aria-label="Atlas period">
            <button aria-pressed={!present} onClick={()=>setPresent(false)}>First Pact era</button>
            <button aria-pressed={present} onClick={()=>setPresent(true)}>Present day</button>
        </div>
        <div className="journey-atlas-layout"><figure className="journey-atlas-plate"><div className="journey-atlas-map">
            <img src={present?presentAtlas:historicalAtlas} alt={present?'The same coast and mountain ridges in the present day':'Painted map of the sheltered harbor, wooded heights, northern cone, snow ridge and central basin'}/>
            <svg viewBox="0 0 1000 560" preserveAspectRatio="none" aria-hidden="true">
                {tracks.map((d,i)=><path key={d} d={d} className={i===0?(passed(0)?'ferry':'closed'):reached(i)?'open':'closed'}/>)}
                {passed(2)&&<path className="shortcut" d="M540 255 Q479 303 405 291 T288 335"/>}
                {passed(4)&&<path className="ferry" d="M853 426 Q906 489 960 554 M30 554 Q65 469 135 439 T288 335"/>}
            </svg>
            {places.map((p,i)=>{
                const pinned=!present&&markedPlace?.district===i;
                const label=p.name+(current===i?', your district':'')+(pinned?', marked place '+markedLabel:'');
                return <button key={p.name} className={'journey-pin'+(current===i?' here':'')} aria-label={label} title={label}
                    data-marked={pinned||undefined} aria-pressed={selected===i} onClick={()=>select(i)}
                    style={{left:p.pin[0]/10+'%',top:p.pin[1]/5.6+'%'}}><span aria-hidden="true" className={i===6?'court':''}/></button>;
            })}
        </div><figcaption><span>You are in {journeyArea(journey.position.area)!.name}</span>
            {!present&&markedPlace&&<span><span className="journey-mark-key" aria-hidden="true">◇</span> Marked · {markedLabel}</span>}</figcaption></figure>
        <div className="journey-atlas-notes">
        <label>Inspect a district <select value={selected} onChange={e=>select(Number(e.target.value))}>
            {places.map((p,i)=><option key={p.name} value={i}>{p.name}{current===i?' · here':''}</option>)}
        </select></label>
        <h3>{region.name} · {region.region}</h3>
        {selected===6&&journey.finalists?.length && <p>Cedar House is at the east end of the market lane. The keeper opens it to tournament winners. One wild pet visits each day.</p>}
        <p>{road ? passed(selected)?road.after:reached(selected)?road.before:'Beyond the next crossing.' :
            reached(6)?'The stable yard opens onto the tournament rail. The medic waits on the west side of the green.':'The tournament roof rises above the central basin.'}</p>
        {road&&reached(selected)&&<p>{road.road} · Healer house · {road.keeper}’s shrine</p>}
        {courier&&stops.length>1&&(()=>{
            const stop=stops.find(a=>a.district===selected);
            if(here.kind!=='rest')return <p>Couriers carry travelers between healer houses. Ask at any healer house you have reached.</p>;
            if(!stop||stop.id===here.id)return <p>The courier leaves from this healer house. Pick another town you have reached.</p>;
            return <button type="button" disabled={busy} onClick={()=>courier(stop.id)}>Ride with the courier to {places[selected].name}</button>;
        })()}
        {!present && (reached(selected)||selected===current) && <DistrictWalks key={selected} journey={journey} district={selected} marked={marked} mark={mark}/>}
        </div></div>
    </>;
}
