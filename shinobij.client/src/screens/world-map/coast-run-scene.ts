import type { CoastFloor } from '../../../../shared/coast-world-rules';
import { project, ground, mapCamera, type Camera, type Viewport } from '../../components/underground/projection';
import { GRID, col, neighbours, open, row } from './coast-grid';
import { coastRouteArt, landmarkSize, stature, type Landmark, type Scenery } from './coast-run-art';

export const foot = (tile: number) => project(col(tile) + .5, row(tile) + .5);

type Point = { x: number; y: number };
type Place = Point & { at: Point; size: number };
export type Post = Place & { art: Landmark; tile: number };
export type Tree = Place & { art: Scenery; mirror: boolean };
export type CoastScene = ReturnType<typeof coastScene>;

function range(a: Point, b: Point) {
    return Math.hypot(b.x - a.x, b.y - a.y);
}

export function coastScene(floor: CoastFloor, expedition: string, level: number) {
    const art = coastRouteArt(expedition, level);
    const road = (x: number, y: number) => x >= 0 && x < GRID && y >= 0 && y < GRID && open(floor.mask, y * GRID + x);
    const path: number[] = [];
    const banks: Point[] = [];
    for (let y = -1; y <= GRID; y++) for (let x = -1; x <= GRID; x++) {
        if (road(x, y)) path.push(y * GRID + x);
        else banks.push({ x: x + .5, y: y + .5 });
    }
    const steps = path.map(foot);
    const overlaps = (p: Point, size: number) => {
        let count = 0;
        for (const step of steps) {
            if (Math.abs(p.x - step.x) < size * .38 && step.y < p.y && step.y > p.y - size * .81) count++;
        }
        return count;
    };
    const posts: Post[] = [];
    for (const [index, station] of floor.stations.entries()) {
        const [x, y, w, h] = station.target;
        const target = { x: x + w / 2, y: y + h / 2 };
        const tile = station.approach, origin = { x: col(tile) + .5, y: row(tile) + .5 };
        const feet = foot(tile), kind = art.stations[index] ?? 'sign';
        const size = landmarkSize[kind];
        // Occupy solid ground beside the authored approach. Keep the path
        // between two stations open, even where their painted targets overlap.
        let best = Infinity, chosen = target;
        for (const place of banks) {
            const p = project(place.x, place.y);
            const score = range(place, target) * .95 + range(place, origin) + overlaps(p, size) * 1.2
                + Math.max(0, 1.3 - Math.abs(p.x - feet.x)) * 2 + Math.max(0, p.y - feet.y) * 1.15
                + posts.reduce((n, post) => n + Math.max(0, 2.25 - range(post.at, p)) * 8, 0);
            if (score < best) { chosen = place; best = score; }
        }
        posts.push({ ...chosen, tile, at: project(chosen.x, chosen.y), size, art: kind });
    }

    // Stable across turns, zoom levels and party updates. Put tall props
    // behind the path and fill the near bank with lower silhouettes.
    let seed = [...floor.title].reduce((key, ch) => Math.imul(key, 33) + ch.charCodeAt(0), 17);
    const roll = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
    const scenery: Tree[] = [];
    const north = Math.min(...path.map(row));
    const horizon = north - .62;
    const crest = path.filter(i => row(i) === north);
    const x = crest.reduce((a, i) => a + col(i) + .5, 0) / crest.length;
    const high = project(x, horizon);
    if (posts.every(post => range(post.at, high) > 1.6)) {
        scenery.push({ x, y: horizon, at: high, art: art.horizon, size: stature[art.horizon], mirror: false });
    }
    const stream = art.verge === 'river';
    const low: Scenery[] = stream ? ['reed', 'crag'] : art.weather === 'snow' ? ['peak', 'fir']
        : art.verge === 'moss' ? ['bamboo', 'crag', 'root'] : ['crag', 'lantern'];
    const ordered = banks.map(p => ({ p, order: roll() })).sort((a, b) => a.order - b.order);
    for (const { p } of ordered) {
        const nearest = Math.min(...path.map(t => Math.hypot(col(t) + .5 - p.x, row(t) + .5 - p.y)));
        if (nearest > 3 || roll() > (stream ? .33 : .68)) continue;
        const x = p.x + (roll() - .5) * .35, y = p.y + (roll() - .5) * .35;
        const at = project(x, y);
        let kind = art.canopy[Math.floor(roll() * art.canopy.length)]!;
        let size = stature[kind] * (.84 + roll() * .27);
        if (overlaps(at, size)) {
            kind = low[Math.floor(roll() * low.length)]!;
            size = .83 + roll() * .65;
            if (overlaps(at, size)) continue;
        }
        if (posts.some(post => range(post.at, at) < (post.size + size) * .46 || (at.y > post.at.y
            && at.y < post.at.y + size && Math.abs(at.x - post.at.x) < .48 * size))) continue;
        if (scenery.some(tree => range(tree.at, at) < Math.max((tree.size + size) * .4, tree.art === kind ? 2.86 : 0))) continue;
        scenery.push({ x, y, at, art: kind, size, mirror: roll() > .5 && kind !== 'wall' });
    }
    return { path, posts, scenery, art, road, expedition, level };
}

