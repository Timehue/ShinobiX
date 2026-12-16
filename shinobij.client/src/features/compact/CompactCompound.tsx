import { useEffect, useMemo, useRef, useState } from 'react';
import {
    compactAnchors, compactCanInteract, compactFloor, compactPatrolAt, compactSight, compactWalkable, type CompactCommand, type CompactRun,
} from '../../../../shared/compact-case';
import { UndergroundSectorTerrain } from '../../components/UndergroundSectorTerrain';
import { ExpeditionDirections } from '../../components/underground/ExpeditionDirections';
import { followCamera, sceneBoard, scenePosition } from '../../components/underground/projection';

const floor = compactFloor();
const anchors = compactAnchors();
const chambers = new Map(Object.values(floor.rooms).map(r => [r.id, { x: r.x, y: r.y, width: r.w, height: r.h }]));
const roomArt = Object.fromEntries([...chambers.keys()].map(id => [id, '/underground/fortress-room-base-v3.webp']));
const keys: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], a: [-1, 0],
    ArrowUp: [0, -1], w: [0, -1], ArrowRight: [1, 0], d: [1, 0], ArrowDown: [0, 1], s: [0, 1] };
const labelFor: Record<string, string> = { watch: 'Watch', bell: 'Bell cord', commander: 'Kuroto', exit: 'Exit' };

export function CompactCompound({ run, busy, act, confront, active }: {
    run: CompactRun; busy: boolean; act: (action: CompactCommand) => void; confront: () => void; active: boolean;
}) {
    const viewport = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 360, h: 320 });
    const x = run.pos % floor.width, y = Math.floor(run.pos / floor.width);
    const tiles = useMemo(() => floor.tiles.map((tile, i) => (
        compactWalkable(run, i) ? { ...tile, kind: 'floor', terrain: floor.sanctumDoors.includes(i) ? 'door' : tile.terrain }
            : { ...tile, kind: 'wall', terrain: 'wall' })), [run]);
    const sight = useMemo(() => new Set(compactSight(run)), [run]);
    const known = useMemo(() => new Set([...(run.seen ?? []), ...sight]), [run.seen, sight]);
    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => { if (entry) setSize({ w: entry.contentRect.width, h: entry.contentRect.height }); });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const camera = followCamera(size, x, y, chambers.get(floor.tiles[run.pos]?.roomId ?? -1), false);
    const move = (dx: number, dy: number) => { if (!busy && active) act({ type: 'step', dx, dy }); };
    function marker(cell: number, label: string, kind: string) {
        return <span key={kind} className={`compact-marker compact-marker--${kind}`}
            style={scenePosition(cell % floor.width + .5, Math.floor(cell / floor.width) + .5, camera.tile)}>{label}</span>;
    }
    const patrol = compactPatrolAt(run);
    return <div className="compact-compound">
        <div className="compact-heading"><div><h4>War Compound</h4><p role="status">Alert: {run.alert} · {run.defeated ? 'Reach the extraction stair' : 'Find Kuroto’s furnace'}</p></div>
            <button disabled={busy || !active} onClick={() => act({ type: 'leave' })}>Withdraw</button></div>
        <p className="hint">Follow the passages. Use the arrow keys or movement buttons. A marked watch can raise the alarm.</p>
        <div ref={viewport} className="compact-viewport" tabIndex={0} aria-label="War Compound map"
            onKeyDown={event => {
                const dir = keys[event.key];
                if (dir) { event.preventDefault(); move(...dir); }
            }}>
            <div className="compact-scene grid-floor" style={sceneBoard(camera, floor.width, floor.height)}>
                <UndergroundSectorTerrain tiles={tiles} width={floor.width} rooms={chambers}
                    floor={run.layout} known={known} visible={sight} camera={camera} theme="fortress"
                    roomArt={roomArt} passageArt="/underground/fortress-corridor-floor-v3.webp" features={[]} />
                {Object.entries(labelFor).map(([k, label]) => {
                    const cell = anchors[k as 'watch' | 'bell' | 'commander' | 'exit'];
                    return sight.has(cell) ? marker(cell, label, k) : null;
                })}
                {!run.defeated && sight.has(patrol) && marker(patrol, '◆', 'patrol')}
                {marker(run.pos, 'You', 'you')}
            </div>
        </div>
        <div className="compact-operations-actions">
            <ExpeditionDirections className="stronghold-dpad" move={move} disabled={busy || !active} />
            {compactCanInteract(run, 'watch') && !run.signalled && <button disabled={busy || !active} onClick={() => act({ type: 'act', site: 'watch' })}>Read the guard’s signal</button>}
            {compactCanInteract(run, 'bell') && !run.bellCut && <button disabled={busy || !active} onClick={() => act({ type: 'act', site: 'bell' })}>Cut alarm cord</button>}
            {compactCanInteract(run, 'commander') && !run.defeated && <button disabled={busy || !active} onClick={confront}>Confront Kuroto</button>}
            {compactCanInteract(run, 'exit') && run.defeated && <button disabled={busy || !active} onClick={() => act({ type: 'extract' })}>Extract</button>}
        </div>
    </div>;
}
