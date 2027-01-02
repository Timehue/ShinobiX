import { mix } from "./sculpt.mjs";
import { pawStudy } from "./gaiters.mjs";
import { trailCloth } from "./trail-cloth.mjs";

// Coordinates are measured on the animal's own pair of paintings. Keep the
// paw and fetlock offsets separate. They determine the limb planes even if
// the far paws on the painting stand one step in front of their near pair.
export function study(d) {
    const [left, top, split, headTop, bottom, headBottom = bottom] = d.frame;
    const side = [left, top, split - left, bottom - top];
    const front = [split, headTop, (d.width ?? 1024) - split, headBottom - headTop];
    const mask = d.headStudy ? [0,0,384,384] : undefined;
    return { id: d.id, side, front, mask, pace: d.pace, coat: d.coat ?? {}, design: d, bindings: d.bindings };
}

// Sections along the normal of the tail's curved centre line. The resulting
// skin is attached through the pelvis under the rump, even on a raised tail.
export function sweepPath(points) {
    return points.map(([z, y, r, width = r, x = 0], i) => {
        const prev = points[i - 1] ?? points[i], next = points[i + 1] ?? points[i];
        const dy = next[1] - prev[1], dz = next[0] - prev[0];
        const step = r / Math.max(.01, Math.hypot(dy, dz));
        return [z - dy * step, y + dz * step, z + dy * step, y - dz * step, width, x];
    });
}

function limb(d, isFore, r) {
    const [z, y] = isFore ? d.body.slice(2) : d.body;
    const [p, knee, width, height, toeWidth = width * .346] = isFore ? d.fore : d.hind;
    const x = isFore ? d.shoulderWidth ?? r * .56 : d.hipWidth ?? r * .54;
    const ground = isFore ? d.foreFloor ?? d.ground : d.ground;
    const py = ground - height * .83;
    const span = py - y;
    const base = x * (d.mass ?? 1);
    const section = (t, z, radius, w) => [z - radius, y + t * span, z + radius, w];
    const path = [
        section(-.27, z - x * .06, base * .73, base * .51),
        section(-.05, z + x * .02, base * 1.24, base * .89),
        section(.24, mix(z, knee, .32), base * 1.32, base),
        section(.45, knee, base * .9, base * .81),
        section(.63, mix(knee, p, .71), toeWidth * .92, toeWidth * .88),
        section(.85, mix(knee, p, .91), toeWidth * .93, toeWidth * .81),
        section(1.045, p, toeWidth * .86, toeWidth * .69),
    ];
    return { x, path, joint: [z, y, knee, y + span * .49, p, py],
        paw: [p - width * .33, p + width * .67, ground - height, ground, toeWidth] };
}

