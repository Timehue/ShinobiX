import { JOURNEY_ROADS, journeyHasSeal, type JourneyProgress } from '../../../../shared/first-pact-journey';

// Each keeper stamps the travel book with a local landmark.
const impressions = new URL('./journey-insignia.svg?no-inline', import.meta.url).href;

export function ShrineImprints({ journey }: { journey: JourneyProgress }) {
    return <div className="pact-shrines" role="group" aria-label="Shrine seals">
        {JOURNEY_ROADS.map((road, i) => {
            const won = journeyHasSeal(journey, i);
            const label = road.town + (won ? ' · Seal earned' : ' · No seal yet');
            return <svg key={road.id} data-earned={won || undefined} aria-label={label} role="img"
                width="48" height="48" viewBox="0 0 52 52" fill="none" stroke="currentColor"
                strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
                <title>{label}</title>
                <circle cx="26" cy="26" r="23" strokeWidth="3" strokeDasharray="41 1 13 1 20 2 65 1"/>
                <use href={impressions + '#' + road.id}/>
            </svg>;
        })}
    </div>;
}

export function PactStamp() {
    return <svg className="pact-stamp" width="42" height="42" viewBox="0 0 48 48" aria-hidden="true" fill="currentColor">
        <use href={impressions + '#seal'}/>
    </svg>;
}
