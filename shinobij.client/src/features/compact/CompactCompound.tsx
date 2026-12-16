import { useEffect, useMemo, useRef, useState } from 'react';
import {
    compactAnchors, compactCanInteract, compactFloor, compactPatrolAt, compactSight, compactWalkable, type CompactCommand, type CompactRun,
} from '../../../../shared/compact-case';
import { UndergroundSectorTerrain } from '../../components/UndergroundSectorTerrain';
import { ExpeditionDirections } from '../../components/underground/ExpeditionDirections';
import { followCamera, sceneBoard, scenePosition } from '../../components/underground/projection';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import type { CompactSupport } from '../../../../shared/compact-world';

const keys: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], a: [-1, 0],
    ArrowUp: [0, -1], w: [0, -1], ArrowRight: [1, 0], d: [1, 0], ArrowDown: [0, 1], s: [0, 1] };

export function CompactCompound({ run, busy, act, confront, active, survey, influence, sessionNow }: {
    run: CompactRun; busy: boolean; act: (action: CompactCommand) => void; confront: () => void; active: boolean;
    survey: () => void; influence: (support: CompactSupport) => void; sessionNow: number;
}) {
    const hold = COMPACT_HIDEOUTS[run.clan ?? 'caldera'];
    const floor = compactFloor(run.clan);
    const anchors = compactAnchors(run.clan);
    const chambers = useMemo(() => new Map(Object.values(floor.rooms).map(r => [r.id, { x: r.x, y: r.y, width: r.w, height: r.h }])), [floor]);
    const roomArt = useMemo(() => Object.fromEntries([...chambers.keys()].map(id => [id, hold.backdrop])), [chambers, hold.backdrop]);
    const targets = { watch: hold.watchName, bell: hold.bellName, commander: run.purpose === 'scout' ? 'Archive' : hold.commander, exit: 'Exit' };
    const old = run.cutoff != null && sessionNow >= run.cutoff;
    const viewport = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 360, h: 320 });
    const x = run.pos % floor.width, y = Math.floor(run.pos / floor.width);
    const tiles = useMemo(() => floor.tiles.map((tile, i) => (
        compactWalkable(run, i) ? { ...tile, kind: 'floor', terrain: floor.sanctumDoors.includes(i) ? 'door' : tile.terrain }
            : { ...tile, kind: 'wall', terrain: 'wall' })), [run, floor]);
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
        <div className="compact-heading"><div><h4>{hold.title}</h4><p role="status">Alert: {run.alert} · {run.defeated ? 'Reach the extraction stair'
            : run.purpose === 'scout' ? 'Find the archive' : `Find ${hold.commander}`}</p>
            {run.cutoff != null && <p className="hint">{old ? 'Old review: extraction will not count toward the new ruler.' : `Review cutoff: ${new Date(run.cutoff).toLocaleString()}`}</p>}</div>
            <button disabled={busy || !active} onClick={() => act({ type: 'leave' })}>Withdraw</button></div>
        <p className="hint">Follow the passages. Use the arrow keys or movement buttons. A marked watch can raise the alarm.</p>
        <div ref={viewport} className="compact-viewport" tabIndex={0} aria-label={`${hold.title} map`}
            onKeyDown={event => {
                const dir = keys[event.key];
                if (dir) { event.preventDefault(); move(...dir); }
            }}>
            <div className="compact-scene grid-floor" style={sceneBoard(camera, floor.width, floor.height)}>
                <UndergroundSectorTerrain tiles={tiles} width={floor.width} rooms={chambers}
                    floor={run.layout} known={known} visible={sight} camera={camera} theme="fortress"
                    roomArt={roomArt} passageArt="/underground/fortress-corridor-floor-v3.webp" features={[]} />
                {Object.entries(targets).map(([k, label]) => {
                    const cell = anchors[k as 'watch' | 'bell' | 'commander' | 'exit'];
                    return sight.has(cell) ? marker(cell, label, k) : null;
                })}
                {!run.defeated && sight.has(patrol) && marker(patrol, '◆', 'patrol')}
                {marker(run.pos, 'You', 'you')}
            </div>
        </div>
        <div className="compact-operations-actions">
            <ExpeditionDirections className="stronghold-dpad" move={move} disabled={busy || !active} />
            {compactCanInteract(run, 'watch') && !run.signalled && <button disabled={busy || !active} onClick={() => act({ type: 'act', site: 'watch' })}>Inspect {hold.watchName.toLowerCase()}</button>}
            {compactCanInteract(run, 'bell') && !run.bellCut && <button disabled={busy || !active} onClick={() => act({ type: 'act', site: 'bell' })}>Disable {hold.bellName.toLowerCase()}</button>}
            {compactCanInteract(run, 'commander') && !run.defeated && (run.purpose === 'scout'
                ? <button disabled={busy || !active} onClick={survey}>Copy the plans</button>
                : <button disabled={busy || !active} onClick={confront}>Confront {hold.commander}</button>)}
            {compactCanInteract(run, 'exit') && run.defeated && (run.purpose === 'world'
                ? <div className="compact-actions">{!old && COMPACT_CLANS.filter(clan => clan !== run.clan).map(clan =>
                    <button key={clan} disabled={busy || !active} onClick={() => influence(clan)}>Extract and back {COMPACT_HIDEOUTS[clan].faction}</button>)}
                    <button disabled={busy || !active} onClick={() => influence('undermine')}>{old ? 'Extract' : 'Extract without backing a challenger'}</button></div>
                : <button disabled={busy || !active} onClick={() => act({ type: 'extract' })}>Extract</button>)}
        </div>
    </div>;
}
