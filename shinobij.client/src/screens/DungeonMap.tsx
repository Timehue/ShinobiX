import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { UndergroundSectorTerrain } from "../components/UndergroundSectorTerrain";
import { UndergroundAtmosphere } from "../components/UndergroundAtmosphere";
import { HollowGateAvatar } from "../features/hollowGate/HollowGateAvatar";
import { HOLLOW_GATE_STEP_MS } from "../features/hollowGate/use-hollow-gate-walk";
import { computeHollowGateVisible } from "../lib/hollow-gate-visibility";
import { findHollowGatePath } from "../lib/hollow-gate-path";
import { starterModel } from "../lib/player-model";
import { ExpeditionActor } from '../components/underground/ExpeditionActor';
import { ExpeditionHeading } from '../components/underground/ExpeditionUI';
import './dungeon-map.css';
import { attention, facesRight, nearbyFigure } from '../components/underground/actor-motion';
import { guardianFlank, lowerCaption, placeNames, project, sceneBoard, sceneCell, scenePosition } from '../components/underground/projection';
import { useExpeditionCamera } from '../components/underground/use-expedition-camera';
import { undergroundRooms } from "../lib/underground-sector-camera";
import type { Character, HollowGateShrineRun } from "../types/character";
import { elementalDungeonFloor, elementalFloorRoomAt, elementalFloorTiles, type ElementalRoom } from "../../../shared/elemental-dungeon-floor";

import { StormTemple, StormDrums } from '../components/StormTemple';
import { guardians } from '../components/trial-art';
import { stormTrials } from '../../../shared/storm-temple';
import { FurnaceCircuit } from '../components/FurnaceCircuit';
import { BellShrine } from '../components/BellShrine';
import { GaleMonastery } from '../components/GaleMonastery';
import { galeTrials } from '../../../shared/gale-monastery';
import { MasonSeal, MasonVault } from '../components/MasonVault';
import { vaultTrials } from '../../../shared/stone-vault';
import { shrineRounds } from '../../../shared/bell-shrine';
import { forgePhases } from '../../../shared/fox-furnace';
import { UndergroundJournal } from '../components/UndergroundJournal';
import { floorSpot, readFloorReply, type DungeonSpot as Spot } from '../lib/expedition-replies';
import { SealRelay } from '../components/SealRelay';
import { trailMembers } from '../components/underground/party-formation';
import { TrailFigures } from '../components/TrailFigures';
import type { RelayView } from '../../../shared/seal-relay';
import { playGameSfx } from '../lib/game-audio';
import { ELEMENTAL_DUNGEONS, isDungeonElement } from '../../../shared/elemental-dungeons';


const discoveries = {
    Lightning: { Trial: StormTemple, phaseKey: 'stormPhase', room: 'temple', action: 'storm', rounds: stormTrials.length,
        title: 'Storm Temple', guardian: guardians.Lightning.name, art: guardians.Lightning.art, pose: 'thunder-lynx', marker: 'lynx-marker', inspect: 'Inspect the thunder drums',
        route: 'Follow the copper path', record: 'View Lynx record', message: 'The guardian shortcut opens. A line of sparks leads to the Storm Temple.' },
    Earth: { Trial: MasonVault, phaseKey: 'vaultPhase', room: 'vault', action: 'vault', rounds: vaultTrials.length,
        title: 'Buried Fortress', guardian: guardians.Earth.name, art: guardians.Earth.art, pose: 'vault-mason', marker: 'mason-marker', inspect: 'Inspect the stone tortoise',
        route: 'Descend the stone ramp', record: 'View Mason record', message: 'The guardian shortcut opens. A stair descends beneath the carved shell.' },
    Wind: { Trial: GaleMonastery, phaseKey: 'galePhase', room: 'monastery', action: 'gale', rounds: galeTrials.length,
        title: 'Cloud Monastery', guardian: guardians.Wind.name, art: guardians.Wind.art, pose: 'gale-abbot', marker: 'abbot-marker', inspect: 'Inspect the feather fan',
        route: 'Cross the sky bridge', record: 'View Abbot record', message: 'The guardian shortcut opens. Ropes draw taut across the ravine.' },
    Water: { Trial: BellShrine, phaseKey: 'tidePhase', room: 'shrine', action: 'tide', rounds: shrineRounds,
        title: 'Sunken shrine', guardian: guardians.Water.name, art: guardians.Water.art, pose: 'bell-heron', marker: 'heron-marker', inspect: 'Inspect the bronze bell',
        route: 'Descend the drowned stair', record: 'View Heron record', message: 'The guardian shortcut opens. The falling tide reveals a stair to the sunken shrine.' },
    Fire: { Trial: FurnaceCircuit, phaseKey: 'kilnPhase', room: true, action: 'furnace', rounds: forgePhases.length,
        title: 'Hidden forge', guardian: 'Kiln Keeper', art: '/underground/kiln-sentinel-v1.webp', pose: 'kiln-sentinel', marker: '', inspect: 'Inspect the fox shrine',
        route: 'Walk to the forge', record: 'View Keeper record', message: 'The guardian shortcut opens. A second passage leads to the hidden forge.' },
} as const;

