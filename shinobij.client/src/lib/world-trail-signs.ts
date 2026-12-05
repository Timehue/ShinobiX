import { pointAlong, type WorldPoint, type WorldRoad } from '../../../shared/continuous-world-space';

type TrailSign = WorldPoint & { angle: number; name: string };
const overRoad = (x: number, y: number, [a, b]: readonly [WorldPoint, WorldPoint]) =>
    x > Math.min(a.x, b.x) - .75 && x < Math.max(a.x, b.x) + .75
    && y > Math.min(a.y, b.y) - .75 && y < Math.max(a.y, b.y) + .75;

/** Place each sign beside the actual outgoing path, using its local direction at bends. */
export function trailSigns(roads: readonly WorldRoad[], solid: (x: number, y: number) => boolean, nameFor: (sector: number) => string | undefined): TrailSign[] {
    const signs: TrailSign[] = [];
    const segments = roads.flatMap(road => road.points.slice(1).map((point, i) => [road.points[i]!, point] as const));
    for (const road of roads) for (const outward of [true, false]) {
        const destination = (outward ? road.b : road.a).sector;
        const name = nameFor(destination);
        if (!name) continue;
        const points = outward ? road.points : [...road.points].reverse();
        let sign: TrailSign | undefined;
        let best = Infinity;
        for (const distance of [0, -1, 1, -2, 2, -3, 3, -4, 4, 5, 6, 7, 8, 9, 10]) {
            if (distance >= road.length / 2) continue;
            const at = pointAlong(points, distance);
            const ahead = pointAlong(points, distance + .15), behind = pointAlong(points, distance - .15);
            const angle = distance < 0 ? Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x)
                : Math.atan2(ahead.y - behind.y, ahead.x - behind.x);
            const dx = Math.cos(angle), dy = Math.sin(angle);
            for (const shoulder of [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
                const x = Math.floor(at.x + Math.min(0, distance) * dx - dy * shoulder) + .5;
                const y = Math.floor(at.y + Math.min(0, distance) * dy + dx * shoulder) + .5;
                // The lettering sits above its foot. Prefer a legible board next to the lane,
                // even if its post must stand a couple of steps back along the approach.
                const gap = Math.abs((x - at.x) * dy - (y - .7 - at.y) * dx);
                const score = gap * gap + .32 * distance * distance;
                if (score >= best || !solid(x, y) || segments.some(segment => overRoad(x, y, segment))
                    || signs.some(s => Math.abs(s.x - x) < 3 && Math.abs(s.y - y) < 1.15)) continue;
                sign = { x, y, angle, name };
                best = score;
            }
        }
        if (sign) signs.push(sign);
    }
    return signs;
}

export function paintTrailSign(ctx: CanvasRenderingContext2D, sign: TrailSign, art: HTMLImageElement) {
    ctx.save();
    ctx.translate(sign.x, sign.y);
    ctx.font = '.29px Marcellus, Georgia, serif';
    const width = Math.min(3.1, ctx.measureText(sign.name).width + .72);
    const { naturalWidth: w, naturalHeight: h } = art;
    // Keep the timber at its original proportions and widen only the blank plank.
    ctx.drawImage(art, 0, h * .34, w, h * .66, -.42, -.52, .84, .55);
    ctx.drawImage(art, w * .065, h * .135, w * .85, h * .205, -width / 2 - .14, -.99, width + .28, .61);
    ctx.fillStyle = '#20140d';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(sign.name, -width / 2 + .49, -.65, width - .62);
    ctx.translate(-width / 2 + .22, -.65); ctx.rotate(sign.angle);
    ctx.strokeStyle = '#302019'; ctx.lineWidth = .045; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-.13, 0); ctx.lineTo(.12, 0);
    ctx.moveTo(.03, -.09); ctx.lineTo(.12, 0); ctx.lineTo(.03, .09); ctx.stroke();
    ctx.restore();
}
