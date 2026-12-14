import type { RiftBreachSite } from '../../lib/rift-breach-layout';
import type { UndergroundRoom } from '../../lib/underground-sector-camera';

export type ScenePlan = {
    tiles: readonly { terrain?: string; kind: string; roomId?: number | null }[];
    width: number;
    rooms: ReadonlyMap<number, UndergroundRoom>;
    visible: ReadonlySet<number>;
    known: ReadonlySet<number>;
    floor: number;
    breaches?: readonly RiftBreachSite[];
};

export type Site = { x: number; y: number; lit: boolean };
export type Edge = Site & {
    side: number;
    role: 'stone' | 'bars' | 'gate' | 'rail' | 'breach' | 'parapet';
    lamp: boolean;
    joined: boolean;
};
export const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

/** A doorway casts light one pace into an already explored passage.
 * Crossing back and forth over its sill therefore reuses the same masonry.
 * Occupants, events and target selection still use actual player sight. */
export function doorLight(tiles: ScenePlan['tiles'], width: number, known: ReadonlySet<number>, visible: ReadonlySet<number>) {
    const light = new Set(visible);
    for (const i of visible) {
        if (tiles[i]?.terrain !== 'door') continue;
        for (const [dx, dy] of directions) {
            const n = i + dx + dy * width;
            if (i % width + dx >= 0 && i % width + dx < width && known.has(n) && tiles[n]?.terrain === 'corridor_floor') light.add(n);
        }
    }
    return light;
}

/** Every room and corridor is built from exposed edges of the sealed board.
 * A single visible threshold must never describe the room at its other end. */
export function buildArchitecture({ tiles, rooms, width, visible, known, floor, breaches }: ScenePlan) {
    const index = (x: number, y: number) => x < 0 || x >= width ? -1 : y * width + x;
    const solid = (i: number) => !tiles[i] || tiles[i].terrain === 'wall' || tiles[i].kind === 'wall';
    const edges: Edge[] = [], seals: Site[] = [];
    const floors: (Site & { bridge: 'x' | 'y' | null })[] = [];
    const fog: (Site & { side: number })[] = [];
    const chambers = new Set<number>();
    // Only fully discovered boundary stone can sink under a Rift. Its rim
    // occupies the same cells used by the signpost and its rising energy.
    const broken = new Set(breaches?.filter(s => s.cells.every(i => known.has(i))).flatMap(s => s.cells));
    const sockets = new Map<number, number>();
    const halls = new Map<number, number>();
    for (const [id, r] of rooms) {
        const cy = r.y + Math.floor(r.height / 2);
        if (!known.has(index(r.x + Math.floor(r.width / 2), cy))) continue;
        let explored = true;
        for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x; x < r.x + r.width; x++) {
            const i = index(x, y);
            if (tiles[i]?.roomId === id && !solid(i) && !known.has(i)) explored = false;
        }
        if (!explored) continue;
        chambers.add(id);
        const centers = r.width === 15 ? [r.x + 3, r.x + 11] : [r.x + Math.floor(r.width / 2)];
        if (centers.length > 1) halls.set(id, r.x + 7);
        for (const cx of centers) {
            seals.push({ x: cx + .5, y: cy + .5, lit: visible.has(index(cx, cy)) });
            sockets.set(index(cx, r.y), 0);
            sockets.set(index(cx, r.y + r.height - 1), 2);
        }
        sockets.set(index(r.x + r.width - 1, cy), 1);
        sockets.set(index(r.x, cy), 3);
    }

    for (const i of known) {
        if (solid(i)) continue;
        const x = i % width, y = Math.floor(i / width), lit = visible.has(i);
        const t = tiles[i], hall = halls.get(t.roomId ?? -1);
        const bridge = t.terrain === 'corridor_floor'
            ? ([i - width, i + width].some(c => known.has(c) && !solid(c)) ? 'y' : 'x')
            : hall !== undefined && Math.abs(x - hall) <= 1 ? 'x' : null;
        floors.push({ x, y, lit, bridge });
        const door = sockets.get(i);
        for (const [side, [dx, dy]] of directions.entries()) {
            const n = index(x + dx, y + dy);
            const opening = t.terrain === 'door' && door === side;
            if (!opening && !solid(n)) {
                // Let a partial glimpse of the next room fall away into mist.
                // Apply the fade to the explored tile, never its unknown neighbour.
                if (!known.has(n)) fog.push({ x: x + .5 + dx / 2, y: y + .5 + dy / 2, side, lit });
                continue;
            }
            // A blocked socket gets one recessed cell front instead of three
            // overlapping walls. Broken secret doors follow the new terrain.
            const socket = sockets.get(n);
            if (socket !== undefined && socket !== side && solid(n)) continue;
            // In this projection the high north and west courses extend over
            // the bridge one step northwest. Cut that return to parapet height
            // only once the player knows the approach behind it.
            const behind = index(x - 1, y - 1);
            const low = (side === 0 || side === 3) && known.has(behind) && !solid(behind)
                && tiles[behind].terrain === 'corridor_floor';
            const role = opening ? 'gate' : broken.has(n) ? 'breach' : socket === side ? 'bars'
                : bridge ? 'rail' : low ? 'parapet' : 'stone';
            const room = t.roomId == null ? undefined : rooms.get(t.roomId);
            const lamp = role === 'stone' && !!room && t.roomId != null && chambers.has(t.roomId)
                && (side % 2 === 0 ? (x - room.x) % 4 === (floor % 2 ? 1 : 2) : y - room.y === 1);
            edges.push({ x: x + .5 + dx / 2, y: y + .5 + dy / 2, side, role, lit, lamp, joined: opening && known.has(n) });
        }
    }
    // Walking reorders the Set by sight. Stable board order keeps the same
    // finished surface while the party moves within the same chamber.
    const signature = tiles.map((t, i) => known.has(i) && !solid(i)
        ? (visible.has(i) ? '+' : '-') + t.terrain + t.roomId : '.').join('') + '/' + [...broken].join(',');
    return { floors, edges, seals, chambers, fog, signature };
}
