import { useState } from 'react';
import { HABITATS, wildlifeObserver } from '../../../../shared/first-pact-wildlife';
import type { JourneyChoice, JourneyProgress } from '../../../../shared/first-pact-journey';
import { journeyArea } from '../../../../shared/first-pact-journey-world';

export function HabitatPainting({district,alt=''}:{district:string;alt?:string}){
    return <img src={'/scenes/first-pact/habitats/'+district+'.webp'} width="623" height="414" alt={alt} loading="lazy"/>;
}

export function FenWildlifeJournal({journey,choices}:{journey:JourneyProgress;choices:JourneyChoice[]}) {
    const [page,turn]=useState<string>();
    const habitat=page && HABITATS[page];
    const observer=habitat && wildlifeObserver(journey,habitat.area,choices);
    return <details className="journey-directions">
        <summary>Show Fen your wildlife journal</summary>
        <p>Fen wipes his hands on his trousers. “Can I see what you found up there?”</p>
        <div className="journey-options" role="group" aria-label="Choose a page">{Object.entries(HABITATS).map(([id,h])=>
            <button key={id} type="button" aria-pressed={id===page} onClick={()=>turn(id)}>{journeyArea(h.area)!.name}</button>)}</div>
        {page && habitat && <figure className="journey-home-visit" aria-live="polite">
            <HabitatPainting district={page} alt={habitat.partner}/>
            <figcaption><strong>{habitat.partner}{observer && ' · Spotted with '+observer}</strong><p>{habitat.journalReply}</p></figcaption>
        </figure>}
    </details>;
}

export function JourneyHabitatVisit({district, greeting, traveling, open=false}:{
    district:string; greeting:string; traveling:boolean;
    /** The traveler already asked to watch, so the painting is there from the start. */
    open?:boolean;
}) {
    const [watching,setWatching]=useState(open);
    const habitat=HABITATS[district];
    const showAnimal=traveling || watching;
    return <figure className="journey-home-visit">
        {/* Asked for straight away, so the welcome comes with the painting instead of being skipped. */}
        {open && !traveling && <p>{greeting}</p>}
        {showAnimal && <HabitatPainting district={district}/>}
        <figcaption aria-live="polite">{showAnimal?habitat.returningPartner:greeting}</figcaption>
        {!showAnimal && <button type="button" onClick={()=>setWatching(true)}>Watch the {habitat.partner}</button>}
    </figure>;
}