export function runner(d) {
    const p = study(d);
    const [hip, hy, shoulder, sy, r] = d.body;
    const [ex, ey, nose, ny, tip, scale] = d.brow;
    const [px, py, mx, my, ea, et, eb, pupil = 19] = d.face;
    const coat = p.coat;
    const magnify = (mx - px) / ((nose - ex) / scale * .63 + pupil * .78);
    coat[0] ??= [px - 64 * magnify, py - 18 * magnify, 43 * magnify, 48 * magnify];
    coat[2] ??= [px - 35 * magnify, my + 9 * magnify, 34 * magnify, 43 * magnify];
    p.head = { eye: [ex, ey], nose: [nose, ny], scale, ear: [[0, tip]], back: ex - scale * 47 };
    p.portrait = [px, py, mx, my, ea, et, eb, pupil * scale, scale];
    p.origin = [d.center ?? (hip + shoulder) * .5, d.ground];
    p.fore = limb(d, true, r);
    p.hind = limb(d, false, r);
    const [paw, , width, height] = d.fore;
    p.footPaint = d.footPaint ?? [paw + .246 * width, d.ground - height * .837, width * .364, height * .784];
    const [a, b, c] = d.saddle;
    const spine = (t, high, low, w) => {
        const center = mix(hy, sy, t);
        return [mix(hip, shoulder, t), center - high * r, center + low * r, w * r];
    };
    const rump = (u, top, bottom, depth) => [hip + r * u, hy - r * top, hy + r * bottom, r * depth];
    const brisket = (u, top, bottom, depth) => [shoulder + r * u, sy - r * top, sy + r * bottom, r * depth];
    p.back = [rump(-1.18, .03, .04, .06), rump(-.92, .56, .58, .6),
        rump(-.51, .83, .83, .91), spine(0, .98, .94, .98), spine(.28, .97, .76, .89),
        spine(.58, .99, .85, .95), spine(.86, 1.07, 1.17, 1.04), spine(1, 1.1, 1.18, 1.05),
        brisket(.57, .95, 1.02, .94), brisket(1.1, .61, .74, .59), brisket(1.32, .14, .22, .12)];
    p.saddle = [[a, hy - r * .19], [mix(a, c, .11), hy - r * .36], [mix(a, b, .81), hy - r * .32],
        [b, hy - r * .06], [mix(b, c, .34), hy - r * .22], [mix(b, c, .56), sy - r * .17],
        [mix(b, c, .8), sy - r * .34], [c, sy - r * .61]];
    if (d.hem) p.saddle = d.hem;
    const crown = ex - 51 * scale;
    const base = shoulder + .26 * r;
    const neckLine = (t, width, radius) => {
        const z = mix(crown, base, t), y = mix(ey, sy, t);
        return [z - width * r, y, z + width * r, radius * r];
    };
    p.neck = [neckLine(-.04, .55, .49), neckLine(.22, .83, .84), neckLine(.43, .95, .93),
        neckLine(.61, 1.08, 1.01), neckLine(.88, 1.12, 1.02), neckLine(1.15, .97, .87), neckLine(1.27, .57, .55)];
    const fold = (t, width, radius) => {
        const [a, y, b, rad] = neckLine(t, width, radius);
        return [a, y - .41 * r, b, y + .41 * r, rad];
    };
    p.shawl = [fold(.43, 1.01, .82), fold(.48, 1.17, 1.03), fold(.56, 1.22, 1.12),
        fold(.66, 1.18, 1.13), fold(.71, 1.09, 1.0)];
    if (d.hoof && !d.stocky) {
        p.back[8] = brisket(.57, .91, .98, .89);
        p.back[9] = brisket(.9, .61, .59, .61);
        p.back[10] = brisket(1.07, .14, .16, .16);
        p.neck = [neckLine(-.06, .43, .43), neckLine(.19, .57, .54), neckLine(.37, .6, .55),
            neckLine(.53, .7, .67), neckLine(.83, .98, .93), neckLine(1, .91, .92), neckLine(1.2, .5, .53)];
        p.shawl = [fold(.43, .64, .55), fold(.48, .8, .72), fold(.55, .86, .79),
            fold(.61, .91, .79), fold(.63, .77, .72)];
    }
    if (d.plume !== null) p.tail = sweepPath(d.plume);
    if (d.stocky) {
        const ring = (t, a, b, thick) => {
            const z = mix(ex - 47*scale, shoulder, t), y = mix(ey, sy, t);
            return [z - r*a, y - r*b, z + r*a, y + r*b, r*thick];
        };
        p.stockNeck = [ring(.06,.19,.49,.47),ring(.28,.245,.69,.69),ring(.45,.28,.81,.8),
            ring(.6,.32,.92,.87),ring(.85,.39,1.02,.95),ring(1,.34,1.02,.93),ring(1.27,.33,.63,.55)];
        p.shawl = [ring(.3,.26,.67,.64),ring(.38,.29,.86,.87),ring(.55,.37,.97,.96),
            ring(.69,.42,1.05,1.01),ring(.78,.46,1,.94)];
        if (d.scales || d.quills) {
            p.shawl = [ring(.28,.26,.66,.74),ring(.36,.32,.87,.98),ring(.51,.37,1,1.07),
                ring(.65,.41,1.12,1.11),ring(.74,.42,1.04,1.01)];
        }
        if (d.scales) {
            p.stockNeck = [ring(.01,.08,.22,.26),ring(.18,.17,.42,.41),ring(.42,.19,.57,.61),
                ring(.57,.25,.67,.74),ring(.79,.27,.76,.82),ring(1,.34,.85,.86),ring(1.24,.18,.45,.42)];
            p.shawl = [ring(.19,.16,.64,.64),ring(.25,.19,.77,.79),ring(.39,.31,.92,.94),
                ring(.55,.43,.99,1.04),ring(.64,.42,.93,.96)];
        }
    }
    p.charts = { skull: [478, 284], ruff: [223, 183] };
    p.details = trailCloth(d.id);
    if (d.broad && p.details?.coat != null) {
        p.charts.foreleg = [142, 232];
        p.charts.hindleg = [142, 232];
        if (d.toes !== 3) {
            p.charts.foretoe = [141, 104];
            p.charts.hindtoe = [141, 104];
        }
    }
    p.pawStudy = d.spring ? 4 : d.river && !d.broad ? d.otter ? 6 : 5 : pawStudy(d.id);
    if (p.pawStudy != null) {
        p.charts.tailcoat = [142, 256];
        if (!d.river) p.charts.rump = [296, 222];
        p.charts.haunch = [138, 199];
        if (d.mane) p.charts.hackles = [225, 185];
        if (d.foreFloor) {
            p.charts.foreleg = [132, 106];
            p.charts.foretoe = [122, 96];
        } else {
            p.charts.forepaw = [144, 108];
            if (d.river) p.charts.foreleg = [139, 202];
        }
        p.charts.hindpaw = [144, 108];
    }
    if (d.hoof || d.broad || d.river) p.charts.chest = [283, 183];
    return p;
}
