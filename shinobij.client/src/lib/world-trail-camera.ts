import type { WorldPoint, WorldRoad } from '../../../shared/continuous-world-space';

/** Leave the first tap in view while the camera frames nearby names. Coast
 * trails have an exit button. On home roads the player taps beyond the exit. */
export function trailCameraBounds(roads: readonly WorldRoad[], sector: number, player: WorldPoint,
    across: number, down: number, coast: boolean) {
    const halfW = across / 2, halfH = down / 2;
    let bounds = [.5 - halfW, .1 - halfH, halfW - .5, halfH - 1.2];
    for (const {a, b, points} of roads) {
        if (a.sector !== sector && b.sector !== sector) continue;
        const first = a.sector === sector;
        const exit = points[first ? 0 : points.length - 1]!;
        const dx = exit.x - player.x, dy = exit.y - player.y;
        if (Math.hypot(dx, dy) > 1.5) continue;
        const next = points[first ? 1 : points.length - 2]!;
        const stepX = Math.sign(next.x - exit.x), stepY = Math.sign(next.y - exit.y);
        const x = dx + (coast ? 0 : stepX);
        const y = dy + (coast ? 0 : stepY);
        const limited = [Math.max(bounds[0], x + .5 - halfW), Math.max(bounds[1], y + .5 - halfH),
            Math.min(bounds[2], x - .5 + halfW), Math.min(bounds[3], y - .5 + halfH)];
        // A nearby roof can pull the trail sideways between consecutive taps.
        // Keep the same lane under the finger while lined up with a home exit.
        if (!coast && Math.abs(dx * stepY - dy * stepX) < .1) {
            const lateral = stepX ? 1 : 0;
            limited[lateral] = Math.max(limited[lateral], -.2);
            limited[lateral + 2] = Math.min(limited[lateral + 2], .2);
        }
        if (limited[0] <= limited[2] && limited[1] <= limited[3]) bounds = limited;
    }
    return bounds;
}
