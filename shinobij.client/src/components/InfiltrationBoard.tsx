import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { INFIL_HUNT_SIGHT, INFIL_SIGHT, infilLayout, infilSight, infilWatched, type InfilMove, type InfilMoveKey, type InfiltrationView } from '../../../shared/infiltration';
import { StrongholdAvatar } from '../features/hushInfiltration/StrongholdAvatar';
import { CELLAR_STEP_MS, CellarSentry } from './CellarSentry';
import { UndergroundSectorTerrain } from './UndergroundSectorTerrain';
import { ExpeditionActor } from './underground/ExpeditionActor';
import { ExpeditionDirections } from './underground/ExpeditionDirections';
import { looking } from './underground/actor-motion';
import { followCamera, project, sceneBoard, scenePosition } from './underground/projection';
import { prefersReducedMotion } from '../lib/device-tier';
import { glidePaceMs } from '../lib/glide-pace';
import { useSprintStyle } from '../lib/player-model';
import { usePlayerGaits, useWorldModelArtBase } from '../lib/sector-obstacles';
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
/** A sentry's facing in the words of the direction buttons, in INFIL_DIRS order. */
const FACING_TEXT = ['right', 'left', 'down', 'up'] as const;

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
    // The last step gives the player's bearing. Anything longer than one step is placed, and the camera with it.
    const [trail, setTrail] = useState({ from: run.pos, pos: run.pos });
    if (trail.pos !== run.pos) setTrail({ from: trail.pos, pos: run.pos });
    const stepX = x - trail.from % floor.width, stepY = y - Math.floor(trail.from / floor.width);
    const glide = Math.abs(stepX) + Math.abs(stepY) === 1 && !prefersReducedMotion();
    const artBase = useWorldModelArtBase(), playerGaits = usePlayerGaits(), sprintStyle = useSprintStyle();
    // On a slow link StrongholdAvatar slows its glide to the spacing of the steps. The camera and the sentries keep the same pace.
    const scene = useRef<HTMLDivElement>(null), pace = useRef(CELLAR_STEP_MS), movedAt = useRef(-Infinity), pressedAt = useRef(-Infinity);
    useLayoutEffect(() => {
        if (!glide) return;
        const now = performance.now();
        pace.current = glidePaceMs(pace.current, CELLAR_STEP_MS, now - movedAt.current);
        movedAt.current = now;
        scene.current?.style.setProperty('--cellar-step', `${pace.current}ms`);
    }, [run.pos, glide]);
    const inside = run.status === 'inside';
    const stoneReady = aiming && run.stones > 0;
    const move = (dx: number, dy: number) => {
        if (busy || !inside) return;
        if (stoneReady) { setAiming(false); throwStone(dx, dy); } else step(dx, dy);
    };
    /** Where something stands on a tile, `back` tiles toward its far edge. */
    const at = (cell: number, back = 0) => scenePosition(cell % floor.width + .5, Math.floor(cell / floor.width) + .5 - back, camera.tile);
    /** Nearer rows draw in front. */
    const depth = (cell: number) => 10 + Math.round(project(cell % floor.width, Math.floor(cell / floor.width)).y * 10);
    const figure = camera.tile * .93;

    return <div className="compact-compound" data-infiltration-board={run.status} data-state={run.alert === 'hunted' ? 'lockdown' : run.alert} data-pos={run.pos} data-steps={run.steps}
        onKeyDown={(event) => {
            if (event.altKey || event.metaKey || event.ctrlKey) return;
            const dir = keys[event.key];
            if (!dir || !inside) return;
            event.preventDefault(); event.stopPropagation();
            // A held key walks no faster than the figures do, or they fall behind and jump. A fresh press always counts.
            if (busy || (event.repeat && event.timeStamp - pressedAt.current < CELLAR_STEP_MS)) return;
            pressedAt.current = event.timeStamp;
            move(...dir);
        }}>
        <p role="status" data-infiltration-alert={run.alert}>Sentries: {ALERT_TEXT[run.alert]}. {run.hasLedger ? `You have the ${prize}.` : run.hasKey ? 'You have the key.' : 'You need the key.'} Seen {run.spotted} {run.spotted === 1 ? 'time' : 'times'}. Stones: {run.stones}.</p>
        <div ref={viewport} className="compact-viewport" tabIndex={0} role="region" aria-label={`${place} map`}>
            <div ref={scene} className="compact-scene grid-floor" data-angled="" data-glide={glide || undefined} style={sceneBoard(camera, floor.width, floor.height)}>
                {/* Fetched with the board, so the first sentry seen is not blank. */}
                <span hidden><ExpeditionActor kind="cellar-sentry" travel /><img src="/infiltration/sight-mark.webp" alt="" /></span>
                <UndergroundSectorTerrain tiles={tiles} width={floor.width} rooms={chambers} floor={1} known={known} visible={sight} camera={camera} theme="fortress" vault={false} features={layout.features} />
                {run.sites.filter((site) => !site.taken && sight.has(site.cell)).map((site) =>
                    site.kind === 'exit'
                        ? <Fragment key={site.kind}>
                            <span className="compact-player" data-infiltration-site={site.kind} style={{ ...at(site.cell, .3), width: camera.tile * .94, height: camera.tile * 1.42, zIndex: depth(site.cell) - 1 }}>
                                <img src="/infiltration/exit.webp" alt="" draggable={false} />
                            </span>
                            <span className="compact-marker compact-marker--backed" style={{ ...at(site.cell), zIndex: 999 }}>{SITE_TEXT[site.kind]}</span>
                        </Fragment>
                        : <span key={site.kind} className="compact-player" data-infiltration-site={site.kind} style={{ ...at(site.cell), width: camera.tile * .9, height: camera.tile * .9, zIndex: depth(site.cell) - 1 }}>
                            <img src={`/infiltration/${site.kind === 'box' ? 'strongbox' : site.kind}.webp`} alt={site.kind === 'ledger' ? prize : SITE_TEXT[site.kind]} draggable={false} />
                        </span>)}
                {/* One painted cell for each axis, turned round for the other way along it. */}
                {run.guards.flatMap((guard) => infilWatched(layout, guard, run.hasKey, guard.mode === 'hunt' ? INFIL_HUNT_SIGHT : INFIL_SIGHT)
                    .filter((cell) => sight.has(cell)).map((cell) => <span key={`${guard.id}:${cell}`} className="cellar-watched" aria-hidden="true" data-infiltration-watched={cell}
                        style={{ ...at(cell), width: camera.tile, height: camera.tile, backgroundPositionX: guard.facing > 1 ? '100%' : 0, rotate: guard.facing === 1 || guard.facing === 2 ? '180deg' : undefined }} />))}
                {run.guards.map((guard) => {
                    // A sentry who has caught the player shares the tile, so he stands to one side of it.
                    const aside = guard.pos === run.pos;
                    return <CellarSentry key={guard.id} guard={guard} x={guard.pos % floor.width + (aside ? .9 : .5)} y={Math.floor(guard.pos / floor.width) + (aside ? .22 : .5)}
                        tile={camera.tile} size={figure} pace={pace} zIndex={depth(guard.pos)}
                        label={`${guard.name}, ${guard.mode === 'hunt' ? 'hunting you' : guard.mode === 'patrol' ? 'on his round' : 'off his round'}, facing ${FACING_TEXT[guard.facing]}`} />;
                })}
                <span style={{ display: 'contents', '--cellar-row': depth(run.pos) + 1 } as CSSProperties}>
                    <StrongholdAvatar self tileX={x} tileY={y} tileSize={camera.tile} size={figure} stepMs={CELLAR_STEP_MS} gait="walk"
                        name={character?.name ?? 'You'} portrait={character?.avatarImage} artBase={artBase} playerGaits={playerGaits}
                        playerModel={character?.playerModel} starterWorldModel={character?.starterWorldModel} sprintStyle={sprintStyle}
                        {...(stepX || stepY ? looking(stepX, stepY) : {})} />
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
            <p className="hint">The pale arrows on the floor mark the tiles a sentry is watching. He sees {INFIL_SIGHT} tiles ahead of him, and {INFIL_HUNT_SIGHT} when he is hunting you. The forecast only knows the sentries you can see.</p>
        </>}
    </div>;
}
