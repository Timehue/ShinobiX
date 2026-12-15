import type { CoastRunBriefing } from '../../../../shared/coast-run-brief';
import type { CoastExpeditionRunView } from '../../lib/coast-expedition-api';
import { CoastGateBanner } from './CoastLaunch';

const endings = {
    lost: ['Party defeated', 'The fight was lost. Unbanked Spoils were left behind.'],
    expired: ['The tide turned', 'Time ran out before you could finish. Unbanked Spoils were lost.'],
    forfeit: ['You turned back', 'You left the grounds and gave up the remaining Spoils.'],
} as const;

export function CoastReturn({ run, def, leave }: {
    run: CoastExpeditionRunView; def?: CoastRunBriefing; leave: () => void;
}) {
    const won = run.end === 'banked';
    const loss = run.end && run.end !== 'banked' ? endings[run.end] : null;
    const heading = won ? run.trial ? 'Trial complete' : run.cleared ? 'Champion defeated' : 'Spoils banked'
        : run.end === 'lost' && run.members.length === 1 ? 'Defeat' : loss?.[0] ?? 'Journey ended';
    const elapsed = Math.max(0, Math.round(((run.endedAt ?? run.now) - run.startedAt) / 1000));
    return <div className="coast-site-body cr-depart cr-home expedition-ui">
        <CoastGateBanner expedition={run.expedition}>
            <small>{run.name} · Infamy {run.infamy}</small>
            <h3>{heading}</h3>
            {run.routeName && <p>{run.routeName}</p>}
        </CoastGateBanner>
        <section className="expedition-menu">
            <div className="cr-odds">
                <div>Fights won<strong>{run.beaten}</strong></div>
                <div>Time taken<strong>{Math.floor(elapsed / 60)}m {elapsed % 60}s</strong></div>
                <div>{run.trial ? 'Members' : 'Banked'}<strong>{run.trial ? run.members.length : won ? run.spoils : 0}</strong></div>
            </div>
            {loss && <p className="cr-loss">{loss[1]}</p>}
            {won && !run.paid && <p role="status">The keeper is recording your result. Return to the gate to check your reward.</p>}
            {won && run.paid && (run.trial ? <p>You defeated {def?.champion ?? 'the master'}. <strong>{def?.title ?? 'Your title'}</strong> is in your title list.</p>
                : <p className="cr-paid">You received <strong>{run.paid.tideCoins.toLocaleString()} Tide Coins</strong>{run.paid.standing > 0 && <> and <strong>{run.paid.standing.toLocaleString()} standing</strong></>}.</p>)}
            {run.trial && !won && <p>Trials can be retried immediately.</p>}
            {!!run.boons.length && <p>Shrine {run.boons.length === 1 ? 'Blessing' : 'Blessings'} · {run.boons.map(choice => choice.name).join(', ')}</p>}
            {!!run.prep.length && <p>Supplies · {run.prep.join(', ')}</p>}
            {run.freight && <p>Freight · {run.freight.by} {run.freight.paid != null ? 'received ' + run.freight.paid.toLocaleString() + ' Tide Coins.'
                : run.freight.result === 'seized' ? 'lost the load to the Watch.' : run.freight.result === 'delivered' ? 'delivered the load.' : 'returned without the load.'}</p>}
            {run.members.length > 1 && <p className="hint">Party · {run.members.map(member => member.displayName).join(', ')}</p>}
            <button type="button" className="cr-start" onClick={leave}>Return to gate</button>
        </section>
    </div>;
}
