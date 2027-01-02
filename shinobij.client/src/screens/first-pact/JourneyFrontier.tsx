import { FRONTIER_ART } from '../../../../shared/first-pact-frontier';
import { frontierWayOpen, siteAvailable, type JourneySite } from '../../../../shared/first-pact-journey-world';
import { barterOffers, canBarter } from '../../../../shared/first-pact-barter';
import { campStock } from '../../../../shared/first-pact-camp';
import { supplyWords } from '../../../../shared/first-pact-records';
import type { JourneyProgress } from '../../../../shared/first-pact-journey';
import { requestReward, type FrontierTouch } from '../../../../shared/first-pact-requests';

type Props = {
    journey: JourneyProgress; site: JourneySite; touch?: FrontierTouch; arts: readonly string[]; busy: boolean;
    act: (action: string) => Promise<void>; shop: () => void;
    trade?: (offer: string) => Promise<unknown>;
    /** The traveler has just asked to trade, so the stock is laid out already. */
    trading?: boolean;
};

/** The buttons a frontier person, find or blocked way adds to the talk sheet. */
export function JourneyFrontierTalk({ journey, site, touch, arts, busy, act, shop, trade, trading }: Props) {
    const offers = trade && siteAvailable(site, journey) ? barterOffers(journey, journey.position.area, site.id) : [];
    const stock = offers.length ? campStock(journey.camp) : undefined;
    const obstacle = site.obstacle, shut = obstacle && !frontierWayOpen(site, journey);
    return <>
        {touch?.kind === 'offer' && <>
            <p className="journey-request-note" role="note"><small>Request · {touch.request.name} · {requestReward(touch.request)}</small></p>
            <button disabled={busy} onClick={() => void act('interact')}>{touch.action}</button>
        </>}
        {touch?.kind === 'step' && <>
            {touch.blocked && <p className="journey-lock-reason" role="note">{touch.blocked}</p>}
            <button disabled={busy || !!touch.blocked} onClick={() => void act('interact')}>{touch.action}</button>
        </>}
        {touch?.kind === 'find' && <button disabled={busy} onClick={() => void act('interact')}>{touch.action}</button>}
        {shut && obstacle && (arts.includes(obstacle.element)
            ? <button disabled={busy} onClick={() => void act('frontier-open')}>Use {FRONTIER_ART[obstacle.element]}</button>
            : <p className="journey-lock-reason" role="note">{obstacle.element === 'Earth' ? 'An' : 'A'} {obstacle.element} companion could clear this with {FRONTIER_ART[obstacle.element]}.</p>)}
        {site.stock && siteAvailable(site, journey) && <button onClick={shop}>Browse supplies</button>}
        {stock && <details className="journey-directions" open={trading}><summary>Trade camp supplies</summary>
            <p>You carry {supplyWords(stock) || 'no trail meals or paper charms'}. Cook and fold more at Camp.</p>
            <div className="pact-lines">{offers.map(offer => <button key={offer.id} type="button" disabled={busy || !canBarter(journey, offer)}
                onClick={() => void trade?.(offer.id)}>
                <span><strong>{'keepsake' in offer.get ? offer.get.keepsake : supplyWords(offer.get)}</strong><small>{offer.line}</small></span>
                <b>{supplyWords(offer.give)}</b>
            </button>)}</div>
        </details>}
    </>;
}
