import type { CoastFloor, CoastStation } from '../../../../shared/coast-world-rules';
import { coastRouteArt, cutout } from './coast-run-art';

/** The journal provides a keyboard and touch route to every landmark.
 * These are the same walks as a tap on the landscape, including the
 * approach tile, its travel time and the final confirmation. */
export function CoastWaypoints({ floor, level, expedition, target, disabled, approach, inspected, visited, observation }: {
    floor: CoastFloor; level: number; expedition: string; target?: CoastStation;
    visited?: ReadonlySet<CoastStation>; observation?: string;
    disabled: boolean; approach: (station: CoastStation) => void; inspected?: CoastStation;
}) {
    const art = coastRouteArt(expedition, level);
    return <nav className="cr-waypoints" aria-label="Floor landmarks">
        <h4>Explore this floor</h4>
        {floor.stations.map((station, i) => {
            const active = station === target;
            const here = station === inspected;
            return <button type="button" key={station.name} disabled={disabled || here}
                onClick={() => approach(station)} aria-current={active ? 'step' : here ? 'location' : undefined}>
                <span aria-hidden="true" style={cutout(art.stations[i] ?? 'sign')} />
                <strong>{station.name}</strong>
                <small>{active ? 'Next' : here ? 'Here' : visited?.has(station) ? 'Seen' : 'Visit'}</small>
            </button>;
        })}
        {inspected && (observation !== undefined ? <p>{observation}</p> : <p role="status">{inspected.detail}</p>)}
    </nav>;
}
