import { FRONTIER_REQUESTS } from '../../../../shared/first-pact-frontier';
import type { JourneyProgress } from '../../../../shared/first-pact-journey';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { activeRequests, requestReward } from '../../../../shared/first-pact-requests';
import { openItinerary, type AtlasMark } from './journey-directions';
import { JourneyDirections } from './JourneyRouteBook';

type Props = { journey: JourneyProgress; marked?: AtlasMark; markPlace: (area?: string, site?: string) => void };

/** The journal's list of requests taken on the frontier, each with where its next step is. */
export function JourneyRequests({ journey, marked, markPlace }: Props) {
    const open = activeRequests(journey), done = journey.frontier?.done ?? [], keepsakes = journey.frontier?.keepsakes ?? [];
    if (!open.length && !done.length) return null;
    const heading = (hand?: boolean) => hand ? 'The Severed Hand' : 'Requests';
    return <section aria-label="Requests"><h3>Requests · {done.length} finished</h3>
        {open.map(({ request, step }) => {
            // A win is on record the moment it happens, so a request never waits on one here.
            const place = step && journeyArea(step.at[0]);
            const pinned = !!step && marked?.area.id === step.at[0] && marked.site?.id === step.at[1];
            return <div key={request.id} className="journey-field-note">
                <strong>{request.name}</strong>
                <small>{heading(request.hand)}{place ? ' · ' + place.name : ''} · {requestReward(request)}</small>
                {step && <p>{step.hint}</p>}
                {step && place && <>
                    <button type="button" aria-pressed={pinned} onClick={() => pinned ? markPlace() : markPlace(step.at[0], step.at[1])}>
                        {pinned ? 'Remove atlas mark' : 'Mark on the map'}
                    </button>
                    {openItinerary(journey, place.id) && <JourneyDirections journey={journey} destination={place.id} siteId={step.at[1]}/>}
                </>}
            </div>;
        })}
        {done.length > 0 && <details className="journey-directions">
            <summary>Finished · {done.length}{keepsakes.length ? ' · ' + keepsakes.length + (keepsakes.length > 1 ? ' keepsakes' : ' keepsake') : ''}</summary>
            {done.map(id => {
                const request = FRONTIER_REQUESTS.get(id);
                return request && <div key={id} className="journey-field-note"><strong>{request.name}</strong><p>{request.thanks}</p></div>;
            })}
            {keepsakes.length > 0 && <p>Kept: {keepsakes.join(', ')}.</p>}
        </details>}
    </section>;
}
