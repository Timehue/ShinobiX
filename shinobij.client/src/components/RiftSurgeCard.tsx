import { merchantWait } from '../lib/use-merchant-run';
import { surgeEndText, surgeMyPart, useRiftSurge } from '../lib/use-rift-surge';
import { MissionArt } from './MissionArt';

/** The Mission Hall's line on the rift surge: where the mouth is, how nearly shut, and this player's part. */
export function RiftSurgeCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { surge } = useRiftSurge(playerName);
    if (!surge) return null;
    if (surge.status !== 'open') {
        // A finished surge is shown only to those who had a part in it.
        if (!surge.me.rifts) return null;
        return <div className="mh-fetch-card" data-surge-card={surge.status}>
            <MissionArt name="rift-surge" />
            <div className="mh-fetch-info"><strong>Rift surge</strong><span className="mh-fetch-meta">{surgeEndText(surge)}</span></div>
            <span className="hint">{surgeMyPart(surge)}</span>
        </div>;
    }
    const best = surge.rifts[0];
    return <div className="mh-fetch-card" data-surge-card="open">
        <MissionArt name="rift-surge" />
        <div className="mh-fetch-info">
            <strong>Rift surge</strong>
            <span className="mh-fetch-meta">The Hollow Gate has broken through in sector {surge.sector}. The mouth stands open for another {merchantWait(surge.leftMs)}. Players of every village can close it.</span>
        </div>
        <div className="mh-fetch-progress-wrap">
            <div className="mh-fetch-progress-label"><span>The mouth is {surge.closed} of {surge.needed} closed</span></div>
            <div className="mission-progress"><span style={{ width: `${Math.round(100 * surge.closed / Math.max(1, surge.needed))}%` }} /></div>
        </div>
        <span className="hint">
            {best ? `Choose which rift to go down into. The hardest you can reach, ${best.bossName}, closes ${best.points}, and keeping its condition closes ${best.conditionPoints} more. A rift closed here starts no wait for the next one.` : 'Its rifts open to you at level 12.'}
        </span>
        {surge.me.rifts > 0 && <span className="hint">{surgeMyPart(surge)}</span>}
        <div className="mh-fetch-actions"><button type="button" onClick={onOpenMap}>Open the world map</button></div>
    </div>;
}
