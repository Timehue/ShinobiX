import { useRef, useState } from 'react';
import { manhuntNextStep, useManhunt } from '../lib/use-manhunt';
import { MissionArt } from './MissionArt';

/**
 * The Field tab's manhunt: the wanted notice on offer, or the hunt under way
 * with what his tracks will show. The tracking itself is done in the world
 * (components/SectorManhunt.tsx).
 */
export function ManhuntCard({ playerName, onOpenMap }: { playerName: string; onOpenMap: () => void }) {
    const { hunt, offer, act } = useManhunt(playerName);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const send = (action: string, done: string) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        act(action).then((reply) => setNote(reply.ok ? done : reply.error ?? 'The notice board did not answer. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const live = hunt?.status === 'hunting';
    if (!live && !offer) return null;

    return <div className="mh-fetch-card" data-manhunt={live ? 'hunting' : 'offer'}>
        <MissionArt name="manhunt" />
        <div className="mh-fetch-info">
            <strong>Manhunt</strong>
            {live ? <span className="mh-fetch-meta">{manhuntNextStep(hunt)} He is over the border in about {Math.max(1, Math.ceil(hunt.escapesInMs / 60_000))} minutes.</span>
                : <span className="mh-fetch-meta">A deserter is on the road and making for the border. He keeps walking whether you follow or not. Track him sector by sector and bring him down before he crosses.</span>}
        </div>
        {live ? <>
            <span className="hint" data-manhunt-notice>Wanted: {hunt.name}. He {hunt.notice.map((line) => line.text).join(', ')}.</span>
            <span className="hint">Wrong turns so far: {hunt.wrongReads}. Caught without one, he is cornered and pays {hunt.pay.cornered.toLocaleString()} Ryō and a Bone Charm. After one, he is ready for you and pays {hunt.pay.alert.toLocaleString()}.</span>
            <div className="mh-fetch-actions">
                <button type="button" onClick={onOpenMap}>Open the world map</button>
                <button type="button" disabled={busy} onClick={() => send('abandon', 'You gave up the hunt.')}>Give up the hunt</button>
            </div>
        </> : <>
            <span className="hint">Other travellers use the same roads. At each waymarker you match the tracks to the notice and walk the road you believe. Search a sector he never entered and he gains ground and knows he is followed. Follow him unseen and you can get ahead and ambush him for {offer!.pay.ambush.toLocaleString()} Ryō; a clean catch pays {offer!.pay.cornered.toLocaleString()}. Either one also pays a Bone Charm. {offer!.huntsLeft > 0 ? `Notices left today: ${offer!.huntsLeft}.` : 'There is no new notice today.'}</span>
            {hunt && <span className="hint" role="status">Last hunt: {manhuntNextStep(hunt)}</span>}
            <div className="mh-fetch-actions">
                <button type="button" disabled={busy || offer!.huntsLeft <= 0} data-manhunt-accept onClick={() => send('accept', 'You took the notice. Start where he was last seen.')}>Take the notice</button>
            </div>
        </>}
        {note && <span className="hint" role="status">{note}</span>}
    </div>;
}
