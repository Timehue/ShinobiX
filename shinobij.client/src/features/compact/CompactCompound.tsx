import { useEffect, useMemo, useRef, useState } from 'react';
import {
    compactAnchors, compactCanExtract, compactCanInteract, compactEncounterName, compactFeatures, compactFloor,
    compactPassageOpen, compactPatrolAt, compactPatrolWindowLeft, compactPursuit, compactSight, compactTerrainOpen, type CompactCommand, type CompactRun,
} from '../../../../shared/compact-case';
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import { UndergroundSectorTerrain } from '../../components/UndergroundSectorTerrain';
import { ExpeditionDirections } from '../../components/underground/ExpeditionDirections';
import { followCamera, sceneBoard, scenePosition } from '../../components/underground/projection';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import type { Character } from '../../types/character';
import type { CompactSupport } from '../../../../shared/compact-world';

const keys: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], a: [-1, 0],
    ArrowUp: [0, -1], w: [0, -1], ArrowRight: [1, 0], d: [1, 0], ArrowDown: [0, 1], s: [0, 1] };

export function CompactCompound({ run, busy, act, confront, active, survey, influence, sessionNow, character, patrolFight, practice }: {
    character: Character; patrolFight: (kind: 'patrol' | 'pursuit') => void; practice: boolean;
    run: CompactRun; busy: boolean; act: (action: CompactCommand) => void; confront: () => void; active: boolean;
    survey: () => void; influence: (support: CompactSupport) => void; sessionNow: number;
}) {
    const hold = COMPACT_HIDEOUTS[run.clan ?? 'caldera'];
    const floor = compactFloor(run.clan);
    const anchors = compactAnchors(run.clan);
    const chambers = useMemo(() => new Map(Object.values(floor.rooms).map(r => [r.id, { x: r.x, y: r.y, width: r.w, height: r.h }])), [floor]);
    const foe = compactEncounterName('commander', run);
    const pursuit = compactPursuit(run);
    const handover = !run.signalled && !run.defeated ? compactPatrolWindowLeft(run) : 0;
    const open = compactPassageOpen(run);
    const targets = { watch: run.signalled ? 'Passed' : hold.watchName, bell: pursuit ? 'Escape stair' : run.bellCut ? 'Disabled' : hold.bellName,
        commander: run.defeated ? 'Cleared' : run.purpose === 'scout' ? 'Archive' : foe, exit: pursuit ? 'Pursuit' : 'Exit' };
    const old = run.cutoff != null && sessionNow >= run.cutoff;
    const viewport = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 360, h: 320 });
    const x = run.pos % floor.width, y = Math.floor(run.pos / floor.width);
    const tiles = useMemo(() => floor.tiles.map((tile, i) => (
        compactTerrainOpen(run, i) ? { ...tile, kind: 'floor', terrain: floor.sanctumDoors.includes(i) ? 'door' : tile.terrain }
            : { ...tile, kind: 'wall', terrain: 'wall' })), [run, floor]);
    const sight = useMemo(() => new Set(compactSight(run)), [run]);
    const known = useMemo(() => new Set([...(run.seen ?? []), ...sight]), [run.seen, sight]);
    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        element.focus({ preventScroll: true });
        element.scrollIntoView({ block: 'center' });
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
    return <div className="compact-compound" data-state={run.alert} data-pos={run.pos} data-run={run.id}
        onKeyDown={event => {
            if (event.altKey || event.metaKey || event.ctrlKey) return;
            const dir = keys[event.key];
            if (dir && active) { event.preventDefault(); event.stopPropagation(); move(...dir); }
        }}>
        <div className="compact-heading"><div><h4>{hold.title}</h4><p role="status">Alert: {run.alert} · {pursuit ? 'Alarm stair open · Patrol at main exit' : run.defeated ? 'Reach the extraction stair'
            : !open ? 'Inner gate closed' : run.purpose === 'scout' ? 'Find the archive' : `Find ${foe}`}</p>
            {run.cutoff != null && <p className="hint">{old ? 'Old review: extraction will not count toward the new ruler.' : `Review cutoff: ${new Date(run.cutoff).toLocaleString()}`}</p>}</div>
            <button disabled={busy || !active} onClick={() => act({ type: 'leave' })}>Withdraw</button></div>
        {handover > 0 && <p className="hint">Outer patrol away · {handover} moves left</p>}
        <p className="hint">{pursuit ? 'Take the escape stair by the alarm, or face the patrol at the main exit.'
            : run.defeated ? 'The stair is in the entrance hall. Only extraction finishes this operation.'
                : !open ? hold.crossing : 'Inner gate open. Walk with the arrows, WASD or the controls below.'}</p>
        <div ref={viewport} className="compact-viewport" tabIndex={0} role="region" aria-label={`${hold.title} map`}>
            <div className="compact-scene grid-floor" style={sceneBoard(camera, floor.width, floor.height)}>
                <UndergroundSectorTerrain tiles={tiles} width={floor.width} rooms={chambers}
                    floor={run.layout} known={known} visible={sight} camera={camera} theme="fortress"
                    vault={false} features={compactFeatures(run.clan)} />
                {Object.entries(targets).map(([k, label]) => {
                    const cell = anchors[k as 'watch' | 'bell' | 'commander' | 'exit'];
                    return sight.has(cell) ? marker(cell, label, k) : null;
                })}
                {!handover && !run.signalled && !run.defeated && sight.has(patrol) && marker(patrol, '◆', 'patrol')}
                <span className="compact-player" style={{ ...scenePosition(x + .5, y + .5, camera.tile),
                    width: camera.tile * .94, height: camera.tile * 1.42 }}>
                    <WorldStandingFigure accountName={character.name} name="You" kind={character.starterWorldModel} />
                </span>
            </div>
        </div>
        <div className="compact-operations-actions">
            <ExpeditionDirections className="stronghold-dpad" move={move} disabled={busy || !active} />
            {compactCanInteract(run, 'watch') && !run.signalled && !run.defeated && <>
                <button disabled={busy || !active} onClick={() => act({ type: 'act', site: 'watch' })}>Inspect {hold.watchName.toLowerCase()}</button>
                {!handover && <button disabled={busy || !active} onClick={() => patrolFight('patrol')}>Fight {hold.patrol} · Lockdown</button>}
            </>}
            {compactCanInteract(run, 'bell') && !run.bellCut && !run.defeated &&
                <button disabled={busy || !active} onClick={() => act({ type: 'act', site: 'bell' })}>
                    {run.clan === 'census' && !run.ambushTriggered ? 'Inspect' : 'Disable'} {hold.bellName.toLowerCase()}</button>}
            {compactCanInteract(run, 'commander') && !run.defeated && (run.purpose === 'scout'
                ? <button disabled={busy || !active} onClick={survey}>Copy the plans</button>
                : <button disabled={busy || !active} onClick={confront}>Confront {foe}</button>)}
            {pursuit && compactCanInteract(run, 'exit') && <button disabled={busy || !active} onClick={() => patrolFight('pursuit')}>
                Face {hold.patrol} to clear the main exit</button>}
            {compactCanExtract(run) && (run.purpose === 'world'
                ? <div className="compact-actions">{!old && !practice && COMPACT_CLANS.filter(clan => clan !== run.clan).map(clan =>
                    <button key={clan} disabled={busy || !active} onClick={() => influence(clan)}>Extract and back {COMPACT_HIDEOUTS[clan].faction}</button>)}
                    <button disabled={busy || !active} onClick={() => influence('undermine')}>{old ? 'Extract' : practice ? 'Extract · Practice only' : `Extract and undermine ${hold.faction}`}</button></div>
                : <button disabled={busy || !active} onClick={() => act({ type: 'extract' })}>Extract</button>)}
        </div>
    </div>;
}
