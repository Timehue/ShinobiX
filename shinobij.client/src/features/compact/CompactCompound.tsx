import { useEffect, useMemo, useRef, useState } from 'react';
import {
    compactAnchors, compactBellAvailable, compactCanExtract, compactCanFightPatrol, compactCanInteract,
    compactEncounterName, compactFeatures, compactFloor, compactPassageOpen, compactPatrolActive,
    compactPatrolAt, compactPatrolWindowLeft, compactPursuit, compactSight, compactTerrainOpen,
    compactWatchAvailable, type CompactCommand, type CompactRun,
} from '../../../../shared/compact-case';
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import { UndergroundSectorTerrain } from '../../components/UndergroundSectorTerrain';
import { ExpeditionDirections } from '../../components/underground/ExpeditionDirections';
import { followCamera, sceneBoard, scenePosition } from '../../components/underground/projection';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import type { Character } from '../../types/character';
import type { CompactSupport } from '../../../../shared/compact-world';
import { compactFreightBeamOpen, compactUsesFreight, compactUsesSiteRules } from '../../../../shared/compact-hideout-flow';
import { CompactScenery } from './CompactScenery';

const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const keys: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], a: [-1, 0],
    ArrowUp: [0, -1], w: [0, -1], ArrowRight: [1, 0], d: [1, 0], ArrowDown: [0, 1], s: [0, 1] };

