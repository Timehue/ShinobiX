import { journeyArea, journeyWalkMask, type JourneyArea, type JourneySite } from '../../../../shared/first-pact-journey-world';
import { frontierArea } from '../../../../shared/first-pact-frontier';

export type Opening = 'ladder' | 'steps' | 'cave' | 'gate';

/**
 * What stands at a way out of an older town into a side place on the frontier.
 * A main road needs nothing: the town's own lane already runs to it.
 */
export function frontierOpening(a: JourneyArea, s: JourneySite): Opening | null {
    if (a.frontier || s.kind !== 'door' || !s.target) return null;
    const to = journeyArea(s.target.area);
    if (!to?.frontier || to.kind === 'road') return null;
    const look = frontierArea(to.id)?.look;
    if (/ladder/i.test(s.name)) return 'ladder';
    if (/stair|steps/i.test(s.name) || look === 'shore') return 'steps';
    return look === 'cave' || look === 'mine' || look === 'ruin' ? 'cave' : 'gate';
}

/**
 * A worn footpath from the nearest lane to each way out, in tile coordinates.
 * It follows ground the traveler can walk, so it never runs through a trunk or a wall.
 */
export function exitTracks(a: JourneyArea, restored: boolean, lane: (x: number, y: number) => boolean) {
    const mask = journeyWalkMask(a, restored), tracks: [number, number][][] = [];
    const open = (x: number, y: number) => x >= 0 && y >= 0 && x < a.width && y < a.height && !!mask[y * a.width + x];
    for (const s of a.sites) {
        const opening = frontierOpening(a, s);
        if (!opening) continue;
        const [dx, dy] = s.tile, from = new Map<number, number>(), queue: number[] = [];
        for (const [ox, oy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) if (open(dx + ox, dy + oy)) {
            const k = (dy + oy) * a.width + dx + ox;
            from.set(k, -1); queue.push(k);
        }
        let end = -1;
        for (let n = 0; n < queue.length && end < 0; n++) {
            const k = queue[n], x = k % a.width, y = Math.floor(k / a.width);
            if (lane(x, y)) { end = k; break; }
            if (Math.abs(x - dx) + Math.abs(y - dy) > 18) continue;
            // Try the straight line away from the opening first so the track does not zigzag.
            for (const [ox, oy] of [[0, Math.sign(y - dy) || 1], [Math.sign(x - dx) || 1, 0], [0, -(Math.sign(y - dy) || 1)], [-(Math.sign(x - dx) || 1), 0]]) {
                const nk = (y + oy) * a.width + x + ox;
                if (open(x + ox, y + oy) && !from.has(nk)) { from.set(nk, k); queue.push(nk); }
            }
        }
        if (end < 0) continue;
        let route: [number, number][] = [];
        for (let k = end; k >= 0; k = from.get(k)!) route.push([k % a.width + .5, Math.floor(k / a.width) + .5]);
        // Carry on one step into the lane so the two meet under its soft edge.
        const [lx, ly] = route[0], [px, py] = route[1] ?? [dx + .5, dy + .5];
        route.unshift([lx + (lx - px) * .9, ly + (ly - py) * .9]);
        route.push([dx + .5, dy + .5]);
        // Through a gate the track keeps going into the trees. It stops at the foot of a stair or a cave mouth.
        const [bx, by] = route[route.length - 2];
        if (opening === 'gate') route.push([dx + .5 + (dx + .5 - bx) * 1.6, dy + .5 + (dy + .5 - by) * 1.6]);
        // Round the corners twice, then let the line wander a little like a trodden path.
        for (let pass = 0; pass < 2; pass++) {
            const smooth: [number, number][] = [route[0]];
            for (let i = 0; i + 1 < route.length; i++) {
                const [ax, ay] = route[i], [cx, cy] = route[i + 1];
                smooth.push([ax * .75 + cx * .25, ay * .75 + cy * .25], [ax * .25 + cx * .75, ay * .25 + cy * .75]);
            }
            smooth.push(route[route.length - 1]);
            route = smooth;
        }
        tracks.push(route.map(([x, y], i) => [x + Math.sin(i * 1.7 + dx) * .09, y + Math.cos(i * 1.3 + dy) * .07]));
    }
    return tracks;
}