// Each elemental floor keeps its own stone, passage surfaces and markers.
const roomPainting = (element = "Fire", room: ElementalRoom | "passage") => `/underground/relic-${element.toLowerCase()}-${room}-v1.webp`;
const HALLS = { gate: 'Gate Hall', card: 'Card Chamber', beast: 'Beast Chamber', side: 'Ward Shrine', sanctum: 'Sanctum' };
const SEALS = [['card', 'Card'], ['beast', 'Beast'], ['sanctum', 'Warden']] as const;
const MARKER: Partial<Record<ElementalRoom, string>> = { card: "card", beast: "beast", side: "ward", sanctum: "sanctum" };
const markerPainting = (element = "Fire", marker: string) => `/underground/relic-${element.toLowerCase()}-marker-${marker}-v1.webp`;

async function postStep(body: Record<string, unknown>): Promise<Partial<Spot> & { error?: string }> {
    try {
        const response = await fetch("/api/dungeon/step", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body), signal: AbortSignal.timeout(12_000),
        });
        return readFloorReply(await response.json().catch(() => null), response.ok);
    } catch {
        return { error: "The dungeon could not be reached." };
    }
}

/**
 * The Elemental Relic Dungeon floor (shared/elemental-dungeon-floor.ts): walk
 * from the Gate hall to the room whose fight comes next. Every step is checked
 * by the server; a refused one snaps back to where the server says you stand.
 */
type DungeonMapProps = {
    character: Character;
    runToken: string;
    element?: string;
    /** The room whose fight comes next. */
    target: ElementalRoom;
    actionLabel: string;
    onArrive: () => void;
    onLeave: () => void;
};

export default function DungeonMap(props: DungeonMapProps) {
    // Remount the walk, fog and party together before showing a different run.
    return <DungeonRun key={JSON.stringify([props.character.name, props.runToken])} {...props} />;
}

