import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { UndergroundSectorTerrain } from "../components/UndergroundSectorTerrain";
import { HollowGateAvatar } from "../features/hollowGate/HollowGateAvatar";
import { computeHollowGateVisible } from "../lib/hollow-gate-visibility";
import { findHollowGatePath } from "../lib/hollow-gate-path";
import { starterModel } from "../lib/player-model";
import { undergroundCamera, undergroundRooms, undergroundTileSize } from "../lib/underground-sector-camera";
import type { Character, HollowGateShrineRun } from "../types/character";
import { elementalDungeonFloor, elementalFloorRoomAt, elementalFloorTiles, type ElementalRoom } from "../../../shared/elemental-dungeon-floor";

type Spot = { position: number; visited: string; sanctumOpen: boolean; ward?: boolean };

// Each element paints its own five rooms and passage (scripts/gen-elemental-dungeon-art.mjs,
// repaints of the crypt rooms, so the doorways line up), and its own markers.
const roomPainting = (element = "Fire", room: ElementalRoom | "passage") => `/underground/relic-${element.toLowerCase()}-${room}-v1.webp`;
const MARKER: Partial<Record<ElementalRoom, string>> = { card: "card", beast: "beast", side: "ward", sanctum: "sanctum" };
const markerPainting = (element = "Fire", marker: string) => `/underground/relic-${element.toLowerCase()}-marker-${marker}-v1.webp`;
const spotOf = (data: Partial<Spot>): Spot => ({ position: data.position!, visited: data.visited ?? "", sanctumOpen: !!data.sanctumOpen, ward: !!data.ward });