/** Keep each stationed figure on a legal square, including on the ford.
 * The guard yields the approach as the player closes in. An escort only
 * appears if it has its own footing and does not cover the lead figure. */
export function coastLineup(scene: CoastScene, target: number, player: number, amount: number, boss = false): number[] {
    const on = foot(target), here = foot(player);
    const openStep = (tile: number) => neighbours(tile).filter(n => n !== player && scene.path.includes(n));
    const adjacent = openStep(target);
    const space = (n: number) => Math.abs(foot(n).x - on.x) * 3
        + Math.min(1.3, range(foot(n), here)) + (foot(n).y < on.y ? .2 : 0);
    adjacent.sort((a, b) => space(b) - space(a));
    const close = range(here, on) < 1.78;
    // The champion takes a steady position beside the challenge point.
    const lead = close || boss ? adjacent[0] ?? target : target;
    const group = lead === player ? [] : [lead];
    if (amount <= 1) return group;

    // At a narrow crossing an escort can stand one step further up the
    // same path. Never put a second enemy in the river or on a wall.
    const seats = new Set([...adjacent, ...adjacent.flatMap(openStep)]);
    seats.delete(target);
    for (const v of seats) {
        if (group.length >= amount) break;
        const clear = (t: number) => Math.abs(foot(t).x - foot(v).x) > .72 || Math.abs(foot(t).y - foot(v).y) > 1.1;
        if (clear(player) && group.every(clear) && range(here, foot(v)) > .94) group.push(v);
    }
    return group;
}

/** A single plane for input, foot registration and terrain. The board may
 * still be panning, so the caller uses its current bounding box. */
export function coastPick(px: number, py: number, tile: number) {
    const [a, b, c, d] = ground;
    const det = (a * d - b * c) * tile;
    const x = Math.floor((d * px - c * py) / det), y = Math.floor((a * py - b * px) / det);
    return x >= 0 && x < GRID && y >= 0 && y < GRID ? y * GRID + x : -1;
}

