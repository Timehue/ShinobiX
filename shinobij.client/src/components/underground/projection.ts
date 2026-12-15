import type { ScenePlan } from './architecture';
import type { UndergroundRoom } from '../../lib/underground-sector-camera';

// Orthographic camera. X and Y are board coordinates, Z is height above
// the walking plane. One camera basis drives masonry, actors and hit targets.
const yaw = Math.PI / 6;
const cos = Math.cos(yaw), sin = Math.sin(yaw);
const pitch = .64, rise = Math.sqrt(1 - pitch * pitch);
export const ground = [cos, sin * pitch, -sin, cos * pitch] as const;

export function project(x: number, y: number, z = 0) {
    return { x: cos * x - sin * y, y: (sin * x + cos * y) * pitch - rise * z };
}

export const planeTransform = `matrix(${ground},0,0)`;
export type Viewport = { w: number; h: number };
export type Camera = Viewport & { x: number; y: number; tile: number };

/** Use the same overscan window for the projected art and canvas layers. */
export function sceneWindow({ x, y, tile, w, h }: Camera) {
    const left = Math.floor(-x / tile / 3) * 3 - 2;
    const top = Math.floor(-y / tile / 3) * 3 - 2;
    return { left, top, width: Math.ceil(w / tile) + 7, height: Math.ceil(h / tile) + 7 };
}

/** Keep upright props in their own stacking order. The selectable footprint
 * is a projected parallelogram defined by the same ground matrix. */
export function sceneCell(x: number, y: number) {
    const p = project(x + .5, y + .5);
    return {
        gridColumn: x + 1, gridRow: y + 1,
        transform: `translate(${(p.x - x - .5) * 100}%,${(p.y - y - .5) * 100}%)`,
        zIndex: 2 + Math.round(p.y * 10),
    };
}

export function scenePosition(x: number, y: number, tile: number, z = 0) {
    const p = project(x, y, z);
    return { left: p.x * tile, top: p.y * tile };
}

export function sceneBoard({ x, y, tile }: Camera, width: number, height: number) {
    return {
        width: width * tile, height: height * tile, gridTemplateColumns: `repeat(${width}, ${tile}px)`,
        gridAutoRows: `${tile}px`, transform: `translate3d(${x}px,${y}px,0)`,
        ['--ground-plane' as string]: planeTransform, ['--hg-tile' as string]: `${tile}px`,
    };
}

/** Fit the entire projected stronghold including its tallest roofs. */
export function mapCamera(vp: Viewport, width: number, height: number, area?: ReturnType<typeof exploredCenter>): Camera {
    if (area) {
        // Reserve space for the overview controls above and below the map.
        const free = vp.h - Math.min(134, vp.h * .33);
        const tile = Math.max(1, Math.min(58, (vp.w - 16) / (area.width + 2.7), free / (area.height + 3.6)));
        return { ...vp, tile, x: Math.round(vp.w / 2 - area.x * tile), y: Math.round(vp.h / 2 - (area.y - .58) * tile) };
    }
    const tile = Math.max(1, Math.min(vp.w / (cos * width + sin * height + 1),
        vp.h / ((sin * width + cos * height) * pitch + 2)));
    const center = project(width / 2, height / 2, .35);
    return { ...vp, tile, x: Math.round(vp.w / 2 - center.x * tile), y: Math.round(vp.h / 2 - center.y * tile) };
}


/** Frame the explored route in screen space. Walls and hidden rooms
 * cannot pull the wide camera away from the path the party has seen. */
export function exploredCenter(tiles: ScenePlan['tiles'], width: number, known: ReadonlySet<number>) {
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (const i of known) {
        if (!tiles[i] || tiles[i].terrain === 'wall' || tiles[i].kind === 'wall') continue;
        const p = project(i % width + .5, Math.floor(i / width) + .5);
        l = Math.min(l, p.x);
        r = Math.max(r, p.x);
        t = Math.min(t, p.y);
        b = Math.max(b, p.y);
    }
    return l <= r ? { x: (l + r) / 2, y: (t + b) / 2, width: r - l, height: b - t } : undefined;
}

/** Follow the party through long galleries. On a phone keep the neighbouring
 * squares in reach, even if that means cropping the far end of a chamber.
 * Looking further out always retains the player's position as the focus. */