function DungeonRun({ character, runToken, element, target, actionLabel, onArrive, onLeave }: DungeonMapProps) {
    const [spot, setSpot] = useState<Spot | null>(null);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [inspect, setInspect] = useState(false);
    const [party, setParty] = useState<RelayView | null>(null);
    const water = element === 'Water';
    const hasDiscovery = isDungeonElement(element);
    const secret = discoveries[hasDiscovery ? element : 'Fire'];
    const { Trial, phaseKey } = secret;
    const phase = spot?.[phaseKey] ?? 0;
    const discovery = hasDiscovery && phase > 0 && secret.room;
    const floor = useMemo(() => elementalDungeonFloor(runToken, spot?.floorVersion, spot?.shortcut, spot?.pattern, discovery), [runToken, spot?.floorVersion, spot?.shortcut, spot?.pattern, discovery]);
    const hiddenRoom = floor.temple ?? floor.vault ?? floor.monastery ?? floor.shrine ?? floor.forge;
    const copper = useMemo(() => {
        const parts = new Map<number, string>();
        const edge = (d: number) => d === 1 ? '64 32' : d === -1 ? '0 32' : d > 0 ? '32 64' : '32 0';
        if (floor.temple) floor.secretPath?.forEach((tile, i, path) => {
            if (floor.tiles[tile]?.roomId == null && i > 0 && i + 1 < path.length) {
                parts.set(tile, 'M' + edge(path[i - 1]! - tile) + 'L32 32L' + edge(path[i + 1]! - tile));
            }
        });
        return parts;
    }, [floor]);
    const spans = useMemo(() => {
        const parts = new Map<number, string>();
        if (floor.monastery) floor.secretPath?.forEach((tile, i, route) => {
            if (floor.tiles[tile]?.roomId == null) parts.set(tile, Math.abs(tile - route[i-1]!) === 1 ? 'across' : 'up');
        });
        return parts;
    }, [floor]);
    const [note, setNote] = useState("");
    const walking = useRef(false);
    const [route, setRoute] = useState<number[]>([]);
    const [moving, setMoving] = useState(false);
    const stop = useRef(false);
    const held = useRef<{ key: string; delta: number } | null>(null);
    const generation = useRef(0);
    const tiles = useMemo(() => elementalFloorTiles(floor, spot?.sanctumOpen ?? false), [floor, spot?.sanctumOpen]);

    useEffect(() => {
        let live = true;
        const currentRun = generation.current;
        void postStep({ playerName: character.name, runToken, action: "resume" }).then((data) => {
            if (!live) return;
            if (data.error || data.position == null) setNote(data.error || "The dungeon floor could not be loaded.");
            else setSpot(floorSpot(data));
        });
        return () => { live = false; generation.current = currentRun + 1; walking.current = false; };
    }, [character.name, runToken, loadAttempt]);

    useEffect(() => {
        const release = () => { held.current = null; };
        const pause = () => { if (document.hidden) { release(); stop.current = true; } };
        window.addEventListener('blur', release);
        document.addEventListener('visibilitychange', pause);
        return () => {
            window.removeEventListener('blur', release);
            document.removeEventListener('visibilitychange', pause);
        };
    }, []);

    const board = (position: number) => ({ width: floor.width, height: floor.height, tiles, playerX: position % floor.width, playerY: Math.floor(position / floor.width) }) as unknown as HollowGateShrineRun;
    const position = spot?.position ?? floor.spawn;
    const visible = useMemo(() => computeHollowGateVisible(board(position)), [tiles, position]); // eslint-disable-line react-hooks/exhaustive-deps
    // Explored-only fog: everything once seen from a tile the server says you stood on.
    const known = useMemo(() => {
        const out = new Set(visible);
        [...(spot?.visited ?? "")].forEach((bit, i) => { if (bit === "1") for (const cell of computeHollowGateVisible(board(i))) out.add(cell); });
        [...(party?.explored ?? "")].forEach((bit, i) => { if (bit === "1") out.add(i); });
        for (const i of floor.secretPath ?? []) out.add(i);
        return out;
    }, [spot?.visited, party?.explored, tiles, visible, floor]); // eslint-disable-line react-hooks/exhaustive-deps
    const hall = elementalFloorRoomAt(floor, position);
    const inTarget = hall === target;

    const sanctum = target === 'sanctum' && spot?.sanctumOpen && hasDiscovery ? ELEMENTAL_DUNGEONS[element] : undefined;
    const warden = sanctum ? floor.rooms.sanctum.anchor : -1;
    const stands = warden >= 0 && position !== warden && visible.has(warden);

    // A tap past the Warden routes around the occupied seal. A direct
    // approach ends at the last free step, then opens the introduction.
    function approach(index: number) {
        if (warden < 0) return findHollowGatePath(board(position), index, known);
        const clear = new Set(known);
        if (index !== warden) clear.delete(warden);
        const path = findHollowGatePath(board(position), index, clear);
        return index === warden && path ? path.slice(0, -1) : path;
    }

    function preview(index: number) {
        if (!spot || walking.current) return;
        setRoute(approach(index) ?? []);
    }

    async function walkTo(index: number, manual = false) {
        if (!manual) held.current = null;
        if (!spot || walking.current || document.hidden) return;
        const path = approach(index);
        const challenge = !manual && index === warden && warden >= 0;
        if (challenge && path?.length === 0 && inTarget) { onArrive(); return; }
        if (manual && index === warden) { held.current = null; return; }
        if (!path?.length || manual && path.length !== 1) return;
        walking.current = true;
        const started = generation.current;
        setMoving(true);
        stop.current = false;
        setRoute(path);
        setNote("");
        let from = spot.position;
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const pending = [...path];
        while (pending.length && !stop.current && !document.hidden) {
            const to = pending.shift()!;
            setRoute([...pending]);
            setSpot((s) => s && { ...s, position: to });
            // A fast reply must not advance the camera past the running figure.
            // Run the request and the stride together so a slow reply adds no extra wait.
            const [data] = await Promise.all([
                postStep({ playerName: character.name, runToken, requestId: `dstep-${from}-${to}-${crypto.randomUUID()}`, from, to }),
                manual || !motion.matches ? new Promise<void>(done => window.setTimeout(done, HOLLOW_GATE_STEP_MS)) : undefined,
            ]);
            if (generation.current !== started) return;
            if (data.error || data.position == null) {
                setNote(data.error || "That step was not allowed.");
                if (data.position != null) setSpot(s => floorSpot(data, s));
                else setSpot((s) => s && { ...s, position: from });
                break;
            }
            setSpot(s => floorSpot(data, s));
            if (data.position !== to) {
                setNote("Your position changed. Choose the next step from here.");
                break;
            }
            from = data.position;
            if (!stop.current && !document.hidden && elementalFloorRoomAt(floor, data.position) === target
                && (!sanctum || (challenge && !pending.length && data.position === to))) {
                walking.current = false;
                setMoving(false);
                setRoute([]);
                held.current = null;
                onArrive();
                return;
            }
            // Recheck the next cardinal step after every acknowledgement.
            // Holding a key cannot route around a wall or continue after release.
            if (manual && held.current && !stop.current) {
                const next = from + held.current.delta;
                const run = board(from);
                if (next !== warden && findHollowGatePath(run, next, computeHollowGateVisible(run))?.length === 1) pending.push(next);
            }
        }
        if (manual) held.current = null;
        setRoute([]);
        setMoving(false);
        walking.current = false;
    }

    // The side chamber's ward stone: 10% less damage from this dungeon's element in the boss fight.
    async function takeWard() {
        if (!spot || walking.current) return;
        walking.current = true;
        const started = generation.current;
        const data = await postStep({ playerName: character.name, runToken, action: "ward" });
        if (started !== generation.current) return;
        walking.current = false;
        if (data.error || data.position == null) { setNote(data.error || "The ward did not answer."); return; }
        setNote("");
        setSpot(s => floorSpot(data, s));
    }

    function onKey(event: React.KeyboardEvent) {
        if (event.key === 'Escape') { stop.current = true; held.current = null; setRoute([]); return; }
        if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
        const key = event.key.toLowerCase();
        const delta = { arrowup: -floor.width, w: -floor.width, arrowdown: floor.width, s: floor.width,
            arrowleft: -1, a: -1, arrowright: 1, d: 1 }[key];
        if (delta == null) return;
        event.preventDefault();
        if (event.repeat) return;
        if (event.isTrusted) held.current = { key, delta };
        void walkTo(position + delta, true);
    }

    const viewport = useRef<HTMLDivElement | null>(null);
    const [view, setView] = useState({ width: 0, height: 0 });
    useLayoutEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setView({ width: r.width, height: r.height }); });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const rooms = useMemo(() => undergroundRooms(tiles, floor.width), [tiles, floor.width]);
    const scene = hasDiscovery ? element : 'Fire';
    const { camera, zoom } = useExpeditionCamera(view, { tiles, width: floor.width, rooms, known },
        position % floor.width, Math.floor(position / floor.width), undefined, true, stands ? warden : -1);
    const tilePx = camera.tile;
    // Mount the controls on the back wall so no active floor centre falls
    // under their touch targets. A north doorway leaves the adjacent bay free.
    const mechanism = scenePosition(floor.rooms.gate.x + 4.65, floor.rooms.gate.y, tilePx);
    const shrineX = hiddenRoom ? hiddenRoom.x +
        (tiles[hiddenRoom.y * floor.width + hiddenRoom.x + 2]?.terrain === 'door' ? 1.25 : 2.5) : 0;
    const altar = hiddenRoom && scenePosition(shrineX, hiddenRoom.y + .28, tilePx);
    const roomArt = useMemo(() => {
        const art = Object.fromEntries((Object.keys(floor.rooms) as ElementalRoom[])
            .map((name) => [floor.rooms[name].id, roomPainting(element, name)]));
        if (hiddenRoom) art[hiddenRoom.id] = floor.temple ? '/underground/storm-temple-v1.webp'
            : floor.vault ? '/underground/earth-vault-v1.webp'
            : floor.monastery ? '/underground/gale-terrace-v1.webp' : roomPainting(element, 'side');
        return art;
    }, [floor, element, hiddenRoom]);
    const inGate = hall === 'gate';
    const inSecret = hiddenRoom && tiles[position]?.roomId === hiddenRoom.id;
    const shrine = inSecret ? hiddenRoom.y * floor.width + Math.floor(shrineX) : -1;
    const shrineLook = hiddenRoom && project(position % floor.width + .5 - shrineX, Math.floor(position / floor.width) + .22 - hiddenRoom.y);
    const terrace = useMemo(() => {
        const room = floor.temple ?? floor.vault ?? floor.monastery;
        return room && { id: room.id, south: floor.rooms.gate.y > room.y };
    }, [floor]);
    const onStair = tiles[position]?.roomId == null && floor.secretPath?.includes(position);
    const finished = phase === secret.rounds;
    const markers = (Object.keys(MARKER) as ElementalRoom[]).filter((name) => name === target || name === "side");
    const inSide = hall === "side";
    const focus = inSecret ? shrine : nearbyFigure(position, floor.width, markers
        .filter(name => name !== 'side' || !spot?.ward).map(name => floor.rooms[name].anchor).filter(i => visible.has(i)));
    const guard = stands ? warden : -1;
    const partners = trailMembers(party, tiles, position, floor.width, guard);
    const plates = placeNames(camera, floor.width, position, guard, partners);
    const seal = SEALS.findIndex(([room]) => target === room);
    const clue = {
        Lightning: 'Two silent drums bear the same crest. A spark jumps between their copper rims.',
        Earth: 'Grooves lead from a loose stone to a bronze plate engraved with a tortoise shell.',
        Wind: 'A torn pennant flutters above a coil of rope. Someone on the far cliff is pulling it taut.',
        Fire: 'Two cold flues flank a hollow wall. A fox mask is carved into the soot.',
        Water: 'A paper boat circles in the shallows. A bell tolls beneath the steps.',
    }[scene];

    return (
        <div className="card expedition-ui underground-world underground-world--cave dungeon-map" style={{ ["--hg-step-duration" as string]: HOLLOW_GATE_STEP_MS + "ms" }}>
            {!inspect && <header className="expedition-bar">
                <ExpeditionHeading icon={`element${scene}`} label={`${scene} Relic Dungeon · Seal ${seal + 1} / 3`}>
                    {inSecret ? secret.title : hall ? HALLS[hall] : 'Passage'}
                </ExpeditionHeading>
                <ol className="dungeon-seals" aria-label="Dungeon seals">
                    {SEALS.map(([room, title], i) => <li key={room} aria-current={target === room ? 'step' : undefined}
                        data-cleared={i < seal || undefined}>
                        <img src={markerPainting(scene, MARKER[room]!)} alt="" width="34" height="34" />
                        <span>{title}{i < seal && <span className="ui-sr-only"> cleared</span>}</span>
                    </li>)}
                </ol>
            </header>}
            {inspect && hasDiscovery && <Trial key={runToken + phase} token={runToken} phase={phase} onClose={() => setInspect(false)}
                onSubmit={async (turns: number[] | string[]) => {
                    const started = generation.current;
                    const data = await postStep({ playerName: character.name, runToken, action: secret.action, phase, turns });
                    if (generation.current !== started) return;
                    if (!data.error && data[phaseKey] !== phase + 1) return "The next round could not be confirmed. Try again.";
                    // A player can leave mid-request. Preserve any later steps.
                    if (data.position != null) setSpot(current => current && {
                        ...current, [phaseKey]: Math.max(current[phaseKey] ?? 0, data[phaseKey] ?? 0),
                        shortcut: current.shortcut || data.shortcut,
                    });
                    if (data.error && data[phaseKey] === phase) return data.error;
                    if (data.error && data.position == null) return data.error;
                    if (!data.error) playGameSfx('chapter-seal');
                    if (!phase || data.error) {
                        setNote(data.error ?? secret.message);
                        setInspect(false);
                    }
                }} />}
            <div className="hg-viewport" data-scene={scene} ref={viewport} style={{ display: inspect ? 'none' : undefined, ["--hg-bh" as string]: `${floor.height * tilePx}px` }}>
                {zoom}
                <div className="hg-board" data-angled="" data-tile-size={tilePx} role="grid" aria-label="Dungeon floor" tabIndex={0} onKeyDown={onKey}
                    onKeyUp={e => { if (e.key.toLowerCase() === held.current?.key) held.current = null; }}
                    onBlur={() => { held.current = null; }}
                    onPointerLeave={() => { if (!walking.current) setRoute([]); }}
                    style={sceneBoard(camera, floor.width, floor.height)}>
                    <UndergroundSectorTerrain tiles={tiles} width={floor.width} known={known} visible={visible} rooms={rooms}
                        theme={scene} camera={camera} floor={1}
                        roomArt={roomArt} terrace={terrace} passageArt={roomPainting(element, "passage")} />
                    <UndergroundAtmosphere tiles={tiles} visible={visible} width={floor.width} tilePx={tilePx}
                        player={position} theme={isDungeonElement(element) ? element : 'Crypt'} />
                    {tiles.map((tile, i) => tile.kind === "wall" || !known.has(i) ? null
                        : <div key={i} role="gridcell" aria-current={position === i ? 'location' : undefined} aria-label={i === warden && stands ? 'Approach ' + sanctum?.bossName : `Walk to ${i % floor.width}, ${Math.floor(i / floor.width)}`} onClick={() => void walkTo(i)}
                            onPointerEnter={event => { if (event.pointerType === 'mouse') preview(i); }}
                            className="dungeon-cell" style={sceneCell(i % floor.width, Math.floor(i / floor.width))}>
                            <span className="dungeon-ground" aria-hidden="true" data-route={route.includes(i) || undefined}
                            data-stair={water && tile.roomId == null && floor.secretPath?.includes(i) || undefined}
                            data-bridge={spans.get(i)}
                            data-ramp={floor.vault && tile.roomId == null && floor.secretPath?.includes(i) || undefined}
                            data-conduit={copper.has(i) || undefined}>
                            {copper.has(i) && <svg className="temple-wire" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                                <path d={copper.get(i)} stroke="#522b1b" strokeWidth="9"/>
                                <path d={copper.get(i)} stroke="#cd874a" strokeWidth="5"/>
                                <path d={copper.get(i)} stroke="#c7ebff" strokeWidth="2"/>
                                <circle cx="32" cy="32" r="7" fill="#4a3230" stroke="#dfac65" strokeWidth="2"/>
                                <circle cx="32" cy="32" r="3" fill="#b5eaff"/>
                            </svg>}
                            </span>
                            {markers.map(name => floor.rooms[name].anchor === i && <span key={name} className="dungeon-mark" data-site={name}
                                data-awake={visible.has(i) && (name === 'side' ? !spot?.ward && inSide : inTarget) || undefined}
                                data-spent={name === 'side' && spot?.ward || undefined} data-warden={stands && i === warden || undefined}>
                                <img className="hg-painted-prop" alt="" draggable={false} src={markerPainting(element, MARKER[name]!)} />
                                {i === warden && stands && sanctum && <>
                                    <img className="relic-guard" src={`/combat-actors/relic/${sanctum.element.toLowerCase()}-warden-idle.webp`} alt="" draggable={false} />
                                    <ExpeditionActor kind={'relic-' + sanctum.element.toLowerCase() + '-warden'} right={facesRight(i, position, floor.width)} />
                                    <b className="hg-cave-waypoint" data-below={lowerCaption(i, position, floor.width) || undefined}>{sanctum.bossName}</b>
                                </>}
                                <span className="scene-hit" aria-hidden="true" />
                            </span>)}
                        </div>)}
                    {inGate && element === 'Lightning' && spot?.floorVersion === 2 &&
                        <button type="button" className="temple-drums" disabled={!!phase || moving}
                            style={mechanism}
                            aria-label={phase ? 'Charged drums' : 'Inspect the silent drums'}
                            onClick={() => { if (!walking.current) setInspect(true); }}>
                            <StormDrums lit={!!phase} />
                        </button>}
                    {inGate && element === 'Earth' && spot?.floorVersion === 2 &&
                        <button type="button" className="mason-grooves" disabled={!!phase || moving}
                            style={mechanism}
                            aria-label={phase ? 'Sunken plate' : 'Inspect the bronze plate'}
                            onClick={() => { if (!walking.current) setInspect(true); }}>
                            <MasonSeal held={!!phase} />
                        </button>}
                    {hiddenRoom && inSecret && <button type="button" className={'kiln-marker ' + secret.marker} disabled={moving}
                        style={altar}
                        aria-label={secret.inspect} onClick={() => { if (!walking.current) setInspect(true); }}>
                        <img src={secret.art} alt="" />
                        <ExpeditionActor kind={secret.pose} right={shrineLook && shrineLook.x > 0} />
                    </button>}
                    <TrailFigures project={project} members={partners} plates={plates} focus={focus} width={floor.width} tilePx={tilePx} />
                    <HollowGateAvatar project={project} tileX={position % floor.width} tileY={Math.floor(position / floor.width)} tilePx={tilePx}
                        flank={stands ? guardianFlank(position, warden, floor.width) : undefined}
                        facing={attention(position, focus, floor.width)} artBase={null} modelKind={starterModel(character.avatarImage || "", character.starterWorldModel)} name={character.name} self />
                </div>
            </div>
            {!inspect && <div className="dungeon-orders">
                <div>
                    {!moving && sanctum && inTarget && <p role="status">
                        {sanctum.bossName} · Weak to {sanctum.weakTo}. Tap the Warden to approach or choose {actionLabel}.
                    </p>}
                    {note && <p role="status">{note}</p>}
                    {inGate && !moving && spot?.shortcut && !phase && <p role="status">Guardian passage open.</p>}
                    {!note && !moving && inGate && spot?.floorVersion === 2 && hasDiscovery && !phase && <p>{clue}</p>}
                    {!moving && inSecret && <p>Optional · {secret.guardian}</p>}
                    {!moving && !inTarget && !inSecret && !inSide && <p className="dungeon-goal">Next · {actionLabel}</p>}
                    {spot?.ward
                        ? <p role="status">Ward taken · You take 10% less {scene} damage in the boss fight.</p>
                        : inSide && <p>A ward stone stands here. Touch it to take 10% less {scene} damage in the boss fight.</p>}
                </div>
                <div className="expedition-actions">
                    {moving ? <button onClick={() => { stop.current = true; setRoute([]); }}>Stop walking</button>
                        : <button className="danger-button" onClick={() => { stop.current = true; onLeave(); }}>Leave</button>}
                    {!spot && note && <button onClick={() => { setNote(""); setLoadAttempt(n => n + 1); }}>Retry dungeon floor</button>}
                    {spot?.floorVersion === 2 && hasDiscovery && !phase && inGate && !moving &&
                        <button onClick={() => { if (!walking.current) setInspect(true); }}>Inspect {element} seals</button>}
                    {hiddenRoom && (inGate || onStair) && !moving && <button onClick={() => void walkTo(hiddenRoom.anchor)}>{secret.route}</button>}
                    {onStair && !moving && <button onClick={() => void walkTo(floor.spawn)}>Walk to Gate Hall</button>}
                    {inSecret && !moving && <>
                        <button onClick={() => setInspect(true)}>{finished ? secret.record : 'Challenge the ' + secret.guardian}</button>
                        <button onClick={() => void walkTo(floor.spawn)}>Walk to Gate Hall</button>
                    </>}
                    {inSide && !spot?.ward && <button onClick={() => void takeWard()}>Touch the ward</button>}
                    {inTarget && !moving && <button onClick={onArrive}>{actionLabel}</button>}
                </div>
            </div>}
            {spot?.floorVersion === 2 && character.activeDungeonRun?.entry === 'key' &&
                <div hidden={inspect}><SealRelay key={runToken} activity="dungeon" token={runToken} player={character.name}
                    onTrail={setParty} position={position} width={floor.width}
                    onClaim={() => setSpot(current => current && { ...current, shortcut: true })} /></div>}
            {!inspect && <UndergroundJournal character={character} />}
        </div>
    );
}
