import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';
import { JOURNEY_ROADS, journeyHasSeal, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { playedFor, speciesBound } from '../../../../shared/first-pact-records';
import { getAudioVolume, isAudioMuted, setAudioMuted, setAudioVolume, subscribeAudioMute } from '../../lib/pet-music';
import './JourneyCard.css';

const seals = (j: JourneyProgress) => JOURNEY_ROADS.filter((_, i) => journeyHasSeal(j, i)).length;

/** The first page of the journal: who is traveling, and how far they have come. */
export function TravelerCard({ journey: j, name, portrait }: { journey: JourneyProgress; name: string; portrait?: string }) {
    const rows: [string, string | number][] = [
        ['Time on the road', playedFor(j.clock?.ms)], ['Shrine seals', seals(j) + ' / ' + JOURNEY_ROADS.length],
        ['Species bound', speciesBound(j)], ['Trainers beaten', j.cleared.length],
        ['Requests finished', j.frontier?.done?.length ?? 0], ['Keepsakes', j.frontier?.keepsakes?.length ?? 0],
    ];
    return <section className="pact-traveler" aria-label="Traveler’s card">
        {portrait && <img src={portrait} alt="" width="96" height="96"/>}
        <div><small>{j.camp?.display ?? 'First Pact'}</small><h3>{name}</h3>
            <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </div>
    </section>;
}

/** Names the journey as the map opens, then clears by itself. It never takes a tap.
 * `onDone` runs once it has cleared, or at once under Reduce Motion, so the screen can show it once a visit. */
export function RoadTitle({ journey: j, place, onDone }: { journey: JourneyProgress; place: string; onDone?(): void }) {
    const [shown, setShown] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const [wait] = useState(shown ? 3200 : 0);
    const done = useEffectEvent(() => { setShown(false); onDone?.(); });
    useEffect(() => {
        const timer = window.setTimeout(() => done(), wait);
        return () => window.clearTimeout(timer);
    }, [wait]);
    if (!shown) return null;
    return <div className="pact-title" aria-hidden="true">
        <small>First Pact</small><strong>The Six Shrines</strong>
        <span>{place} · {seals(j)} of {JOURNEY_ROADS.length} seals · {playedFor(j.clock?.ms)}</span>
    </div>;
}

/** The board gives way to plain lettering when its painting has not arrived by then. */
const BOARD_WAIT_MS = 300;
const SIGN_MS = 2400;
type SignProps = {
    /** The area's name. */
    name: string;
    /** The town of its district. Left out when it is the same as the name. */
    region?: string;
    /** Runs once the sign has gone. */
    onDone?(): void;
};
/** A hanging board with the name of the place just entered. It drops in, stays two seconds and never takes a tap.
 * Render it in `main.journey-screen` once the curtain is up and no scene is playing. */
export function PlaceSign(props: SignProps) {
    return <Sign key={props.name + '|' + props.region} {...props}/>;
}
function Sign({ name, region, onDone }: SignProps) {
    const [board, setBoard] = useState<boolean>();
    const [gone, setGone] = useState(false);
    const done = useEffectEvent(() => { setGone(true); onDone?.(); });
    const ready = board !== undefined;
    useEffect(() => {
        const timer = window.setTimeout(() => { if (ready) done(); else setBoard(false); }, ready ? SIGN_MS : BOARD_WAIT_MS);
        return () => window.clearTimeout(timer);
    }, [ready]);
    if (gone) return null;
    // The page's heading already names the place for a screen reader.
    return <div className="pact-sign" data-board={board} aria-hidden="true">
        {board !== false && <img src="/first-pact-plates/name-board.webp" alt="" width="640" height="267"
            onLoad={() => setBoard(now => now ?? true)} onError={() => setBoard(false)}/>}
        <div>{region && region !== name && <small>{region}</small>}<strong>{name}</strong></div>
    </div>;
}

export function JourneyAudio() {
    const muted = useSyncExternalStore(subscribeAudioMute, isAudioMuted, () => true);
    const [volume, setVolume] = useState(getAudioVolume);
    return <>
        <h3>Sound</h3>
        <div className="pact-preferences">
            <button type="button" aria-pressed={!muted} onClick={() => setAudioMuted(!muted)}>
                <span>Music and sound</span><strong>{muted ? 'Off' : 'On'}</strong>
            </button>
        </div>
        <label className="pact-volume">Volume
            <input type="range" min="0" max="100" step="5" value={Math.round(volume * 100)} disabled={muted}
                onChange={event => { const next = event.target.valueAsNumber / 100; setVolume(next); setAudioVolume(next); }}/>
        </label>
    </>;
}