async function postStep(body: Record<string, unknown>): Promise<Partial<Spot> & { error?: string }> {
    try {
        const response = await fetch("/api/dungeon/step", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        return await response.json().catch(() => ({ error: "The dungeon did not answer." }));
    } catch {
        return { error: "The dungeon could not be reached." };
    }
}

/**
 * The Elemental Relic Dungeon floor (shared/elemental-dungeon-floor.ts): walk
 * from the Gate hall to the room whose fight comes next. Every step is checked
 * by the server; a refused one snaps back to where the server says you stand.
 */
export default function DungeonMap({ character, runToken, element, target, actionLabel, onArrive, onLeave }: {
    character: Character;
    runToken: string;
    element?: string;
    /** The room whose fight comes next. */
    target: ElementalRoom;
    actionLabel: string;
    onArrive: () => void;
    onLeave: () => void;
}) {
    const floor = useMemo(() => elementalDungeonFloor(runToken), [runToken]);
    const [spot, setSpot] = useState<Spot | null>(null);
    const [note, setNote] = useState("");
    const walking = useRef(false);
    const tiles = useMemo(() => elementalFloorTiles(floor, spot?.sanctumOpen ?? false), [floor, spot?.sanctumOpen]);

    useEffect(() => {
        let live = true;
        void postStep({ playerName: character.name, runToken, action: "resume" }).then((data) => {
            if (!live) return;
            if (data.error || data.position == null) setNote(data.error || "The dungeon floor could not be loaded.");
            else setSpot(spotOf(data));
        });
        return () => { live = false; };
    }, [character.name, runToken]);

    const board = (position: number) => ({ width: floor.width, height: floor.height, tiles, playerX: position % floor.width, playerY: Math.floor(position / floor.width) }) as unknown as HollowGateShrineRun;
    const position = spot?.position ?? floor.spawn;
    const visible = useMemo(() => computeHollowGateVisible(board(position)), [tiles, position]); // eslint-disable-line react-hooks/exhaustive-deps
    // Explored-only fog: everything once seen from a tile the server says you stood on.
    const known = useMemo(() => {
        const out = new Set(visible);
        [...(spot?.visited ?? "")].forEach((bit, i) => { if (bit === "1") for (const cell of computeHollowGateVisible(board(i))) out.add(cell); });
        return out;
    }, [spot?.visited, tiles, visible]); // eslint-disable-line react-hooks/exhaustive-deps
    const inTarget = elementalFloorRoomAt(floor, position) === target;

    async function walkTo(index: number) {
        if (!spot || walking.current) return;
        const path = findHollowGatePath(board(spot.position), index, known);
        if (!path?.length) return;
        walking.current = true;
        setNote("");
        let from = spot.position;
        for (const to of path) {
            setSpot((s) => s && { ...s, position: to });
            const data = await postStep({ playerName: character.name, runToken, requestId: `dstep-${from}-${to}-${crypto.randomUUID()}`, from, to });
            if (data.error || data.position == null) {
                setNote(data.error || "That step was not allowed.");
                if (data.position != null) setSpot(spotOf(data));
                else setSpot((s) => s && { ...s, position: from });
                break;
            }
            setSpot(spotOf(data));
            from = data.position;
            if (elementalFloorRoomAt(floor, data.position) === target) { walking.current = false; onArrive(); return; }
        }
        walking.current = false;
    }

    // The side chamber's ward stone: 10% less damage from this dungeon's element in the boss fight.
    async function takeWard() {
        if (!spot || walking.current) return;
        walking.current = true;
        const data = await postStep({ playerName: character.name, runToken, action: "ward" });
        walking.current = false;
        if (data.error || data.position == null) { setNote(data.error || "The ward did not answer."); return; }
        setSpot(spotOf(data));
    }

    function onKey(event: React.KeyboardEvent) {
        const delta = { ArrowUp: -floor.width, ArrowDown: floor.width, ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (delta == null) return;
        event.preventDefault();
        void walkTo(position + delta);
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
    const tilePx = undergroundTileSize(view, rooms, "chamber");
    const camera = undergroundCamera({ view, width: floor.width, height: floor.height, tileSize: tilePx,
        playerX: position % floor.width, playerY: Math.floor(position / floor.width), room: rooms.get(tiles[position]?.roomId ?? -1) });
    const roomArt = useMemo(() => Object.fromEntries((Object.keys(floor.rooms) as ElementalRoom[])
        .map((name) => [floor.rooms[name].id, roomPainting(element, name)])), [floor, element]);
    const markers = (Object.keys(MARKER) as ElementalRoom[]).filter((name) => name === target || name === "side");
    const inSide = elementalFloorRoomAt(floor, position) === "side";
    const elementName = element || "Fire";

    return (
        <div className="card underground-world underground-world--cave dungeon-map">
            <div className="hg-viewport" ref={viewport} style={{ ["--hg-bh" as string]: `${floor.height * tilePx}px` }}>
                <div className="hg-cave-location"><b>Relic Dungeon</b><span>{inTarget ? actionLabel : `Find the room ahead: ${actionLabel}`}</span></div>
                <div className="hg-board" role="grid" aria-label="Dungeon floor" tabIndex={0} onKeyDown={onKey}
                    style={{ width: floor.width * tilePx, height: floor.height * tilePx, gridTemplateColumns: `repeat(${floor.width}, ${tilePx}px)`,
                        gridAutoRows: `${tilePx}px`, transform: `translate3d(${Math.round(camera.x)}px, ${Math.round(camera.y)}px, 0)`, ["--hg-tile" as string]: `${tilePx}px` }}>
                    <UndergroundSectorTerrain tiles={tiles} width={floor.width} height={floor.height} known={known} visible={visible} mode="cave"
                        roomArt={roomArt} passageArt={roomPainting(element, "passage")} />
                    {tiles.map((tile, i) => tile.kind === "wall" || !known.has(i) ? null
                        : <div key={i} role="gridcell" aria-label={`Walk to ${i % floor.width}, ${Math.floor(i / floor.width)}`} onClick={() => void walkTo(i)}
                            style={{ gridColumn: (i % floor.width) + 1, gridRow: Math.floor(i / floor.width) + 1, position: "relative", cursor: "pointer" }}>
                            {markers.some((name) => floor.rooms[name].anchor === i) && <img className="hg-painted-prop" alt="" draggable={false}
                                src={markerPainting(element, MARKER[markers.find((name) => floor.rooms[name].anchor === i)!]!)} />}
                        </div>)}
                    <HollowGateAvatar tileX={position % floor.width} tileY={Math.floor(position / floor.width)} tilePx={tilePx}
                        artBase={null} modelKind={starterModel(character.avatarImage || "", character.starterWorldModel)} name={character.name} self />
                </div>
            </div>
            {note && <p className="hint" role="status">{note}</p>}
            {spot?.ward
                ? <p className="hint" role="status">Ward taken: you take 10% less {elementName} damage in the boss fight.</p>
                : inSide && <p className="hint">A ward stone stands here. Touch it to take 10% less {elementName} damage in the boss fight.</p>}
            <div className="menu vn-decision-controls">
                <button className="danger-button" onClick={onLeave}>Leave</button>
                {inSide && !spot?.ward && <button className="admin-button" onClick={() => void takeWard()}>Touch the ward</button>}
                {inTarget && <button className="admin-button" onClick={onArrive}>{actionLabel}</button>}
            </div>
        </div>
    );
}