export function followCamera(vp: Viewport, x: number, y: number, room: UndergroundRoom | undefined,
    wide: boolean, overview?: { x: number; y: number }, landmark?: { x: number; y: number }, hall = false): Camera {
    const compact = vp.w < 620;
    // Keep the board in one pixel scale throughout a route. Changing tile
    // size at a doorway moves every foot before the camera can pan with it.
    const longHall = hall && !compact && wide;
    const tile = Math.round(Math.min(108, Math.max(compact ? 51 : 46,
        Math.min(vp.w / (compact ? 6.62 : longHall ? 17.28 : 8.4), vp.h / (longHall ? 10.04 : 7.72)))) * (wide ? .59 : 1));
    const player = project(x + .5, y + .5);
    const roomCenter = room ? project(room.x + room.width / 2, room.y + room.height / 2) : player;
    const focus = landmark && !wide ? project(landmark.x, landmark.y) : null;
    const center = wide && overview ? overview : focus
        ? { x: roomCenter.x * .78 + focus.x * .22, y: roomCenter.y * .78 + focus.y * .22 }
        : roomCenter;
    // Let the runner move within a chamber. Near a relic doorway give the
    // camera back to the runner before the room centre changes or disappears.
    const pull = hall && room && !wide ? Math.max(0, 1 - Math.hypot(
        room.x + room.width / 2 - x - .5, room.y + room.height / 2 - y - .5) / 3) : 1;
    const axis = (size: number, focus: number, actor: number, limit: number, margin: number) => {
        const range = Math.max(0, Math.min(size * limit, size / 2 - tile * margin));
        return Math.round(size / 2 - actor * tile + Math.max(-range, Math.min(range, (actor - focus) * tile * pull)));
    };
    return {
        ...vp, tile,
        x: axis(vp.w, center.x, player.x, wide ? .33 : compact ? .18 : .27, 1.55),
        y: axis(vp.h, center.y, player.y, .28, 2.12) + Math.round(tile * .23),
    };
}

/** On a narrow screen a long gallery can hide the guardian behind the bottom
 * controls. Ease the focus toward the encounter as the player draws near. */
export function frameEncounter(camera: Camera, x: number, y: number, width: number, boss: number, hall = false): Camera {
    const { tile, w, h } = camera;
    if (boss < 0 || (!hall && w >= 760)) return camera;
    const bx = boss % width, by = Math.floor(boss / width);
    // A sanctum opens onto the end of a fifteen-tile hall. Frame both
    // figures from the doors while there is space for the runner to turn.
    const mix = hall ? Math.min(.96, w / tile - Math.abs(project(x - bx, y - by).x) - .45)
        : Math.min(.85, (3.6 - Math.hypot(x - bx, y - by)) / 2);
    if (mix <= 0) return camera;
    const p = project((x + bx + 1) / 2, (y + by + 1) / 2);
    return {
        ...camera,
        x: Math.round(camera.x + (w * .5 - p.x * tile - camera.x) * mix),
        y: Math.round(camera.y + (h * .52 - p.y * tile - camera.y) * mix),
    };
}

/** The character can see a long room beyond the phone's crop. Limit
 * procedural warnings to hazards that actually appear inside the frame. */
export function groundInView(camera: Camera, tile: number, width: number) {
    const p = project(tile % width + .5, Math.floor(tile / width) + .5);
    const x = p.x * camera.tile + camera.x, y = p.y * camera.tile + camera.y;
    return x >= 0 && x <= camera.w && y >= 0 && y <= camera.h;
}

/** Give a traveler a little space within their tile when a tall guardian
 * would cover the same part of the screen. Keep the footprint selectable. */
export function guardianFlank(tile: number, guardian: number, width: number) {
    if (guardian < 0 || tile === guardian) return;
    const p = project(tile % width - guardian % width, Math.floor(tile / width) - Math.floor(guardian / width));
    if (Math.abs(p.x) < .72 && p.y < 0 && p.y > -1.4) return p.x < 0 ? 'left' : 'right';
}

/** A figure approaching over the rear shoulder can occupy the name strip
 * above a guardian. Keep the strip below the feet until that space clears. */
export function lowerCaption(tile: number, player: number, width: number, others: readonly { tile: number }[] = []) {
    const offset = (at: number) => project(at % width - tile % width, Math.floor(at / width) - Math.floor(tile / width));
    const above = ({ x, y }: ReturnType<typeof project>) => Math.abs(x) < 1.42 && y < -.4 && y > -2.04;
    const approach = offset(player);
    if (above(approach)) return true;
    if (Math.abs(approach.x) < 1.32 && approach.y > -.12 && approach.y < 1.44) return false;
    return others.some(actor => above(offset(actor.tile)));
}

export type Badge = { x: number; y: number; halfWidth: number; halfHeight: number };
export type Flank = 'left' | 'right';
export type Nameplate = { shift: number; below: boolean; bounds: Badge };
export type RoomFigure = { tile: number; name?: string; subtitle?: string; site?: boolean; partyKey?: string; flank?: Flank };

/** A party member's drawing may stand beside its tile. Both the avatar and
 * the layout pass need the same offset, measured in widths of the figure. */
