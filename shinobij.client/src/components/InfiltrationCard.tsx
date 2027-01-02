import { useRef, useState } from 'react';
import { infilNextStep, useInfiltration } from '../lib/use-infiltration';
import { MissionArt } from './MissionArt';

/**
 * The Field tab's infiltration: the job on offer, or the job under way and
 * what it asks for next. The cellars themselves are walked from the storehouse
 * in the world (components/SectorInfiltration.tsx).
 */
export function InfiltrationCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { run, offer, act } = useInfiltration(playerName);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const send = (action: string, done: string) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act(action).then((reply) => setNote(reply.ok ? done : reply.error ?? 'Nothing happened. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const live = run && (run.status === 'briefed' || run.status === 'inside' || run.status === 'fight');
    if (!live && !offer) return null;

    return <div className="mh-fetch-card" data-infiltration={live ? run.status : 'offer'}>
        <MissionArt name="infiltration" />
        <div className="mh-fetch-info">
            <strong>Infiltration</strong>
            {live ? <span className="mh-fetch-meta">{infilNextStep(run)} The crew moves the ledger in about {Math.max(1, Math.ceil(run.leftMs / 60_000))} minutes.</span>
                : <span className="mh-fetch-meta">A bandit crew keeps its ledger in the cellars under an old storehouse. Slip in past four sentries, take the key, lift the ledger from the strongroom and walk back out.</span>}
        </div>
        {live ? <>
            <span className="hint">Unseen pays {run.pay.ghost.toLocaleString()} Ryō and a Bone Charm. Seen but never fought pays {run.pay.quiet.toLocaleString()}. After a fight it pays {run.pay.loud.toLocaleString()}.</span>
            <div className="mh-fetch-actions">
                <button type="button" onClick={onOpenMap}>Open the world map</button>
                <button type="button" disabled={busy || run.status === 'fight'} onClick={() => send('abandon', 'You walked away from the job.')}>Walk away from the job</button>
            </div>
        </> : <>
            <span className="hint">Every step you take, the sentries take one too. A sentry sees three tiles straight ahead. Two stones can draw sentries off their rounds. Unseen pays {offer!.pay.ghost.toLocaleString()} Ryō and a Bone Charm, seen {offer!.pay.quiet.toLocaleString()}, and a fight {offer!.pay.loud.toLocaleString()}; the crew's strongbox adds {offer!.box.toLocaleString()}. {offer!.jobsLeft > 0 ? `Jobs left today: ${offer!.jobsLeft}.` : 'There is no new job today.'}</span>
            {run && <span className="hint" role="status">Last job: {infilNextStep(run)}</span>}
            <div className="mh-fetch-actions">
                <button type="button" disabled={busy || offer!.jobsLeft <= 0} data-infiltration-accept onClick={() => send('accept', 'You took the job. Go to the storehouse.')}>Take the job</button>
            </div>
        </>}
        {note && <span className="hint" role="status">{note}</span>}
    </div>;
}
