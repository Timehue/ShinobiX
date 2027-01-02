import { useEffect, useState } from 'react';
import { merchantClock, merchantPaidText } from '../lib/use-merchant-run';
import { messengerEnding, useSealedMessenger } from '../lib/use-sealed-messenger';
import { messengerClueText } from '../../../shared/sealed-messenger';
import { MissionArt } from './MissionArt';

/** "sector 7", "sectors 7 and 12", "sectors 7, 12 and 39". */
function sectorList(sectors: number[]): string {
    const unique = [...new Set(sectors)];
    if (unique.length === 1) return `sector ${unique[0]}`;
    return `sectors ${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
}

/**
 * The Mission Hall's line on the sealed messenger: where the couriers are,
 * whose side you are on, what to do next, and what it pays. Between
 * events, how the last one ended.
 */
export function SealedMessengerCard({ playerName }: { playerName: string }) {
    const { run, at } = useSealedMessenger(playerName);
    const [clock, setClock] = useState(() => Date.now());
    const live = run?.status === 'muster' || run?.status === 'running';
    useEffect(() => {
        if (!live) return;
        const timer = window.setInterval(() => setClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [live]);
    if (!run) return null;
    if (!live) {
        // A finished event is shown only to those who had a part in it.
        if (run.status === 'stopped' || !run.side || (!run.paid && run.me.vote === null && run.me.wins < 1)) return null;
        return <div className="mh-fetch-card" data-messenger-card={run.side} data-messenger-status={run.status}>
            <MissionArt name="sealed-messenger" />
            <div className="mh-fetch-info">
                <strong>The sealed message</strong>
                <span className="mh-fetch-meta">{messengerEnding(run, run.paid ? merchantPaidText(run.paid) : '')}</span>
            </div>
        </div>;
    }
    const muster = run.status === 'muster';
    const walking = run.couriers.filter((courier) => courier.status === 'walking');
    const left = (ms: number) => merchantClock(ms - (clock - at));
    const stake = run.stake ? merchantPaidText(run.stake, 'resources') : '';
    const bonus = run.stake?.bonus ? merchantPaidText(run.stake.bonus) : '';
    const real = run.couriers.find((courier) => courier.real === true && courier.status === 'walking');
    return <div className="mh-fetch-card" data-messenger-card={run.side ?? 'none'} data-messenger-status={run.status}>
        <MissionArt name="sealed-messenger" />
        <div className="mh-fetch-info">
            <strong>{muster ? 'Three couriers are mustering' : 'A sealed message is on the road'}</strong>
            <span className="mh-fetch-meta">{muster
                ? `They stand at the gate of ${run.defendVillage} in sector ${run.gate} and leave in ${left(run.musterInMs)}.`
                : `${walking.length} of 3 couriers are still on the road, in ${sectorList(walking.map((courier) => courier.sector))}. They are bound for the relay post in sector ${run.relay}.`}</span>
        </div>
        <span className="hint" data-messenger-brief>{run.side === 'defend'
            ? muster
                ? `Only one courier will carry the real message. Go to the gate, vote for the one who should carry it, and sign on as an escort. Raiders can see how many escorts each courier has. When the message arrives you are paid ${stake}.`
                : `${real ? `The ${real.name.toLowerCase()} carries the real message and is in sector ${real.sector}. ` : ''}Escort a courier to defend it. When the real message reaches sector ${run.relay} you are paid ${stake}.`
            : run.side === 'raid'
                ? muster
                    ? `Only one courier carries the real message of ${run.defendVillage}. You may waylay two of the three once they leave. An informant will wait in sector ${run.informantSector} with a mark of the real satchel.`
                    : `Only one courier carries the real message. The informant in sector ${run.informantSector} knows a mark of its satchel. You may waylay ${run.me.waylaysLeft} more ${run.me.waylaysLeft === 1 ? 'courier' : 'couriers'}. Each fight won pays ${stake}, and catching the real courier pays ${bonus} more.`
                : `${run.defendVillage} is sending this message and ${run.raidVillage} is trying to stop it. Your village has no part in this event.`}</span>
        {run.side === 'raid' && run.me.clues.length > 0 && <span className="hint" data-messenger-clues>The informant told you that {run.me.clues.map(messengerClueText).join(' and ')}.</span>}
    </div>;
}
