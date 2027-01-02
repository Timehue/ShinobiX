import { interpolate, mix } from "./sculpt.mjs";

// Tile order on paw-paint.webp. The toes and bindings come from different
// regions of the same front elevation, so the paint follows a flexed ankle.
const swatches = [
    ["starter-fire", "starter-fire-r", "starter-fire-l", "mythic-0", "standard-24", "legendary-0", "standard-29", "legendary-24"],
    ["standard-0", "rare-0", "mythic-4"],
    ["standard-25", "rare-25"],
    ["legendary-2", "rare-24"],
    ["rare-12", "rare-26", "legendary-4", "legendary-8", "rare-32", "legendary-23", "mythic-15"],
    ["standard-2", "rare-2"],
    ["rare-29", "legendary-15", "legendary-26"],
    ["legendary-12"],
];
const tones = new Map(swatches.flatMap((ids, tile) => ids.map(id => [id, tile])));
export const pawStudy = id => tones.get(id);

export function gaiter(s, leg, depth, start, end, skin) {
    const shape = (k, y) => interpolate(leg.map(r => [r[1], r[k]]), y);
    const band = (t, width) => {
        const y = mix(start, end, t);
        const a = shape(0, y), b = shape(2, y), radius = shape(3, y);
        const z = (a + b) / 2, r = (b - a) * .5 * width;
        return [z - r, y, z + r, y, radius * width, depth, t];
    };
    const rows = [band(.03, .88), band(0, 1.032), band(.049, 1.089),
        band(.282, 1.044), band(.33, 1.115), band(.661, 1.061), band(.723, 1.118),
        band(.91, 1.085), band(1, 1.067), band(.98, .92)];
    s.sweep("binding", rows, skin, {
        sides: 16, steps: 1,
        shape(v) {
            const t = v.other[0];
            v.y += (end - start) * (.09 * v.s * Math.sin(t * 6.28) - .109 * v.c + .038 * Math.sin(v.a * 3 + t));
        },
        map(v) {
            const u = Math.acos(v.c) / Math.PI;
            return s.cloth(7, .034 + .933 * u, .043 + .91 * v.other[0]);
        },
    });
}
