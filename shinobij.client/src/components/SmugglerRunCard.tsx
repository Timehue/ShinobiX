import { useRef, useState } from 'react';
import type { SmugglerLoad } from '../../../shared/smuggler-run';
import { smugglerNextStep, useSmugglerRun } from '../lib/use-smuggler-run';
import { MissionArt } from './MissionArt';

/**
 * The Field tab's smuggler's run: the offer and its three loads, or the run
 * being walked and what it asks for next. The walking itself is done in the
 * world (components/SectorSmugglerRun.tsx).
 */
export function SmugglerRunCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { run, offer, act } = useSmugglerRun(playerName);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const send = (action: string, done: string, load?: SmugglerLoad) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act(action, load ? { load } : {}).then((reply) => setNote(reply.ok ? done : reply.error ?? 'The buyer did not answer. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const live = run && (run.status === 'moving' || run.status === 'choosing' || run.status === 'crossing');
    if (!live && !offer) return null;

    return <div className="mh-fetch-card" data-smuggler-run={live ? run.status : 'offer'}>
        <MissionArt name="smuggler-run" />
        <div className="mh-fetch-info">
            <strong>Smuggler's run</strong>
            {live ? <span className="mh-fetch-meta">{smugglerNextStep(run)} The buyer in sector {run.destination} waits about {Math.max(1, Math.ceil(run.leftMs / 60_000))} more minutes.</span>
                : <span className="mh-fetch-meta">Carry a load on foot from your gate in sector {offer!.origin} to a buyer in sector {offer!.destination}, {offer!.roads} roads away. You are paid for the cargo that arrives.</span>}
        </div>
        {live ? <>
            <div className="mh-fetch-progress-wrap">
                <div className="mh-fetch-progress-label"><span>Cargo {run.cargo} of {run.startCargo}, worth {run.worth.toLocaleString()} Ryō</span></div>
                <div className="mission-progress"><span style={{ width: `${Math.round(100 * run.cargo / run.startCargo)}%` }} /></div>
            </div>
            <div className="mh-fetch-actions">
                <button type="button" onClick={onOpenMap}>Open the world map</button>
                <button type="button" disabled={busy} onClick={() => send('abandon', 'You dropped the load.')}>Drop the load</button>
            </div>
        </> : <>
            <span className="hint">Bandits and border patrols hold some of the roads. At each one you can fight for the road, pay them in cargo, or try to slip past. A bigger load pays more and is harder to slip past with. Bring all of it and you also earn a Bone Charm. {offer!.runsLeft > 0 ? `Runs left today: ${offer!.runsLeft}.` : 'The buyer has no more work for you today.'}</span>
            {run && <span className="hint" role="status">Last run: {smugglerNextStep(run)}</span>}
            <div className="mh-fetch-actions">
                {offer!.loads.map((load) => <button key={load.load} type="button" disabled={busy || offer!.runsLeft <= 0} data-smuggler-load={load.load}
                    onClick={() => send('accept', `You took the ${load.name.toLowerCase()}. Pick it up at your gate.`, load.load)}>
                    {load.name}: {load.cargo} cargo, up to {load.ryo.toLocaleString()} Ryō, slips past {load.slip} in 100
                </button>)}
            </div>
        </>}
        {note && <span className="hint" role="status">{note}</span>}
    </div>;
}
