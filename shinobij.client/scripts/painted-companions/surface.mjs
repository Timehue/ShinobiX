// A marking can pass between longitudinal rings and across the back seam.
// Use the same diagonal as sculpt.sweep, including on low-density meshes.
// Otherwise several successive knots can land on the same vertex, leaving
// a kink in a stripe or a zero-length tangent in an elemental trail.
export function surfaceSample(part, along, angle, at, weights, uv) {
    const { first, stride, rings, n } = part;
    const open = stride !== n;
    const y = Math.max(0, Math.min(1, along)) * rings;
    const row = Math.min(Math.floor(y), rings - 1);
    const v = y - row;
    const base = first + row * stride;
    const triangle = arc => {
        const x = n * (open ? Math.max(0, Math.min(1, arc)) : arc - Math.floor(arc));
        const col = Math.min(Math.floor(x), n - 1);
        const u = x - col;
        const a = base + col, b = base + (col + 1) % stride;
        return u >= v ? [[a, 1 - u], [b, u - v], [b + stride, v]]
            : [[a, 1 - v], [b + stride, u], [a + stride, v - u]];
    };
    const point = corners => {
        const [[a, wa], [b, wb], [c, wc]] = corners;
        return at(a).multiplyScalar(wa).addScaledVector(at(b), wb).addScaledVector(at(c), wc);
    };
    const corners = triangle(angle);
    const p = point(corners);
    const mid = open ? point(triangle(0)).lerp(point(triangle(1)), .5)
        : p.clone().lerp(point(triangle(angle + .5)), .5);
    const mix = new Map();
    const sample = [0, 0];
    for (const [i, factor] of corners) {
        if (factor === 0) continue;
        sample[0] += factor * uv[2 * i];
        sample[1] += factor * uv[2 * i + 1];
        for (const [bone, weight] of weights[i]) {
            if (weight > 0) mix.set(bone, (mix.get(bone) ?? 0) + weight * factor);
        }
    }
    const skin = [...mix].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = skin.reduce((sum, pair) => sum + pair[1], 0);
    for (const pair of skin) pair[1] /= total;
    return { p, mid, skin, sample };
}
