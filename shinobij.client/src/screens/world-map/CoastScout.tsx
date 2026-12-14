import { useEffect, useRef, useState } from 'react';
import type { CoastFloor, CoastStair, CoastStation } from '../../../../shared/coast-world-rules';
import type { Character } from '../../types/character';
import type { CoastRoomClue } from '../../lib/coast-run-floor';
import CoastRunField, { type CoastFieldWalk } from './CoastRunField';
import { CoastWaypoints } from './CoastWaypoints';

type Props = {
    floors: CoastFloor[]; name: string; expedition: string; player: Character; avatar?: string | null;
    leave: () => void; prepare: () => void; clues?: CoastRoomClue[];
};

/** A walk through the grounds before setting out. Stairs follow the authored
 * landings in both directions. No exploration command creates or advances a run. */
export default function CoastScout({ floors, name, expedition, player, avatar, leave, prepare, clues }: Props) {
    const [{ level, initial }, setLanding] = useState({ level: 0, initial: floors[0]!.spawn });
    const floor = floors[level]!;
    const [inspected, setInspected] = useState<CoastStation>();
    const [observation, setObservation] = useState('');
    const [visited, setVisited] = useState(() => new Set<CoastStation>());
    const navigation = useRef<CoastFieldWalk | null>(null);
    const clue = useRef(0);
    const journey = useRef(0);
    useEffect(() => () => { journey.current++; }, []);
    function inspect(station?: CoastStation) {
        const token = ++journey.current;
        setInspected(station);
        if (!station) { setObservation(''); return; }
        setVisited(seen => new Set(seen).add(station));
        const asked = clues?.find(entry => entry.floor === level && entry.station === station.name);
        if (asked) {
            setObservation('Reading the signs…');
            void asked.examine().then(answer => {
                if (token === journey.current) setObservation(answer.order ? station.locked || answer.text : answer.text);
            }).catch(() => {
                if (token === journey.current) setObservation('Could not read the signs. Inspect this spot again.');
            });
            return;
        }
        if (station.clue === clue.current + 1) clue.current++;
        setObservation(station.clue && station.clue > clue.current ? station.locked || 'An earlier clue is missing.' : station.detail);
    }
    function changeFloor(stair: CoastStair) {
        inspect();
        setLanding({ level: stair.to, initial: stair.arrival });
    }
    const seen = floor.stations.filter(station => visited.has(station)).length;
    return <div className="expedition-ui cr-layout" data-scout="">
        <CoastRunField key={level} player={player} avatar={avatar} run={{ stage: 'scout', expedition, name }}
            level={level} floor={floor} initial={initial} navigation={navigation} locked={false} here={false}
            inspect={inspect} observation={observation} exit={leave} onStair={changeFloor} openChoices={prepare} />
        <div className="coast-site-body">
            <header className="cr-mast">
                {floor.art && <img src={'/coast-map/' + floor.art} alt="" />}
                <small>Free exploration</small>
                <h3>{floor.title}</h3>
            </header>
            <p className="cr-task">Scout all three floors without using a run. Patrols and Spoils appear when you set out.</p>
            <p className="cr-result">{seen} / {floor.stations.length} landmarks visited on this floor</p>
            <CoastWaypoints floor={floor} level={level} expedition={expedition} disabled={false} visited={visited}
                inspected={inspected} observation={observation} approach={station => navigation.current?.(station)} />
            <nav className="coast-record-part" aria-label="Floor exits">
                {floor.stairs.map(step => <button type="button" key={step.tile}
                    onClick={() => navigation.current?.(step.tile)}>{step.label}</button>)}
                {!!floor.doors.length && <button type="button" onClick={() => navigation.current?.(floor.doors[0]!)}>Walk outside</button>}
            </nav>
            <button type="button" className="cr-start" onClick={prepare}>Set out on an expedition</button>
            <div className="cr-return"><button type="button" onClick={leave}>Leave the grounds</button></div>
        </div>
    </div>;
}
