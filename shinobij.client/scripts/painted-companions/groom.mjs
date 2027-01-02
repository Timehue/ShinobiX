import { Vector3 } from "three";

// Never move the root of a stroke or give the cheek, ear, paw, shell or
// eye a floating contour. Flight feathers and tail plumes already have
// their own joint chains. Only loose breast down and undercoat flex here.
const soft = new Set(["ruff", "lion_ruff", "torso", "breast", "throat", "neck", "trunk coat"]);

export function coatMotion(joints) {
    const groups = new Map();
    function lock(name, root, length, skin, base) {
        if (!soft.has(name) || skin.length >= 4) return;
        const [parent, influence] = skin.reduce((a,b) => a[1] > b[1] ? a : b);
        if (parent.startsWith("flow_")) return;
        const side = root.x < 0 ? "R" : "L";
        const lane = name === "torso" || name === "trunk coat" ? 0 : name === "breast" ? 1 : 2;
        const key = [parent, side, lane].join("/");
        if (!groups.has(key)) groups.set(key, { parent, side, lane, point: new Vector3(), locks: [] });
        const group = groups.get(key);
        group.point.add(root);
        group.locks.push({ base, length, skin, influence });
    }
    function bind(positions, weights) {
        const tip = new Vector3();
        const order = [...joints.keys()];
        for (const { parent, side, lane, point, locks } of groups.values()) {
            point.divideScalar(locks.length);
            // A thinner coat may omit one group. Keep the phase of every
            // remaining group identical across both levels of detail.
            const name = ["flow","coat",side,lane,order.indexOf(parent),0].join("_");
            joints.set(name, { name, parent, point });
            for (const { base, length, skin, influence } of locks) {
                // The lever arm grows on a wide breast. Bound travel by the
                // stroke length so a short lock can never stretch across it.
                const reach = tip.fromArray(positions, (base+6)*3).distanceTo(point);
                const share = Math.min(.96 * influence, .82 * length / Math.max(length, reach));
                if (share * 255 < 1) continue;
                for (let k = 4; k <= 6; k++) {
                    const part = k === 6 ? share : .43 * share;
                    weights[base+k] = [...skin.map(([id,w]) => [id, id === parent ? w-part : w]), [name,part]];
                }
            }
        }
        if (joints.size > 256) throw Error("Too many joints for combed coat");
    }
    return { lock, bind };
}

// Six points anchor each swept ridge and taper into its last free point.
export function comb(data, section, unit, low) {
    const { positions, uv, affinity, weights, indices, normals } = data;
    const { first, rings, stride, n, reverse, groom, steps } = section;
    const get = i => new Vector3().fromArray(positions, i * 3);
    let seed = 2927;
    const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    const count = Math.floor(groom.count * (low ? low.density ?? .37 : 1));
    for (let k = 0; k < count; k++) {
        const row = (k + .15 + .7 * random()) / count * rings;
        const col = (k * .61803398875 + .12 * random()) % 1 * n;
        const angle = col * Math.PI * 2 / n;
        const options = groom.style(row / steps, Math.cos(angle), Math.sin(angle));
        if (!options) continue;
        const { along, across, length, spread = .14, lift = .275 } = options;
        const i = Math.floor(row), j = Math.floor(col);
        if (section.opening?.(i,j)) continue;
        const a = first + stride * i + j, b = first + stride * i + (section.unroll ? j + 1 : (j + 1) % n);
        const c = a + stride, d = b + stride;
        const ap = get(a), bp = get(b), cp = get(c), dp = get(d);
        const u = col % 1, v = row % 1;
        const p = ap.clone().lerp(bp, u).lerp(cp.clone().lerp(dp, u), v);
        const du = bp.clone().sub(ap).lerp(dp.clone().sub(cp), v);
        const dv = cp.clone().sub(ap).lerp(dp.clone().sub(bp), u);
        const normal = du.clone().cross(dv).normalize().multiplyScalar(reverse ? -1 : 1);
        const mag = Math.max(.000001, Math.hypot(along, across));
        const rowScale = 1 / Math.max(du.length(), unit);
        const colScale = 1 / Math.max(dv.length(), unit);
        const duN = du.clone().normalize(), dvN = dv.clone().normalize();
        const tangent = duN.multiplyScalar(across).addScaledVector(dvN, along).normalize();
        const width = normal.clone().cross(tangent).normalize();
        const len = unit * length * (.51 + random() * .61), wide = len * spread * (.67 + random() * .54);
        const curl = (random() - .5) * .35 + (options.curl ?? 0);
        const base = weights.length;
        const tex = k => (uv[a * 2 + k] * (1 - u) + uv[b * 2 + k] * u) * (1 - v)
            + (uv[c * 2 + k] * (1 - u) + uv[d * 2 + k] * u) * v;
        const duv = [0, 1].map(k => (uv[2 * b + k] - uv[2 * a + k]) * rowScale);
        const dvv = [0, 1].map(k => (uv[2 * c + k] - uv[2 * a + k]) * colScale);
        const anchor = u < .5 ? v < .5 ? a : c : v < .5 ? b : d;
        const glaze = [0, 1, 2, 3].map(k => Math.round(
            (affinity[a * 4 + k] * (1 - u) + affinity[b * 4 + k] * u) * (1 - v)
            + (affinity[c * 4 + k] * (1 - u) + affinity[d * 4 + k] * u) * v));
        // Fine strokes follow the underlying UV tangent. Limit the reach on
        // very small islands (ears and ankle cuffs) to keep their margins.
        const point = (f, side, bend) => {
            const sideways = wide * side + len * curl * f * f;
            const q = p.clone().addScaledVector(tangent, f * len).addScaledVector(width, sideways)
                .addScaledVector(normal, bend * lift * len);
            const N = normal.clone().addScaledVector(width, side * .15).addScaledVector(tangent, -.12).normalize();
            positions.push(...q.toArray());
            normals.push(...N.toArray());
            weights.push(weights[anchor]);
            affinity.push(...glaze);
            const x = (across * f * len - along * sideways) / mag;
            const y = (along * f * len + across * sideways) / mag;
            for (let channel = 0; channel < 2; channel++) {
                const delta = x * duv[channel] + y * dvv[channel];
                uv.push(tex(channel) + Math.max(-.026, Math.min(.026, delta)));
            }
        };
        point(-.22, -.77, -.49);
        point(-.22, .77, -.49);
        point(.23, -.89, -.028);
        point(.23, .9, .02);
        point(.67, -.48, .49);
        point(.67, .42, .46);
        point(1, 0, 1);
        data.coat?.lock(section.name, p, len, weights[anchor], base);
        for (const i of [0,2,1,1,2,3,2,4,3,3,4,5,4,6,5]) indices.push(base + i);
    }
}
