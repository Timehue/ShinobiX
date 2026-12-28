import { useEffect, useState } from 'react';
import { merchantClock, merchantPaidText, merchantWait, useMerchantRun } from '../lib/use-merchant-run';
import { MissionArt } from './MissionArt';

const PAY = 'Guards are paid Ryō, Bone Charms and resources for the cargo that arrives, and a basic schematic from level 30, with a chance of a weapon medallion. Raiders are paid a smaller amount of Ryō, Bone Charms and resources for every fight they win.';

/** The Mission Hall's line on the walking merchant: where he is, where he goes next, whose side you are on, and what it pays. Between runs, when the next one sets out. */
export function MerchantRunCard({ playerName, village }: { playerName: string; village?: string }) {
    const { run, next, at } = useMerchantRun(playerName);
    const [clock, setClock] = useState(() => Date.now());
    const live = run?.status === 'travelling';
    useEffect(() => {
        if (!live) return;
        const timer = window.setInterval(() => setClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [live]);
    if (!run || !live) {
        if (!next) return null;
        const wait = merchantWait(next.inMs);
        return <div className="mh-fetch-card" data-merchant-next={village === next.guardVillage ? 'guard' : village === next.raidVillage ? 'raid' : 'none'}>
            <MissionArt name="merchant-run" />
            <div className="mh-fetch-info">
                <strong>{village === next.guardVillage || village === next.raidVillage ? 'Your village\'s next merchant' : 'The next merchant'}</strong>
                <span className="mh-fetch-meta">{village === next.guardVillage ? `He sets out for your gate in ${wait}. Your village guards him, and ${next.raidVillage} will try to rob him.`
                    : village === next.raidVillage ? `He sets out for the gate of ${next.guardVillage} in ${wait}. Your village robs him.`
                        : `He sets out in ${wait}. ${next.guardVillage} guards him and ${next.raidVillage} robs him. Your village has no part in that run.`}</span>
            </div>
            {run?.paid && <span className="hint" data-merchant-last>The last merchant {run.status === 'arrived' ? `reached the gate of ${run.guardVillage}` : 'was robbed on the road'}. You were paid {merchantPaidText(run.paid)}.</span>}
            <span className="hint">Two merchants walk every other day, one after the other, and the villages take turns to guard and to rob. {PAY}</span>
        </div>;
    }
    const stake = run.stake ? merchantPaidText(run.stake, 'resources') : '';
    return <div className="mh-fetch-card" data-merchant-run-card={run.side ?? 'none'}>
        <MissionArt name="merchant-run" />
        <div className="mh-fetch-info">
            <strong>A merchant is on the road</strong>
            <span className="mh-fetch-meta">He is in sector {run.sector} and leaves for sector {run.next} in {merchantClock(run.hopInMs - (clock - at))}.</span>
        </div>
        <div className="mh-fetch-progress-wrap">
            <div className="mh-fetch-progress-label"><span>Cargo {run.cargo} of 100</span></div>
            <div className="mission-progress"><span style={{ width: `${run.cargo}%` }} /></div>
        </div>
        <span className="hint">{run.side === 'guard' ? `${run.guardVillage} is guarding him. Board his cart, choose his road, and bring the cargo home to your gate in sector ${run.destination}. As the cargo stands, the delivery pays ${stake}.`
            : run.side === 'raid' ? `${run.raidVillage} is robbing him. Attack his cart and beat the defenders aboard. Every win pays ${stake}.`
                : `${run.guardVillage} is guarding him and ${run.raidVillage} is robbing him. Your village has no part in this run.`}</span>
    </div>;
}
