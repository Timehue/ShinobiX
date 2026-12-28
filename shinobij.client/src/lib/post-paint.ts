import type { Item, Pose } from './post-pose';
import fits from '../data/post-joints.json';

type Point = { x: number; y: number };
const joints: Record<string, number[]> = fits.joints;
const rad = Math.PI / 180;
const tools: Record<Item, [number, number, number]> = {
    ledger: [0, 31, 25], map: [1, 34, 26], purse: [2, 18, 19], parcel: [3, 32, 24],
    tea: [4, 18, 16], medicine: [5, 13, 19], net: [6, 38, 33], line: [7, 28, 28],
    sample: [8, 25, 19], basket: [9, 36, 29], lantern: [10, 26, 32], fan: [11, 27, 25],
    cards: [12, 21, 21], fitting: [13, 19, 19],
};

function paintItem(ctx: CanvasRenderingContext2D, image: HTMLImageElement, pose: Pose, left: Point, right: Point) {
    if (!pose.item || !pose.reveal || !image.naturalWidth) return;
    const { item, stroke, reveal } = pose;
    const [cell, width, height] = tools[item];
    const blit = (i: number, x: number, y: number, w: number, h: number) =>
        ctx.drawImage(image, (i % 4) * 100, Math.floor(i / 4) * 100, 100, 100, x - w / 2, y - h / 2, w, h);
    const single = item === 'lantern' || item === 'fan';
    const fixed = item === 'ledger' || item === 'purse' || item === 'sample' || item === 'fitting' || item === 'cards';
    const x = single ? right.x : fixed ? left.x + width * .24 : (left.x + right.x) / 2;
    const y = single ? right.y : fixed ? left.y : (left.y + right.y) / 2;
    ctx.save();
    ctx.globalAlpha = Math.min(.93, 2 * reveal);
    ctx.translate(x, y);
    ctx.rotate((single ? stroke * .24 : fixed ? -.1 : (right.y - left.y) * .027) + (1 - reveal) * .36);
    ctx.scale(.58 + reveal * .42, .46 + .54 * reveal);
    const offset = item === 'lantern' ? 13 : item === 'net' ? 7 : item === 'fan' ? -8 : -2;
    if (item === 'lantern') {
        // Keep the light source on the swinging lantern. Spread the halo toward
        // the coat so it fades to transparent before the edge of the cell.
        const transform = ctx.getTransform();
        const bulb = transform.transformPoint({ x: 0, y: offset });
        const unit = Math.hypot(transform.a, transform.b);
        const radius = 24 * unit;
        const centre = Math.min(bulb.x, ctx.canvas.width - radius - 1);
        ctx.save();
        ctx.resetTransform();
        const glow = ctx.createRadialGradient(bulb.x, bulb.y, 4 * unit, centre, bulb.y, radius);
        glow.addColorStop(0, '#ffbb507a');
        glow.addColorStop(1, '#ef7a1400');
        ctx.fillStyle = glow;
        ctx.fillRect(centre - radius, bulb.y - radius, radius * 2, radius * 2);
        ctx.restore();
    }
    const span = item === 'net' ? Math.max(24, (right.x - left.x) * 1.28) : width;
    blit(cell, 0, offset, span, height);
    if (item === 'ledger' && stroke > 0) blit(15, 2 - 5 * stroke, offset - 3 * stroke, width * stroke, height);
    ctx.restore();
    if (item === 'purse' && stroke > .25) blit(14, right.x - 1, right.y - 4, 6, 6);
}

/** The canvas is a square in front-pose pixels. Origins and pivots are in
 * source pixels too, so the planted boot never moves when the camera zooms. */
