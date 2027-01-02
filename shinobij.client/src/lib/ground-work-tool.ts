import type { FishingTackle } from '../../../shared/sector-angler-work';
import { SECTOR_MARKER_H, WORLD_FIGURE_SCALE } from './sector-marker';

type Hand = { x: number; y: number };
const grips = new WeakMap<HTMLElement, Hand & { height: number }>();

/** Joint coordinates in front-pose pixels. Both the fitted and fallback
 * figures share the same foot anchor, even while the camera changes zoom. */
export function setWorkGrip(host: HTMLElement, grip?: Hand & { height: number }) {
    if (grip) grips.set(host, grip);
    else grips.delete(host);
}

export function workGrip(host: HTMLElement, width: number, side: number): Hand {
    const grip = grips.get(host);
    if (!grip) return { x: side * 13 * WORLD_FIGURE_SCALE, y: -32 * WORLD_FIGURE_SCALE };
    const scale = host.classList.contains('has-sector-model') ? Number(host.style.getPropertyValue('--post-scale')) : 0;
    const factor = scale ? 1200 * scale / width : 100 * SECTOR_MARKER_H * .88 / grip.height;
    return { x: grip.x * factor, y: grip.y * factor };
}

export function sweepAt(grip: Hand, stroke: number) {
    const angle = -26 + 16 * stroke;
    // Slide the grip on the shaft by the amount needed to keep the end
    // on the approach. The bristles travel in an arc just ahead of the feet.
    const reach = (4 - grip.y) / Math.cos(angle * Math.PI / 180);
    return { angle, reach };
}

export function paintGroundWorkTool(node: SVGSVGElement, active: boolean, x: number, y: number,
    now: number, reduced: boolean, grip: Hand) {
    const visibility = active ? 'visible' : 'hidden';
    if (node.style.visibility !== visibility) node.style.visibility = visibility;
    if (!active) return;
    const { angle, reach } = sweepAt(grip, reduced ? 0 : Math.sin(now / 650));
    const group = node.firstElementChild!, clearance = node.lastElementChild!;
    group.setAttribute('transform', `translate(${x + grip.x} ${y + grip.y}) rotate(${angle}) translate(0 ${reach - 60})`);
    const position = `translate(${x} ${y})`;
    if (clearance.getAttribute('transform') !== position) clearance.setAttribute('transform', position);
}

// A tug, a short lift and a longer release. Both the float and the sleeve
// follow this motion. It has no bearing on any player's fishing outcome.
export function lineTension(now: number) {
    const t = now % 11900;
    const pulse = (at: number, width: number) => Math.exp(-(((t - at) / width) ** 2));
    return .1 * Math.sin(now / 710) - .46 * pulse(6180, 126) + .95 * pulse(6810, 413) + .26 * pulse(7490, 295);
}

export function castAt(grip: Hand, x: number, y: number, site: Pick<FishingTackle, 'bank' | 'water'>, lift: number) {
    const gx = x + grip.x, gy = y + grip.y;
    const wx = (site.water % 12 + .5) * 100, wy = (Math.floor(site.water / 12) + .5) * 100;
    // For a bank directly above/below the water, angle the rod out to the
    // side so it stays clear of the face. The float stays in the target cell.
    const tx = site.water % 12 === site.bank % 12 ? gx + 34 : gx + (wx - gx) * .59;
    const ty = Math.min(gy + (wy - y) * .41 - 22, wy - 14) - 7 * lift;
    const bob = wy - 2 * lift;
    return {
        rod: `M${gx} ${gy} Q${(gx + tx) / 2} ${(gy + ty) / 2 - 5 - lift * 5} ${tx} ${ty}`,
        cord: `M${tx} ${ty} Q${(tx + wx) / 2 - 3} ${(ty + bob) / 2 + 10 - 7 * lift} ${wx} ${bob}`,
        wx, bob,
    };
}

type PaintedCast = { frame: number; bank: number; water: number; x: number; y: number; gripX: number; gripY: number };
const lastCast = new WeakMap<SVGSVGElement, PaintedCast>();
export function paintFishingTackle(node: SVGSVGElement, site: FishingTackle | undefined, atBank: boolean,
    x: number, y: number, now: number, reduced: boolean, grip: Hand) {
    if (!site || !atBank || now < site.startsAt || now >= site.until) {
        if (node.style.visibility !== 'hidden') node.style.visibility = 'hidden';
        lastCast.delete(node);
        return;
    }
    const frame = reduced ? -1 : Math.floor(now / 66);
    // A still cast can move when a fitted model loads or the board resizes.
    const last = lastCast.get(node);
    if (last?.frame === frame && last.bank === site.bank && last.water === site.water
        && (!reduced || (last.x === x && last.y === y && last.gripX === grip.x && last.gripY === grip.y))) return;
    lastCast.set(node, { frame, bank: site.bank, water: site.water, x, y, gripX: grip.x, gripY: grip.y });
    node.style.visibility = 'visible';
    const lift = reduced ? 0 : lineTension(now);
    const { rod, cord, wx, bob } = castAt(grip, x, y, site, lift);
    const [edge, cane, line, float] = node.children;
    edge.setAttribute('d', rod);
    cane.setAttribute('d', rod);
    line.setAttribute('d', cord);
    float.setAttribute('transform', `translate(${wx} ${bob})`);
    const ripple = float.firstElementChild!;
    const swell = reduced ? .5 : (now % 2380) / 2380;
    ripple.setAttribute('rx', String(4 + swell * 11));
    ripple.setAttribute('ry', String(2 + swell * 4));
    ripple.setAttribute('style', 'opacity:' + Math.sin(swell * Math.PI) * .7);
}
