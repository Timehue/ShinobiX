import { useEffect, useMemo, useRef, useState } from 'react';
import { INFIL_DIRS, INFIL_SIGHT, infilLayout, infilSight, type InfilMove, type InfilMoveKey, type InfiltrationView } from '../../../shared/infiltration';
import { WorldStandingFigure } from './WorldStandingFigure';
import { UndergroundSectorTerrain } from './UndergroundSectorTerrain';
import { ExpeditionDirections } from './underground/ExpeditionDirections';
import { followCamera, project, sceneBoard, scenePosition } from './underground/projection';
import { sentenceList } from '../lib/world-mode-store';
import type { Character } from '../types/character';
import '../features/compact/compact.css';

const keys: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], a: [-1, 0], ArrowUp: [0, -1], w: [0, -1], ArrowRight: [1, 0], d: [1, 0], ArrowDown: [0, 1], s: [0, 1] };
const MOVE_TEXT: Record<InfilMove, string> = { blocked: 'blocked', safe: 'unseen', seen: 'seen', caught: 'caught' };
/** What each next step would bring, grouped: each step by its button's name and arrow. */
const STEP_TEXT: ReadonlyArray<readonly [InfilMoveKey, string]> = [['west', 'left ↖'], ['north', 'up ↗'], ['south', 'down ↙'], ['east', 'right ↘'], ['wait', 'waiting']];
const forecast = (moves: Record<InfilMoveKey, InfilMove>) => `Your next step: ${(['safe', 'seen', 'caught', 'blocked'] as const).flatMap((fate) => {
    const steps = STEP_TEXT.filter(([key]) => moves[key] === fate).map(([, text]) => text);
    return steps.length ? [`${MOVE_TEXT[fate]} ${sentenceList(steps)}`] : [];
}).join('; ')}.`;
const SITE_TEXT = { key: 'Key', ledger: 'Ledger', box: 'Strongbox', exit: 'Way out' } as const;
const ALERT_TEXT = { quiet: 'Quiet', suspicious: 'Wary', hunted: 'Hunting you' } as const;
// How far the board turns each facing on screen, so a sentry's arrow points where he is looking.
const TURN = INFIL_DIRS.map(([dx, dy]) => { const p = project(dx, dy); return Math.atan2(p.y, p.x) * 180 / Math.PI; });

/**
 * The cellars under the storehouse, drawn on the shared underground board. The
 * server plays every step (api/world/_infiltration.ts); this draws the job as
 * the player sees it and sends a direction.
 */