export const partySpread = (side?: Flank) => side === 'left' ? -.86 : side === 'right' ? .86 : 0;

/** Reserve space for heads and captions in projected pixels. The player's
 * movement origin and all hit targets stay at the actual tile centres. */
export function placeNames(camera: Camera, width: number, player: number, boss: number,
    actors: readonly RoomFigure[], captionLow = boss >= 0 && lowerCaption(boss, player, width),
    controls: readonly Badge[] = []) {
    const result = new Map<number | string, Nameplate>();
    if (!actors.length || !camera.w || !camera.h) return result;
    const size = Math.min(64, camera.tile * .76);
    const height = size * 1.28;
    const point = (tile: number, flank?: Flank) => {
        const p = project(tile % width + .5, Math.floor(tile / width) + .5);
        return { x: p.x * camera.tile + camera.x + partySpread(flank) * size,
            y: p.y * camera.tile + camera.y - (flank ? height * .12 : 0) };
    };
    // Low mechanisms leave more headroom than a standing figure.
    const silhouette = (actor: RoomFigure): Badge => {
        const p = point(actor.tile, actor.flank);
        const h = actor.site && !actor.subtitle ? camera.tile * .74 : height;
        return { x: p.x, y: p.y - h * .5, halfWidth: size * .34, halfHeight: h * .48 };
    };
    const traveler = silhouette({ tile: player });
    const figures = [traveler, ...actors.map(silhouette)];
    if (boss >= 0) {
        const p = point(boss);
        figures.push({ x: p.x, y: p.y - camera.tile * .78, halfWidth: camera.tile * .62, halfHeight: camera.tile * .78 },
            { x: p.x, y: captionLow ? p.y + 16 : p.y - camera.tile * 1.48 - 10, halfWidth: 55, halfHeight: 11 });
    }
    const names = [...controls];
    for (const { tile, name, subtitle, site, partyKey, flank } of actors) {
        if (!name) continue;
        const p = point(tile, flank);
        if (p.x < 0 || p.x > camera.w || p.y < 0 || p.y - height > camera.h) continue;
        const padding = site && !subtitle ? 5 : 11;
        const halfWidth = partyKey
            ? Math.min(58, camera.w / 5, Math.max(35, name.length * 3.4 + 9, (subtitle?.length ?? 0) * 2.8 + 8))
            : Math.min(86, Math.max(name.length * 3, (subtitle?.length ?? 0) * 2.5) + padding);
        const halfHeight = partyKey ? 18 : subtitle ? 16 : 10;
        const side = size * .36 + halfWidth;
        // Partners prefer their own side even if two share a tile. A call
        // can move above its sender to clear a nearby resident or stair.
        const toward = Math.sign(partySpread(flank));
        const home = p.x + toward * Math.max(0, halfWidth + 4 - Math.abs(partySpread(flank)) * size);
        const candidates = [];
        for (const below of [false, true]) {
            const y = below ? p.y + halfHeight + 5 : p.y - (site ? camera.tile * .76 : height) - halfHeight - 3;
            for (const centre of [home, p.x - side, p.x + side]) {
                const x = Math.min(camera.w - halfWidth, Math.max(halfWidth, centre));
                const overlaps = (b: Badge) => Math.abs(x - b.x) < b.halfWidth + halfWidth + (partyKey ? 3 : 0)
                    && Math.abs(y - b.y) < b.halfHeight + halfHeight + 1;
                const score = (y < halfHeight || y > camera.h - halfHeight ? 1000 : 0)
                    + names.filter(overlaps).length * 100 + figures.filter(overlaps).length * 20
                    + ((site || partyKey) && overlaps(traveler) ? 100 : 0)
                    + Math.abs(x - home) / 24 + (below === !!partyKey ? 0 : 1);
                candidates.push({ x, y, below, score });
            }
        }
        const best = candidates.reduce((a, b) => a.score <= b.score ? a : b);
        const bounds = { x: best.x, y: best.y, halfWidth, halfHeight };
        names.push(bounds);
        result.set(partyKey ?? tile, { shift: Math.round(best.x - p.x), below: best.below, bounds });
    }
    return result;
}

/** Join only contiguous parts of the same fault. Closed ends stop short of a doorway or wall. */
export function faultEdges(tiles: ReadonlyMap<number, number>, i: number, width: number) {
    const up = tiles.has(i - width), down = tiles.has(i + width);
    if (up || down) return (up ? 'n' : '') + (down ? 's' : '');
    const left = i % width > 0 && tiles.has(i - 1);
    const right = i % width < width - 1 && tiles.has(i + 1);
    return (left ? 'w' : '') + (right ? 'e' : '');
}
