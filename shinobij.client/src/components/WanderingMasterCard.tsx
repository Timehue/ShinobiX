import { merchantWait } from '../lib/use-merchant-run';
import { masterBegun, masterBoutText, useWanderingMaster } from '../lib/use-wandering-master';
import { MissionArt } from './MissionArt';

/**
 * The Mission Hall's line on the Wandering Master: who he is, where he stands,
 * when he moves on, and how this player's bout with him goes. Everything is
 * done with the man himself (components/SectorWanderingMaster.tsx).
 */
export function WanderingMasterCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { master } = useWanderingMaster(playerName);
    if (!master) return null;
    const { me } = master;
    if (master.status !== 'walking') {
        // One who has gone home is shown only to those who fought him.
        if (!masterBegun(me)) return null;
        return <div className="mh-fetch-card" data-master-card={master.status}>
            <MissionArt name="wandering-master" />
            <div className="mh-fetch-info">
                <strong>{master.name}</strong>
                <span className="mh-fetch-meta">{master.short} has left the road and gone home.</span>
            </div>
            <span className="hint">{me.stage === 'beaten' ? masterBoutText(master) : 'Your bout with him was never finished.'}</span>
        </div>;
    }
    return <div className="mh-fetch-card" data-master-card="walking">
        <MissionArt name="wandering-master" />
        <div className="mh-fetch-info">
            <strong>{master.name}</strong>
            <span className="mh-fetch-meta">A wandering master stands in sector {master.sector} and fights anyone who asks. He moves on in {merchantWait(master.movesInMs)} and goes home in {merchantWait(master.leftMs)}.</span>
        </div>
        {me.stage !== 'beaten' && <div className="mh-fetch-progress-wrap">
            <div className="mh-fetch-progress-label"><span>His health in your bout: {me.healthPct}%</span></div>
            <div className="mission-progress"><span style={{ width: `${me.healthPct}%` }} /></div>
        </div>}
        <span className="hint">{masterBoutText(master)}</span>
        {me.stage !== 'beaten' && <span className="hint">
            {me.stage === 'halt' ? `You can start ${me.matchesLeft} more ${me.matchesLeft === 1 ? 'match' : 'matches'} today.` : `You can start ${me.fightsLeft} more ${me.fightsLeft === 1 ? 'fight' : 'fights'} today, and he keeps every wound between them.`}
            {' '}Beating him pays up to {me.ryoStrong.toLocaleString()} Ryō and resources, with a chance of a weapon medallion.
        </span>}
        <div className="mh-fetch-actions">
            <button type="button" onClick={onOpenMap}>Open the world map</button>
        </div>
    </div>;
}