export function InfiltrationBoard({ run, place = 'Storehouse cellars', prize = 'ledger', character, busy, step, throwStone, extract, fight }: {
    run: InfiltrationView; place?: string; prize?: string; character?: Character; busy: boolean;
    step: (dx: number, dy: number) => void; throwStone: (dx: number, dy: number) => void; extract: () => void; fight: () => void;
}) {
    const layout = useMemo(() => infilLayout(run.id), [run.id]);
    const { floor } = layout;
    const [aiming, setAiming] = useState(false);
    const viewport = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 360, h: 320 });
    const chambers = useMemo(() => new Map(Object.values(floor.rooms).map((room) => [room.id, { x: room.x, y: room.y, width: room.w, height: room.h }])), [floor]);
    const tiles = useMemo(() => floor.tiles.map((tile, cell) => floor.sanctumDoors.includes(cell)
        ? run.hasKey ? { ...tile, kind: 'floor', terrain: 'door' } : { ...tile, kind: 'wall', terrain: 'wall' } : tile), [floor, run.hasKey]);
    const sight = useMemo(() => new Set(infilSight(layout, run.pos, run.hasKey)), [layout, run.pos, run.hasKey]);
    const known = useMemo(() => new Set([...run.seen, ...sight]), [run.seen, sight]);
    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        element.focus({ preventScroll: true });
        const observer = new ResizeObserver(([entry]) => { if (entry) setSize({ w: entry.contentRect.width, h: entry.contentRect.height }); });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const x = run.pos % floor.width, y = Math.floor(run.pos / floor.width);
    const camera = followCamera(size, x, y, chambers.get(floor.tiles[run.pos]?.roomId ?? -1), false);
    const inside = run.status === 'inside';
    const stoneReady = aiming && run.stones > 0;
    const move = (dx: number, dy: number) => {
        if (busy || !inside) return;
        if (stoneReady) { setAiming(false); throwStone(dx, dy); } else step(dx, dy);
    };
    const at = (cell: number) => scenePosition(cell % floor.width + .5, Math.floor(cell / floor.width) + .5, camera.tile);
    const figure = { width: camera.tile * .94, height: camera.tile * 1.42 };

    return <div className="compact-compound" data-infiltration-board={run.status} data-state={run.alert === 'hunted' ? 'lockdown' : run.alert} data-pos={run.pos} data-steps={run.steps}
        onKeyDown={(event) => {
            if (event.altKey || event.metaKey || event.ctrlKey) return;
            const dir = keys[event.key];
            if (dir && inside) { event.preventDefault(); event.stopPropagation(); move(...dir); }
        }}>
        <p role="status" data-infiltration-alert={run.alert}>Sentries: {ALERT_TEXT[run.alert]}. {run.hasLedger ? `You have the ${prize}.` : run.hasKey ? 'You have the key.' : 'You need the key.'} Seen {run.spotted} {run.spotted === 1 ? 'time' : 'times'}. Stones: {run.stones}.</p>
        <div ref={viewport} className="compact-viewport" tabIndex={0} role="region" aria-label={`${place} map`}>
            <div className="compact-scene grid-floor" style={sceneBoard(camera, floor.width, floor.height)}>
                <UndergroundSectorTerrain tiles={tiles} width={floor.width} rooms={chambers} floor={1} known={known} visible={sight} camera={camera} theme="fortress" vault={false} features={layout.features} />
                {run.sites.filter((site) => !site.taken && sight.has(site.cell)).map((site) =>
                    site.kind === 'exit'
                        ? <span key={site.kind} className="compact-marker compact-marker--watch" data-infiltration-site={site.kind} style={at(site.cell)}>{SITE_TEXT[site.kind]}</span>
                        : <span key={site.kind} className="compact-player" data-infiltration-site={site.kind} style={{ ...at(site.cell), width: camera.tile * .9, height: camera.tile * .9 }}>
                            <img src={`/infiltration/${site.kind === 'box' ? 'strongbox' : site.kind}.webp`} alt={site.kind === 'ledger' ? prize : SITE_TEXT[site.kind]} draggable={false} />
                        </span>)}
                {run.guards.map((guard) => <span key={guard.id} data-infiltration-guard={guard.id} data-cell={guard.pos}>
                    <span className="compact-player" style={{ ...at(guard.pos), ...figure }}><WorldStandingFigure kind="cellar-sentry" name={guard.name} /></span>
                    <span className="compact-marker compact-marker--patrol" role="img" aria-label={`${guard.name}, ${guard.mode === 'hunt' ? 'hunting you' : guard.mode === 'patrol' ? 'on his round' : 'off his round'}`}
                        style={scenePosition(guard.pos % floor.width + .5, Math.floor(guard.pos / floor.width) + .5, camera.tile, 1.5)}>
                        <span aria-hidden="true" style={{ display: 'inline-block', transform: `rotate(${TURN[guard.facing]}deg)` }}>➤</span>
                    </span>
                </span>)}
                <span className="compact-player" style={{ ...at(run.pos), ...figure }}>
                    <WorldStandingFigure accountName={character?.name} name="You" kind={character?.starterWorldModel} />
                </span>
            </div>
        </div>
        {run.status === 'fight' && run.fight ? <div className="compact-operations-actions">
            <button type="button" disabled={busy} data-infiltration-fight onClick={fight}>Fight {run.fight.guard}</button>
        </div> : inside && <>
            <p className="hint" data-infiltration-forecast>
                {stoneReady ? 'Choose a direction to throw the stone.' : forecast(run.moves)}
            </p>
            <div className="compact-operations-actions">
                <ExpeditionDirections className="stronghold-dpad" move={move} disabled={busy} />
                <button type="button" disabled={busy || stoneReady} data-infiltration-wait onClick={() => step(0, 0)}>Wait a step</button>
                <button type="button" disabled={busy || run.stones <= 0} data-infiltration-stone aria-pressed={stoneReady} onClick={() => setAiming((on) => !on)}>
                    {stoneReady ? 'Keep the stone' : `Throw a stone (${run.stones} left)`}</button>
                {run.canExtract && <button type="button" disabled={busy} data-infiltration-extract onClick={extract}>Leave with the {prize}</button>}
            </div>
            <p className="hint">A sentry sees {INFIL_SIGHT} tiles straight ahead of him, the way his arrow points. The forecast only knows the sentries you can see.</p>
        </>}
    </div>;
}
