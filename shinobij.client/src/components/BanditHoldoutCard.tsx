import { merchantWait } from '../lib/use-merchant-run';
import { holdoutEndText, holdoutMyPart, useBanditHoldout } from '../lib/use-bandit-holdout';
import { MissionArt } from './MissionArt';

/**
 * The Mission Hall's line on the Bandit Holdout: where it stands, how its
 * three defences are holding, what an assault would be now, and this player's
 * part. Everything is done at the stockade itself
 * (components/SectorBanditHoldout.tsx).
 */
export function BanditHoldoutCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { holdout } = useBanditHoldout(playerName);
    if (!holdout) return null;
    const { me } = holdout;
    const took = me.stages > 0 || me.jobs > 0;
    if (holdout.status !== 'standing') {
        // A finished holdout is shown only to those who took part in it.
        if (!took && !holdout.paid) return null;
        return <div className="mh-fetch-card" data-holdout-card={holdout.status}>
            <MissionArt name="bandit-holdout" />
            <div className="mh-fetch-info">
                <strong>Bandit holdout</strong>
                <span className="mh-fetch-meta">{holdoutEndText(holdout)}</span>
            </div>
            <span className="hint">{holdoutMyPart(me)}</span>
        </div>;
    }
    const standing = holdout.defences.filter((defence) => defence.standing);
    return <div className="mh-fetch-card" data-holdout-card="standing">
        <MissionArt name="bandit-holdout" />
        <div className="mh-fetch-info">
            <strong>Bandit holdout</strong>
            <span className="mh-fetch-meta">A bandit chief has fortified a stockade in sector {holdout.sector}. It stands for another {merchantWait(holdout.leftMs)}. Players of every village can bring it down.</span>
        </div>
        <div className="mh-fetch-progress-wrap">
            <div className="mh-fetch-progress-label"><span>The chief has been beaten {holdout.bossDefeats} of {holdout.bossNeeded} times</span></div>
            <div className="mission-progress"><span style={{ width: `${Math.round(100 * holdout.bossDefeats / Math.max(1, holdout.bossNeeded))}%` }} /></div>
        </div>
        <span className="hint">
            {standing.length ? `Still standing: ${standing.map((defence) => `${defence.name.toLowerCase()} (${defence.points} of ${defence.needed} sabotage)`).join(', ')}.` : 'All three defences have fallen.'}
            {' '}An assault now is {holdout.plan.stages.length} fights, and the chief has {holdout.plan.bossForms} forms{holdout.plan.hungry ? '. The bandits are going hungry and have less health' : ''}.
            {' '}Sabotage a defence from the cellars to make the assault easier for everyone, or assault the gate as it stands.
        </span>
        <span className="hint">{holdoutMyPart(me)}{me.share > 0 ? ` That pays ${me.ryoIfFallen.toLocaleString()} Ryō, resources and a chance of a weapon medallion if the holdout falls, or ${me.ryoIfExpired.toLocaleString()} Ryō if its time runs out.` : ''}</span>
        <div className="mh-fetch-actions">
            <button type="button" onClick={onOpenMap}>Open the world map</button>
        </div>
    </div>;
}
