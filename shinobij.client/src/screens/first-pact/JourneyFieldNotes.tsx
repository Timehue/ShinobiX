import { JOURNEY_ROADS, journeyHasSeal, journeyRoadNote, type JourneyProgress } from '../../../../shared/first-pact-journey';

import type { AtlasMark } from './journey-directions';

export function JourneyFieldNotes({journey, unfold, marked, markPlace}: {journey:JourneyProgress; unfold:()=>void; marked?:AtlasMark; markPlace:(area?:string,site?:string)=>void}) {
    const found=JOURNEY_ROADS.filter(road=>journey.notes.includes(road.id));
    return <section aria-label="Field notes">
        <h3>Field notes · {found.length}/{JOURNEY_ROADS.length}</h3>
        {found.length===JOURNEY_ROADS.length && <button onClick={unfold}>Unfold the illustrated route page</button>}
        {found.map(road=>{
            const record=journeyRoadNote(journey,road.id);
            const roadArea=road.id+'-road';
            const pinned=marked?.area.id===roadArea && marked.site?.id==='field-note';
            return <div key={road.id} className="journey-field-note">
                <strong>{road.fieldNote}</strong>
                {(record==='before'||record==='both')&&<><small>{road.road}</small><p>{road.fieldObservation}</p></>}
                {(record==='after'||record==='both')&&<><small>{road.road} · After the shrine</small><p>{road.returnObservation}</p></>}
                {road.id==='lanternwood'&&journey.sawKitchenWindow&&<>
                    <small>Wick Hollow</small>
                    <p>Siv’s brother waved from the kitchen window. Her blue door is beside the Wickbridge healer.</p>
                </>}
                {!record&&journeyHasSeal(journey,JOURNEY_ROADS.indexOf(road))&&<small>Look for the kitchen window from Lamp Walk.</small>}
                {journeyHasSeal(journey,JOURNEY_ROADS.indexOf(road))&&record==='before'&&
                    <><small>Walk back to {road.road} to see what changed.</small>
                        <button type="button" aria-pressed={pinned} onClick={()=>pinned?markPlace():markPlace(roadArea,'field-note')}>
                            {pinned?'Remove atlas mark':'Mark '+road.fieldNote+' on the map'}
                        </button></>}
            </div>;
        })}
    </section>;
}

export function JourneyFieldKeepsake({journey}: {journey:JourneyProgress}) {
    return <article className="journey-foldout">
        <header><small>Six field notes complete</small><h2>The six roads</h2></header>
        <ol>{JOURNEY_ROADS.map((road,i)=>{
            const record=journeyRoadNote(journey,road.id);
            const after=record==='after'||record==='both';
            const cave=road.id==='lanternwood'&&journey.sawKitchenWindow;
            const sketch=(returned:boolean)=><span className="journey-note-sketch" aria-hidden="true" data-return={returned||undefined}
                style={{backgroundPosition:(i%2*100)+'% '+Math.floor(i/2)*50+'%'}}/>;
            return <li key={road.id}>{sketch(after)}<div>
                <small>{record?road.road:'Wick Hollow'}</small><h3>{road.fieldNote}</h3>
                {record&&<p>{after?road.returnObservation:road.fieldObservation}</p>}
                {cave&&<p>Siv’s brother held the white bowl up to the window.</p>}
            </div>{record==='both'&&<details><summary>Earlier sketch</summary>{sketch(false)}<p>{road.fieldObservation}</p></details>}</li>;
        })}</ol>
    </article>;
}