export function coastCamera(view: Viewport, tile: number, scene: CoastScene, wide: boolean, focus?: Post): Camera {
    const vp = { w: Math.max(1, view.w), h: Math.max(1, view.h) };
    const player = foot(tile);
    const all = [...scene.path.map(foot), ...scene.posts.map(p => p.at)];
    const xs = all.map(p => p.x), ys = all.map(p => p.y);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    if (wide) return mapCamera(vp, GRID, GRID, {
        x: (left + right) / 2, y: (top + bottom) / 2, width: right - left + .52, height: bottom - top,
    });
    const small = vp.w < 530;
    const scale = Math.max(39, Math.min(98, Math.round(Math.min(vp.w / (small ? 5.7 : 9.2), vp.h / 6.6))));
    const destination = focus ? foot(focus.tile) : player;
    const clamp = (v: number, span: number) => Math.max(-span, Math.min(span, v));
    const centre = (axis: 'x' | 'y', mid: number, length: number) => {
        const skew = axis === 'y' ? .5 : 0;
        const range = Math.max(0, length / (2 * scale) - (axis === 'y' ? 1.92 : 1.44));
        const delta = mid * .48 + destination[axis] * .52 - player[axis];
        return Math.round(length / 2 - (player[axis] - skew + clamp(delta, range)) * scale);
    };
    // Make room for the current landmark and the traveler's whole body.
    // Use a scale fixed for the approach so every step pans without zooming.
    let x = centre('x', (left + right) / 2, vp.w);
    let y = centre('y', (top + bottom) / 2, vp.h);
    if (focus) {
        const fit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
        const px = player.x * scale, py = player.y * scale;
        const fx = focus.at.x * scale, fy = focus.at.y * scale;
        const minX = Math.max((.5 * focus.size + .12) * scale - fx, scale - destination.x * scale);
        const maxX = Math.min(vp.w - (.5 * focus.size + .12) * scale - fx, vp.w - scale - destination.x * scale);
        const minY = Math.max(focus.size * .91 * scale + 6 - fy, 42 + (1.56 - destination.y) * scale);
        const maxY = vp.h - Math.max(fy + .25 * scale, destination.y * scale + .7 * scale);
        x = fit(fit(x, minX, maxX), .9 * scale - px, vp.w - .9 * scale - px);
        y = fit(fit(y, minY, maxY), Math.min(vp.h * .58, 60 + scale * 1.15) - py, vp.h - .65 * scale - py);
    }
    return { ...vp, tile: scale, x: Math.round(x), y: Math.round(y) };
}

/** Place the name near its owner. Keep the traveler's head, the party at
 * the landmark and the two map controls clear, even on a short phone. */
export function coastCallout(camera: Camera, player: number, focus: Post, seats: number[], boss: boolean) {
    const { w, h, tile } = camera;
    const screen = (p: Point) => ({ x: p.x * tile + camera.x, y: p.y * tile + camera.y });
    const here = screen(foot(player));
    const lead = seats[0];
    const anchor = screen(lead === undefined ? focus.at : foot(lead));
    const height = tile * (lead === undefined ? focus.size * .9 : boss ? 1.56 : 1.13);
    const pinned = anchor.x < 0 || anchor.x > w || anchor.y < 0 || anchor.y > h;
    const half = 71, tall = 46;
    const centre = Math.min(w - half - 4, Math.max(half + 4, anchor.x));
    type Barrier = [x: number, y: number, halfWidth: number, height: number, penalty: number];
    const protectedAreas: Barrier[] = [
        [here.x, here.y, .52 * tile, 1.16 * tile, 80],
        [anchor.x, anchor.y, height * .47, height, 48],
        ...seats.slice(1).map((n): Barrier => { const p = screen(foot(n)); return [p.x, p.y, tile * .41, tile, 20]; }),
        [106, h < 271 ? 35 : 68, 106, 70, 100],
        [w - 33, 62, 33, 62, 100],
    ];
    let best = Infinity;
    let left = centre, top = 0;
    const side = height * .49 + half + 5;
    for (const cx of [centre, anchor.x - side, anchor.x + side, half + 4, w - half - 4]) {
        if (cx < half || cx > w - half) continue;
        for (const cy of [anchor.y - height - tall, anchor.y + 5, anchor.y - height * .55 - tall / 2, 1, 72, h - tall - 2]) {
            const py = Math.max(1, Math.min(h - tall - 2, cy));
            let score = Math.hypot(cx - anchor.x, py + tall / 2 - (anchor.y - height)) / tile;
            for (const [x, y, dx, dy, penalty] of protectedAreas) {
                if (Math.abs(cx - x) < dx + half && py < y + 4 && py + tall > y - dy) score += penalty;
            }
            if (score < best) { best = score; left = cx; top = py; }
        }
    }
    return { left, top, pinned, angle: Math.atan2(anchor.y - h / 2, anchor.x - w / 2) };
}