export function paintPost(ctx: CanvasRenderingContext2D, kind: string, rig: HTMLImageElement, items: HTMLImageElement, pose: Pose, workSide?: number, room?: keyof typeof fits.rooms) {
    const size = rig.naturalWidth / 3;
    const h = size - 2;
    const [left, right, shoulder, elbow, hand, lockX, lockY] = room ? fits.rooms[room].joints : joints[kind];
    const cell = (i: number) => ctx.drawImage(rig, i % 3 * size + 1, Math.floor(i / 3) * size + 1, h, h, 0, 0, h, h);
    const pivot = (x: number, y: number, angle: number) => {
        ctx.translate(x, y);
        ctx.rotate(angle * rad);
        ctx.translate(-x, -y);
    };
    const mid = Math.floor(h / 2), hip = Math.round(h * .505);
    const { sink, lean, nod, breath, gaze } = pose;
    const drop = .115 * h * sink;
    const scale = ctx.canvas.width / h;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, h, h);
    if (room === 'gambler') {
        cell(0);
        pivot(mid, h * .69, lean * .55);
        ctx.translate(0, h * .69);
        ctx.scale(1, 1 + (breath - 1) * .009 - nod * .015);
        ctx.translate(0, -h * .69);
        cell(1);
        ctx.translate(gaze * h * .012, nod * h * .014);
        pivot(mid, h * .30, pose.tilt + gaze * 3);
        cell(2);
        return;
    }

    // Fold each leg at the knee, keeping the shin grounded as the hips sink.
    if (sink) {
        // The coat above the knees spans both legs even while they part.
        ctx.drawImage(rig, mid - 1, hip - 1, 4, h * .23, mid - 5, hip - 2 + drop, 10, h * .23 - drop * .55);
        for (const side of [-1, 1]) {
            const knee = Math.round(h * .765);
            const out = side * sink * h * .036;
            for (const [top, bottom, x0, x1, y0, y1] of [
                [hip - 2, knee, 0, out, drop, drop * .38],
                [knee, h, out, 0, drop * .38, 0],
            ]) {
                const a = side < 0 ? 0 : mid, w = side < 0 ? mid : h - mid;
                const span = bottom - top;
                ctx.save();
                ctx.translate(x0, top + y0);
                ctx.transform(1, 0, (x1 - x0) / span, 1 + (y1 - y0) / span, 0, 0);
                ctx.drawImage(rig, a + 1, top + 1, w, span, a, 0, w, span);
                ctx.restore();
            }
        }
    } else cell(0);

    ctx.translate(0, drop);
    pivot(mid, hip, lean);
    ctx.translate(0, hip);
    ctx.scale(1, 1 + breath * .015 - nod * .045);
    ctx.translate(0, -hip);
    cell(1);
    ctx.save();
    ctx.translate(.017 * h * gaze, .012 * h * nod);
    pivot(mid, h * .225, pose.tilt + gaze * 3);
    if (lockX !== undefined) {
        ctx.save();
        pivot(mid + lockX * h, lockY * h, pose.wind * 9);
        cell(8);
        ctx.restore();
    }
    cell(pose.blink ? 7 : 2);
    ctx.restore();

    function arm(side: number) {
        const x = mid + (side < 0 ? -left : right);
        const { upper, lower } = side < 0 ? pose.left : pose.right;
        const cellIndex = side < 0 ? 3 : 5;
        const a = upper * rad, b = lower * rad;
        const ex = x + side * Math.sin(a) * (elbow - shoulder);
        const ey = shoulder + Math.cos(a) * (elbow - shoulder);
        const wrist = { x: ex + side * Math.sin(b) * (hand - elbow), y: ey + Math.cos(b) * (hand - elbow) };
        ctx.save();
        pivot(x, shoulder, -side * upper);
        cell(cellIndex);
        ctx.restore();
        ctx.save();
        ctx.translate(ex - x, ey - elbow);
        pivot(x, elbow, -side * lower);
        cell(cellIndex + 1);
        ctx.restore();
        return wrist;
    }
    const l = arm(-1), r = arm(1);
    if (room) {
        const unit = h / 102;
        ctx.save();
        ctx.scale(unit, unit);
        paintItem(ctx, items, pose, { x: l.x / unit, y: l.y / unit }, { x: r.x / unit, y: r.y / unit });
        ctx.restore();
    } else paintItem(ctx, items, pose, l, r);
    if (workSide) {
        const grip = ctx.getTransform().transformPoint(workSide < 0 ? l : r);
        return { x: grip.x / scale - mid, y: grip.y / scale - h, height: h };
    }
}