export function CompactCompound({ run, busy, act, confront, active, survey, influence, sessionNow, character, patrolFight, practice, message }: {
    character: Character; patrolFight: (kind: 'patrol' | 'pursuit') => void; practice: boolean; message?: string;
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
    const updated = compactUsesSiteRules(run);
    const caldera = updated && (run.clan ?? 'caldera') === 'caldera';
    const iron = compactUsesFreight(run);
    const census = updated && run.clan === 'census';
    const beam = compactFreightBeamOpen(run);
    const targets = {
        watch: run.signalled ? caldera ? run.bellCut ? 'Watch scattered' : 'Watch diverted' : 'Passed' : iron && run.freight ? 'Manifest checked' : hold.watchName,
        bell: pursuit ? 'Escape stair' : run.bellCut ? caldera ? 'Cord cut' : 'Disabled'
            : census && run.ambushTriggered ? 'Spent decoy' : hold.bellName,
        commander: run.defeated ? 'Cleared' : run.purpose === 'scout' ? 'Archive' : foe, exit: pursuit ? 'Pursuit' : 'Exit',
    };
    const instruction = pursuit ? 'Take the escape stair by the alarm, or face the patrol at the main exit.'
        : run.defeated ? 'The stair is in the entrance hall. Only extraction finishes this operation.'
        : !updated ? !open ? hold.crossing : 'Inner gate open. Walk with the arrows, WASD or the controls below.'
        : run.chainPulledAt !== undefined ? 'The watch is searching the chain hall.' : undefined;
    const old = run.cutoff != null && sessionNow >= run.cutoff;
    const viewport = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 360, h: 320 });
    const x = run.pos % floor.width, y = Math.floor(run.pos / floor.width);
    const tiles = useMemo(() => floor.tiles.map((tile, i) => (
        compactTerrainOpen(run, i) ? { ...tile, kind: 'floor', terrain: floor.sanctumDoors.includes(i) ? 'door' : tile.terrain }
            : { ...tile, kind: 'wall', terrain: 'wall' })), [run, floor]);
    const sight = useMemo(() => new Set(compactSight(run)), [run]);
    const known = useMemo(() => new Set([...(run.seen ?? []), ...sight]), [run.seen, sight]);
    // Props beyond a divider should not show through its painted wall just
    // because a square is close enough to reveal on the dungeon board.
    const propSight = useMemo(() => {
        const visible = new Set([run.pos]);
        let edge = [run.pos];
        for (let range = 0; range < 4; range++) {
            const next: number[] = [];
            for (const cell of edge) for (const [dx, dy] of steps) {
                const x = cell % floor.width + dx, y = Math.floor(cell / floor.width) + dy;
                const n = y * floor.width + x;
                if (x < 0 || x >= floor.width || !sight.has(n) || visible.has(n)) continue;
                visible.add(n); next.push(n);
            }
            edge = next;
        }
        return visible;
    }, [floor.width, run.pos, sight]);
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
    function touchSite(site: 'watch' | 'bell') {
        // The action can disappear. Keep the map in focus for the next key
        // without scrolling a touch player away from their controls.
        viewport.current?.focus({ preventScroll: true });
        act({ type: 'act', site });
    }
    function marker(cell: number, label: string, kind: string) {
        const backedByProp = (caldera || census) && (kind === 'watch' || kind === 'bell') && propSight.has(cell);
        return <span key={kind} className={`compact-marker compact-marker--${kind}${backedByProp ? ' compact-marker--backed' : ''}`}
            {...(kind === 'patrol' ? { role: 'img', 'aria-label': hold.patrol + ', patrol' } : {})}
            style={scenePosition(cell % floor.width + .5, Math.floor(cell / floor.width) + .5, camera.tile)}>{label}</span>;
    }
    const patrol = compactPatrolAt(run);
    const withdraw = <button disabled={busy || !active} onClick={() => act({ type: 'leave' })}>Withdraw</button>;
    const status = <div className="compact-operation-status">
        <p role="status">Alert: {run.alert} · {pursuit ? 'Alarm stair open · Patrol at main exit' : run.defeated ? 'Reach the extraction stair'
            : beam ? 'Inspection beam raised' : !open ? 'Inner gate closed' : run.purpose === 'scout' ? 'Find the archive' : `Find ${foe}`}</p>
        {run.cutoff != null && <p className="hint">{old ? 'Old review: extraction will not count toward the new ruler.'
            : `Review cutoff: ${new Date(run.cutoff).toLocaleString()}`}</p>}
    </div>;
    return <div className="compact-compound" data-state={run.alert} data-pos={run.pos} data-run={run.id}
        onKeyDown={event => {
            if (event.altKey || event.metaKey || event.ctrlKey) return;
            const dir = keys[event.key];
            if (dir && active) { event.preventDefault(); event.stopPropagation(); move(...dir); }
        }}>
        {updated ? <div className="compact-heading compact-operation-heading"><h4>{hold.title}</h4>{withdraw}{status}</div>
            : <div className="compact-heading"><div><h4>{hold.title}</h4>{status}</div>{withdraw}</div>}
        {!updated && handover > 0 && <p className="hint">Outer patrol away · {handover} moves left</p>}
        {!updated && instruction && <p className="hint">{instruction}</p>}
        <div ref={viewport} className="compact-viewport" tabIndex={0} role="region" aria-label={`${hold.title} map`}>
            <div className="compact-scene grid-floor" style={sceneBoard(camera, floor.width, floor.height)}>
                <UndergroundSectorTerrain tiles={tiles} width={floor.width} rooms={chambers}
                    floor={run.layout} known={known} visible={sight} camera={camera} theme="fortress"
                    vault={false} features={compactFeatures(run.clan)} fortressArt={hold.floorArt} />
                <CompactScenery run={run} tile={camera.tile} visible={propSight} />
                {Object.entries(targets).map(([k, label]) => {
                    if (k === 'watch' && iron && run.freight && !compactCanInteract(run, 'watch')) return null;
                    const cell = anchors[k as 'watch' | 'bell' | 'commander' | 'exit'];
                    return sight.has(cell) ? marker(cell, label, k) : null;
                })}
                {compactPatrolActive(run) && sight.has(patrol) && marker(patrol, '◆', 'patrol')}
                <span className="compact-player" style={{ ...scenePosition(x + .5, y + .5, camera.tile),
                    width: camera.tile * .94, height: camera.tile * 1.42 }}>
                    <WorldStandingFigure accountName={character.name} name="You" kind={character.starterWorldModel} />
                </span>
            </div>
        </div>
        <div className="compact-operations-actions">
            <ExpeditionDirections className="stronghold-dpad" move={move} disabled={busy || !active} />
            {compactCanInteract(run, 'watch') && compactWatchAvailable(run) &&
                <button disabled={busy || !active} onClick={() => touchSite('watch')}>
                    {iron ? 'Read the shift manifest' : `Inspect ${hold.watchName.toLowerCase()}`}</button>}
            {compactCanFightPatrol(run) &&
                <button disabled={busy || !active} onClick={() => patrolFight('patrol')}>Fight {hold.patrol} · Lockdown</button>}
            {compactCanInteract(run, 'bell') && compactBellAvailable(run) &&
                <button disabled={busy || !active} onClick={() => touchSite('bell')}>
                    {iron && !open ? 'Drop the chain · Loud'
                        : `${run.clan === 'census' && !run.ambushTriggered ? 'Inspect' : 'Disable'} ${hold.bellName.toLowerCase()}`}</button>}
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
        {updated && handover > 0 && <p className="hint">Outer patrol away · {handover} moves left</p>}
        {updated && (message ? <p role="status" className="compact-message">{message}</p>
            : instruction && <p className="hint">{instruction}</p>)}
    </div>;
}
