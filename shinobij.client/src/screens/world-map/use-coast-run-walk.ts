import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { CoastFloor, CoastStair, CoastStation } from '../../../../shared/coast-world-rules';
import { playerGaitTilesPerSecond } from '../../../../shared/sector-gait-rates';
import { useWorldRun } from '../../components/WorldRunButton';
import { worldMovementRequest } from '../../lib/continuous-world-client';
import { usePlayerGaits } from '../../lib/sector-obstacles';
import { GRID, STEP, neighbours, open, pathTo } from './coast-grid';

type Walk = {
    floor: CoastFloor; initial?: number; target?: CoastStation; locked: boolean;
    onStair?: (stair: CoastStair) => void;
    inspect: (station?: CoastStation) => void; exit: () => void;
};

/** Steps follow the Coast mask. Changing a route finishes the footfall in
 * progress before the first new step. Reaching a fight never starts it. */
export function useCoastRunWalk({ floor, initial, target, inspect, locked, exit, onStair }: Walk) {
    const [tile, setTile] = useState(() => initial !== undefined && open(floor.mask, initial) ? initial : floor.spawn);
    const [gait, setGait] = useState<'walk' | 'run'>('walk');
    const [path, setPath] = useState<number[] | null>(null);
    const [hint, setHint] = useState('');
    const [destination, setDestination] = useState(target?.name);
    // A teammate can move the party on between steps. Drop the old walk
    // before painting that new destination. A suggestion alone keeps it.
    if (destination !== target?.name) {
        setDestination(target?.name);
        setPath(null);
        setHint('');
    }
    const walking = path !== null;
    const timer = useRef(0);
    const position = useRef(tile);
    const until = useRef(0);
    const { timers, runningUntilRef, onRunWindow } = useWorldRun();
    const gaits = usePlayerGaits();
    useEffect(() => {
        if (!gaits) return;
        const abort = new AbortController();
        void worldMovementRequest(undefined, undefined, abort.signal).then(reply => {
            if (!abort.signal.aborted && reply.run) onRunWindow(reply.run);
        }).catch(() => {});
        return () => abort.abort();
    }, [gaits, onRunWindow]);
    const stop = useCallback(() => {
        window.clearTimeout(timer.current);
        timer.current = 0;
        setPath(null);
        setHint('');
    }, []);
    useEffect(() => {
        const hidden = () => { if (document.hidden) stop(); };
        document.addEventListener('visibilitychange', hidden);
        window.addEventListener('pagehide', stop);
        return () => {
            window.clearTimeout(timer.current);
            document.removeEventListener('visibilitychange', hidden);
            window.removeEventListener('pagehide', stop);
        };
    }, [stop]);
    useLayoutEffect(() => () => window.clearTimeout(timer.current), [target?.name]);
    function walk(to: number, chosen?: CoastStation) {
        if (locked || document.hidden) return;
        if (to < 0 || !open(floor.mask, to)) {
            setHint('That ground is blocked. Follow the path.');
            return;
        }
        const route = pathTo(floor.mask, position.current, to);
        if (!route) { setHint('That path is closed.'); return; }
        stop();
        if (route.length) inspect(undefined);
        const station = chosen ?? floor.stations.find(s => s.approach === to);
        const step = () => {
            const next = route.shift();
            if (next === undefined) {
                stop();
                if (floor.doors.includes(to)) { exit(); return; }
                // Crossing a stair en route to a landmark must never change floors.
                const stair = onStair && floor.stairs.find(entry => entry.tile === to);
                if (onStair && stair) { onStair(stair); return; }
                if (station) {
                    inspect(station);
                    if (!onStair && station.name !== target?.name) setHint(station.detail || station.name);
                }
                return;
            }
            const pace = gaits && performance.now() < runningUntilRef.current ? 'run' : 'walk';
            const ms = 1000 / playerGaitTilesPerSecond[pace];
            position.current = next;
            until.current = performance.now() + ms;
            setTile(next);
            setGait(pace);
            setPath([...route]);
            timer.current = window.setTimeout(step, ms);
        };
        const remaining = until.current - performance.now();
        if (remaining > 0) {
            setPath([...route]);
            timer.current = window.setTimeout(step, remaining);
        }
        else step();
    }

    function move(dx: number, dy: number) {
        const at = position.current, next = at + dy * GRID + dx;
        if (neighbours(at).includes(next)) walk(next);
    }
    function key(event: KeyboardEvent<HTMLDivElement>) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Escape' && walking) {
            event.stopPropagation();
            event.preventDefault();
            stop();
            return;
        }
        if (event.key === 'Enter' && (event.target as Element).classList.contains('cr-view')) {
            event.preventDefault();
            if (!event.repeat) walk(position.current);
            return;
        }
        const delta = STEP[event.key] ?? STEP[event.key.toLowerCase()];
        if (!delta) return;
        event.preventDefault();
        if (event.repeat && performance.now() < until.current) return;
        move(delta % GRID, Math.trunc(delta / GRID));
    }
    return { tile, gait, gaits, stepMs: 1000 / playerGaitTilesPerSecond[gait], timers, onRunWindow, key, walk, walking, move, stop, hint, path: path ?? [] };
}
