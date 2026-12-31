// The road clock advances 32.6 pixels per cycle on the 1080 map. At the
// 1620 map scale of the painted actors that is 48.9 pixels, or 6.1125 per
// pose in profile. Keep the contact foot under that patch of road through
// the heel strike, flat step and toe roll. North and south keep their depth.
//
// Per walk pose, the nearer leg (0 on the left of the picture), the seam
// between the legs sampled from y=90 to y=140, and each boot's horizontal
// and vertical adjustments on the original 144 px body. The two diagonal
// rows keep the foreshortening and depth order of the painted costume.
const steps = {
    1: [ // SE
        [1, [56, 61, 67, 74, 75, 75], [3, -8], [0, 0]],
        [1, [36, 36, 36, 36, 36, 36], [0, -2], [0, 0]],
        [0, [77, 77, 74, 70, 74, 76], [6, -2], [0, 0]],
        [0, [74, 74, 76, 75, 75, 75], [15, -6], [0, 1]],
        [0, [59, 68, 71, 72, 72, 72], [10, -4], [0, 0]],
        [0, [75, 78, 77, 73, 72, 72], [6, -3], [0, 0]],
        [0, [95, 95, 95, 95, 95, 95], [1, 0], [1, 0]],
        [1, [52, 54, 59, 65, 66, 65], [6, -3], [0, 0]],
    ],
    2: [ // E
        [1, [68, 73, 79, 71, 71, 71], [12, -15], [0, 0]],
        [1, [64, 68, 70, 69, 69, 69], [7, -2], [0, 0]],
        [0, [86, 87, 91, 84, 83, 78, 75, 72, 78, 90, 90], [7.4, 0], [0, 1]],
        [0, [78, 81, 81, 80, 78, 78], [16, -7], [0, 3]],
        [0, [71, 77, 78, 78, 78, 78], [12, -15], [-4, 5]],
        [0, [73, 79, 85, 85, 81, 74, 68, 66, 67, 68, 68], [3, -2], [-8, 2]],
        [1, [59, 62, 64, 70, 70, 65, 62, 62, 63, 62, 62], [7, 7], [0, -10]],
        [1, [70, 79, 79, 72, 72, 72], [16, -4], [5, -3]],
    ],
    3: [ // NE
        [0, [68, 77, 81, 80, 80, 80], [12, -14], [0, 0]],
        [0, [70, 76, 79, 79, 79, 79], [7, -8], [0, 0]],
        [0, [99, 99, 99, 99, 99, 99], [6, 0], [1, 0]],
        [0, [88, 88, 88, 88, 88, 88], [11, 0], [0, 0]],
        [1, [70, 74, 75, 75, 75, 75], [7, -3], [0, 0]],
        null,
        [1, [76, 72, 73, 72, 73, 75], [2, -1], [0, 0]],
        [0, [70, 76, 77, 74, 74, 74], [9, -9], [0, 0]],
    ],
};
const unit = value => Math.min(1, Math.max(0, value));

function boundary(seam, y) {
    const position = unit((y - 90) / 50) * (seam.length - 1);
    const i = Math.floor(position);
    return seam[i] + ((seam[i + 1] ?? seam[i]) - seam[i]) * (position - i);
}

// Move the intact painted boot from the ankle down. The knee follows only
// part of the movement, which keeps the hip registered under the coat.
// Sample each leg separately in premultiplied alpha before compositing.
function sample(pixel, row, view, step, side, x, y, weight) {
    const [, seam, dx, dy] = steps[view][step];
    const source = row[step + 1];
    const sx = x - dx[side] * weight, sy = y - dy[side] * weight;
    const ix = Math.floor(sx), iy = Math.floor(sy);
    pixel.fill(0);
    if (ix < 0 || ix >= 143 || iy < 0 || iy >= 143) return;
    for (let v = 0; v < 2; v++) {
        const edge = boundary(seam, iy + v);
        for (let u = 0; u < 2; u++) {
            if ((ix + u < edge) !== (side === 0)) continue;
            const p = ((iy + v) * 144 + ix + u) * 4;
            const alpha = source[p + 3] * (u ? sx - ix : 1 - (sx - ix)) * (v ? sy - iy : 1 - (sy - iy));
            pixel[3] += alpha;
            for (let c = 0; c < 3; c++) pixel[c] += alpha * source[p + c];
        }
    }
}

export function roadWalk(row, view, step) {
    const fit = steps[view]?.[step];
    const input = row[step + 1];
    if (!fit) return input;
    const out = Buffer.from(input);
    const [near] = fit;
    const front = new Float64Array(4), back = new Float64Array(4);
    for (let y = 88; y < 142; y++) {
        const t = unit((y - 87) / 29);
        const weight = t * t * (3 - 2 * t);
        // Lifting the passing knee exposes the hidden shin. Take the same
        // planted leg half a cycle earlier and put it in the coat's shadow.
        const crossing = view === 2 && (step === 5 || step === 6) && y >= 104;
        const rear = crossing ? step - 4 : step;
        for (let x = 0; x < 144; x++) {
            sample(front, row, view, step, near, x, y, weight);
            sample(back, row, view, rear, 1 - near, x, y, weight);
            const behind = 1 - front[3] / 255;
            const alpha = front[3] + behind * back[3];
            const p = (y * 144 + x) * 4;
            if (alpha < 4) {
                out.writeUInt32LE(0, p);
                continue;
            }
            const shade = crossing ? .78 : 1;
            for (let c = 0; c < 3; c++) out[p + c] = Math.round((front[c] + behind * shade * back[c]) / alpha);
            out[p + 3] = Math.round(alpha);
        }
    }
    return out;
}
