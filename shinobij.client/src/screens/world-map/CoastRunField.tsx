import { memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react';
import type { CoastFloor, CoastStair, CoastStation } from '../../../../shared/coast-world-rules';
import type { Character } from '../../types/character';
import type { CoastExpeditionRunView } from '../../lib/coast-expedition-api';
import { coastWalkLabel } from '../../lib/coast-run-floor';
import { useWorldModelArtBase } from '../../lib/sector-obstacles';
import { useSprintStyle } from '../../lib/player-model';
import { WorldRunButton } from '../../components/WorldRunButton';
import { StrongholdAvatar as ExpeditionTraveler } from '../../features/hushInfiltration/StrongholdAvatar';
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import { coastActor } from '../../components/underground/coast-cast';
import { ExpeditionActor } from '../../components/underground/ExpeditionActor';
import { ExpeditionDirections } from '../../components/underground/ExpeditionDirections';
import { attention, stride } from '../../components/underground/actor-motion';
import { project, sceneBoard } from '../../components/underground/projection';
import { GRID, col, row, pathTo } from './coast-grid';
import { cutout } from './coast-run-art';
import { coastCallout, coastCamera, coastLineup, coastPick, coastScene, foot, type CoastScene } from './coast-run-scene';
import { useCoastRunWalk } from './use-coast-run-walk';
import { CoastRunTerrain } from './CoastRunTerrain';
import '../../components/underground/perspective.css';
import '../../components/underground/expedition-ui.css';
import './coast-run.css';

const foes: Record<string, string> = {
    archer: 'underground-patrol', nightblade: 'underground-night-ninja', bandit: 'underground-bandit',
    brute: 'hollow-warden', blocker: 'stormveil-defender', acolyte: 'moonshadow-defender',
    ravager: 'ashenleaf-defender', warden: 'frostfang-defender',
};

type Visit = CoastExpeditionRunView | { stage: 'scout'; expedition: string; name: string; nextFight?: never; keeper?: never };
export type CoastFieldWalk = (destination: CoastStation | number) => void;

type Point = { x: number; y: number };
function place(p: Point, tile: number, size: number, layer = 0) {
    return { left: p.x * tile, top: p.y * tile, width: tile * size, height: tile * size,
        zIndex: 160 + Math.round(p.y * 10) + layer };
}

const Landscape = memo(function Landscape({ scene, tile }: { scene: CoastScene; tile: number }) {
    return <>
        <CoastRunTerrain scene={scene} tile={tile} />
        {scene.scenery.map((tree, i) => <span aria-hidden="true" key={i} className="cr-piece cr-foliage"
            data-mirror={tree.mirror || undefined} data-kind={tree.art}
            style={{ ...place(tree.at, tile, tree.size), ...cutout(tree.art) }} />)}
    </>;
});

function Encounter({ seat, position, tile, run, rank, locked, approach }: {
    seat: number; position: number; tile: number; run: Visit; rank: number;
    locked: boolean; approach: () => void;
}) {
    const enemy = run.nextFight;
    const support = rank >= (enemy?.count ?? 1);
    const boss = run.stage === 'champion' && rank === 0;
    const at = foot(seat);
    const right = foot(position).x > at.x;
    const fallback = !enemy ? 'underground-wayfarer' : enemy.name === 'Relay Courier' ? 'courier'
        : foes[enemy.visual ?? ''] ?? 'underground-patrol';
    const kind = !enemy ? 'coast-hagino'
        : coastActor(run.expedition, boss ? 'champion' : enemy.key ?? '', support) ?? fallback;
    const near = Math.hypot(col(position) - col(seat), row(position) - row(seat)) <= 3;
    const actor = useRef<HTMLButtonElement>(null);
    const previous = useRef(seat);
    useLayoutEffect(() => {
        const node = actor.current!;
        const dx = col(seat) - col(previous.current), dy = row(seat) - row(previous.current);
        previous.current = seat;
        if (boss || (!dx && !dy) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        node.classList.add('is-walking');
        const start = performance.now();
        let frame = 0, phase = 0, last = 0;
        const step = (now: number) => {
            const t = Math.min(1, (now - start) / 310);
            phase = stride(node, phase, dx, dy, (t - last) * 4 / 3);
            last = t;
            if (t < 1) frame = requestAnimationFrame(step);
            else node.classList.remove('is-walking');
        };
        frame = requestAnimationFrame(step);
        return () => { cancelAnimationFrame(frame); node.classList.remove('is-walking'); };
    }, [boss, seat]);
    return <button type="button" ref={actor} className="cr-encounter" disabled={locked} tabIndex={-1}
        aria-label={'Approach ' + (support ? 'reinforcement' : enemy?.name ?? run.keeper)} onClick={approach} data-near={near || undefined} data-boss={boss || undefined}
        style={place(at, tile, boss ? 1.56 : rank ? 1 : 1.15, 32)} data-seat={seat}>
        {boss ? <img className="cr-master" alt="" src={'/coast/bosses/' + kind + '-idle.webp'} draggable={false} />
            : <WorldStandingFigure className="cr-master" kind={fallback} />}
        <ExpeditionActor kind={kind} seed={run.expedition + rank} travel={!boss} right={right}
            away={near && foot(position).y < at.y - .45} />
    </button>;
}

const weather = Array.from({ length: 23 }, (_, i) => ({
    left: ((i * 31) % 98) + '%',
    animationDelay: -(i * 2.79) + 's',
    '--drift': ((i % 5) * 1.31 + 4.4) + 's',
    '--wind': ((i % 9) * 13 - 71) + 'px',
} as CSSProperties));

export type CoastFieldProps = {
    floor: CoastFloor; level: number; initial?: number; target?: CoastStation;
    player: Character; avatar?: string | null; run: Visit;
    locked: boolean; here: boolean; inspect: (station?: CoastStation) => void; exit: () => void;
    openChoices: () => void;
    navigation: Ref<CoastFieldWalk>;
    onStair?: (stair: CoastStair) => void;
    observation?: string;
};

export default function CoastRunField({ floor, level, initial, target, player, avatar, run,
    locked, here, inspect, exit, openChoices, navigation, onStair, observation }: CoastFieldProps) {
    const area = useRef<HTMLDivElement>(null), board = useRef<HTMLDivElement>(null);
    const [wide, setWide] = useState(false);
    const [size, setSize] = useState({ w: 640, h: 540 });
    const scene = useMemo(() => coastScene(floor, run.expedition, level), [floor, run.expedition, level]);
    const { walk, move, walking, gait, key, path, tile: position, stepMs, stop,
        hint, timers, onRunWindow, gaits } = useCoastRunWalk({ floor, initial, target, inspect, locked, exit, onStair });
    const artBase = useWorldModelArtBase();
    const sprintStyle = useSprintStyle();
    const marked = scene.posts.find(p => p.tile === target?.approach);
    const camera = coastCamera(size, position, scene, wide, marked);
    const tile = camera.tile;
    useLayoutEffect(() => {
        const node = area.current!;
        const measure = () => setSize({ w: node.clientWidth, h: node.clientHeight });
        const resize = new ResizeObserver(measure);
        resize.observe(node);
        measure();
        return () => resize.disconnect();
    }, []);
    const stopName = target?.name;
    useLayoutEffect(() => {
        const node = area.current!;
        const layout = node.closest('.cr-layout');
        const panel = layout?.querySelector('.coast-site-body');
        const sheet = layout?.closest('.coast-site-sheet');
        if (!here) {
            if (panel) panel.scrollTop = 0;
            if (sheet) sheet.scrollTop = 0;
            node.focus({ preventScroll: true });
        }
    }, [stopName, here, run.stage]);
    const call = run.nextFight?.name ?? (run.stage === 'route' ? 'Choose a route'
        : run.stage === 'shrine' ? 'Shrine Blessing' : run.keeper + ' · Checkpoint');
    const onward = onStair && (floor.stairs.find(step => step.to > level) ?? floor.stairs[0]);
    const objective = run.stage !== 'scout' && target
        ? coastWalkLabel(run.stage, run.trial, target.name, run.nextFight?.name) : onward?.label;
    const seats = marked && target && (run.nextFight || run.stage === 'route' || run.stage.startsWith('check'))
        ? coastLineup(scene, marked.tile, position, (run.nextFight?.count ?? 1) + (run.nextFight?.extra ?? 0), run.stage === 'champion') : [];
    const label = marked && coastCallout(camera, position, marked, seats, run.stage === 'champion');
    const onScreen = (p: Point) => {
        const x = camera.x + p.x * tile, y = camera.y + p.y * tile;
        return wide || (x > 18 && x < size.w - 18 && y > 74 && y < size.h - 12);
    };
    const goal = target?.approach ?? onward?.tile;
    const lead = goal !== undefined && !here ? pathTo(floor.mask, position, goal) : undefined;
    const distance = lead?.length;
    const points = walking ? path : lead?.slice(0, wide ? undefined : 3);
    const floorArt = floor.art?.startsWith('/') ? floor.art : '/coast-map/' + floor.art;
    function travel(station: CoastStation | number) {
        if (here && station === target) { openChoices(); return; }
        area.current?.focus({ preventScroll: true });
        if (typeof station === 'number') walk(station);
        else walk(station.approach, station);
    }
    useImperativeHandle(navigation, () => station => {
        const node = area.current;
        const sheet = node?.closest('.coast-site-sheet');
        if (sheet) sheet.scrollTop = 0;
        travel(station);
    });
    return <div className="cr-field" onKeyDown={key} data-expedition={run.expedition} data-weather={scene.art.weather} data-act={level + 1}>
        <div className="cr-rostrum">
            <div className="cr-view" ref={area} role="application" tabIndex={0} data-angled=""
                aria-label={floor.title + '. Use arrow keys or WASD to walk and Enter to inspect.'}
                data-position={position} data-panning={walking || undefined} data-overview={wide || undefined} data-scene={scene.art.verge === 'river' ? 'Water' : 'Coast'}
                onClick={event => {
                    if (!board.current || (event.target as Element).closest('button')) return;
                    const rect = board.current.getBoundingClientRect();
                    const to = coastPick(event.clientX - rect.left, event.clientY - rect.top, tile);
                    area.current?.focus({ preventScroll: true });
                    walk(to);
                }}>
                {floor.art && <div className="cr-backdrop" style={{ backgroundImage: 'url(' + floorArt + ')' }} />}
                <div ref={board} className="cr-board" data-path={scene.art.path} data-pacing={gait}
                    style={{ ...sceneBoard(camera, GRID, GRID), '--cr-step': stepMs + 'ms' } as CSSProperties}>
                    <Landscape scene={scene} tile={tile} />
                    {floor.doors.map(door => <button type="button" className="cr-exit" key={door} style={place(foot(door), tile, .76, 7)}
                        tabIndex={onScreen(foot(door)) ? 0 : -1} disabled={locked} aria-label="Walk to the exit" title="Return to the gate" onClick={() => walk(door)}>
                        <svg width="29" height="29" viewBox="0 0 30 30" aria-hidden="true">
                            <path d="m7 6 8 6 8-6M7 15l8 6 8-6" fill="none" stroke="currentColor" strokeWidth="3" />
                        </svg>
                    </button>)}
                    {onStair && floor.stairs.map(step => <button type="button" className="cr-exit cr-stair" key={step.tile}
                        data-direction={step.to > level ? 'forward' : 'back'} style={place(foot(step.tile), tile, .86, 7)}
                        tabIndex={onScreen(foot(step.tile)) ? 0 : -1} disabled={locked} aria-label={step.label} title={step.label}
                        onClick={() => travel(step.tile)}>
                        <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
                            <path d="m9 12 9 6 9-6M9 20l9 6 9-6" fill="none" stroke="#06141b" strokeWidth="6" />
                            <path d="m9 12 9 6 9-6M9 20l9 6 9-6" fill="none" stroke="currentColor" strokeWidth="3" />
                        </svg>
                    </button>)}
                    {points?.map((to, i) => {
                        const from = points[i - 1] ?? position;
                        const p = project(col(to) - col(from), row(to) - row(from));
                        return <i key={to} className="cr-step" aria-hidden="true" style={{
                            ...place(foot(to), tile, .13, -130), transform: 'translate(-50%, -50%) rotate(' + (Math.atan2(p.y, p.x) + Math.PI / 4) + 'rad)',
                        }} />;
                    })}
                    {scene.posts.map((post, i) => {
                        const spot = floor.stations[i]!, active = post === marked;
                        const near = Math.hypot(col(position) - col(post.tile), row(position) - row(post.tile)) <= 4;
                        return <button type="button" key={spot.name} disabled={locked} title={spot.name}
                            className="cr-post" tabIndex={onScreen(post.at) ? 0 : -1} aria-label={spot.name} data-kind={post.art}
                            data-target={active || undefined} data-near={near || undefined} aria-current={active ? 'step' : undefined}
                            style={place(post.at, tile, post.size)} onClick={() => travel(spot)}>
                            <span className="cr-piece" style={cutout(post.art)} />
                        </button>;
                    })}
                    {marked && target && !here && <button type="button" tabIndex={-1} className="cr-goal" aria-label={call + ' at ' + target.name} title={call}
                        disabled={locked} onClick={() => travel(target)} style={place(foot(marked.tile), tile, .93, 40)}>
                        <span aria-hidden="true" />
                    </button>}
                    {target && seats.map((seat, i) => <Encounter key={i} seat={seat} locked={locked}
                        approach={() => travel(target)} position={position} tile={tile} run={run} rank={i} />)}
                    <ExpeditionTraveler tileX={col(position)} tileY={row(position)} tileSize={tile} size={tile * .93}
                        name={player.name} portrait={avatar} self tile={position} gait={gait}
                        stepMs={stepMs} artBase={artBase} playerGaits={gaits}
                        playerModel={player.playerModel} starterWorldModel={player.starterWorldModel} sprintStyle={sprintStyle}
                        {...(marked ? attention(position, seats[0] ?? marked.tile, GRID) : {})} />
                </div>
                {label && target && <button type="button" className="cr-post-label" disabled={locked} tabIndex={-1}
                    style={{ left: label.left, top: label.top }} onClick={() => travel(target)} data-far={label.pinned || undefined}>
                    <span>{label.pinned && <i style={{ transform: 'rotate(' + label.angle + 'rad)' }} />} {call}</span>
                </button>}
                <div className="cr-weather" aria-hidden="true">{weather.map((style, i) => <i key={i} style={style} />)}</div>
            </div>
            <div className="cr-place"><small>{run.name} · {level + 1} / 3</small><strong>{floor.title}</strong></div>
            <button type="button" className="cr-zoom" aria-label={wide ? 'Zoom in on path' : 'Zoom out to whole floor'}
                title={wide ? 'Zoom in' : 'Zoom out'} onClick={() => setWide(!wide)}>
                <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" fill="none" strokeWidth="1.8" aria-hidden="true">
                    <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6M6 10h8" />{wide && <path d="M10 6v8" />}
                </svg>
            </button>
            {(hint || observation) && <div className="cr-hint" role="status">{hint || observation}</div>}
        </div>
        <div className="cr-controls">
            <ExpeditionDirections className="cr-directions" disabled={locked} move={move} />
            {gaits && <WorldRunButton timers={timers} onWindow={onRunWindow} />}
            {(target || onward) && <button type="button" className="cr-next" disabled={locked}
                aria-label={walking ? 'Stop walking' : here ? 'View ' + call : objective}
                onClick={() => walking ? stop() : travel(target ?? onward!.tile)}>
                <strong>{walking ? 'Stop walking' : here ? call : objective}</strong>
                {!walking && distance !== undefined && distance > 0 && <small>{distance} {distance === 1 ? 'step' : 'steps'}</small>}
            </button>}
        </div>
    </div>;
}
