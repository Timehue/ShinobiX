import { BufferGeometry, Float32BufferAttribute, Vector3, Box3 } from "three";
import { plateLayout } from "./plates.mjs";
import { comb, coatMotion } from "./groom.mjs";
import { trailCloth } from "./trail-cloth.mjs";
import { brushFor, sculptExpression } from "./affinity.mjs";
import { inscribe } from "./channels.mjs";
import { flexibleSkin } from "./flow.mjs";

export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = x => Math.max(0, Math.min(1, x));
export const smooth = x => (x = clamp(x), x * x * (3 - 2 * x));
export function interpolate(rows, t) {
    if (t <= rows[0][0]) return rows[0][1];
    for (let i = 1; i < rows.length; i++) {
        if (t <= rows[i][0]) return mix(rows[i - 1][1], rows[i][1], (t - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0]));
    }
    return rows.at(-1)[1];
}

export function bind(stops, t) {
    if (typeof stops === "string") return [[stops, 1]];
    if (t <= stops[0][0]) return [[stops[0][1], 1]];
    for (let i = 1; i < stops.length; i++) {
        const [a, bone] = stops[i - 1], [b, next] = stops[i];
        if (t > b) continue;
        const w = smooth((t - a) / (b - a));
        return [[bone, 1 - w], [next, w]];
    }
    return [[stops.at(-1)[1], 1]];
}

export function curve(rows, t) {
    const i = Math.floor(t), f = t - i;
    if (f === 0) return rows[i];
    const a = rows[i], b = rows[i + 1], before = rows[i - 1] ?? a, after = rows[i + 2] ?? b;
    return a.map((x, k) => {
        const m0 = (b[k] - before[k]) * .45, m1 = (after[k] - x) * .45;
        const h = b[k] - x;
        return x + f * (m0 + f * (3 * h - 2 * m0 - m1 + f * (m0 + m1 - 2 * h)));
    });
}

// Spend the distance budget on the outline. A single span through the
// control points turns a coiled tail into a polygon. Feathers, tiled scales
// and fur have their own sampling rules, even when they share a bone.
const core = new Set(["torso", "breast", "ribs", "trunk", "chest", "plastron", "shell", "carapace"]);
const profile = new Set(["ruff", "neck", "throat", "upper", "forearm", "mantle", "brocade",
    "horn", "antler", "elytra", "arm", "fluke", "front_limb", "hind_limb", "brow wake", "armour"]);
const legs = /^(?:front_upper|hind_upper|leg_\w+_upper|thigh|tibia|ankle)$/;

function resolution(pet, low, name, rows, options) {
    const { steps = 2, sides = 16, distanceSteps = 1 } = options;
    const key = name.replace(/\.[LR]$/, "");
    if (!low) {
        const limb = pet.back && (pet.trim || pet.contour) && legs.test(key);
        const smooth = pet.trim && core.has(key) ? 4 : limb ? 3 : 1;
        return [Math.max(limb ? 18 : 6, sides), Math.max(steps, smooth)];
    }
    const n = Math.max(low.minimum ?? 6, Math.round(sides * (low.sides ?? .55) / 2) * 2);
    if (!pet.contour && !pet.trim) return [n, distanceSteps];
    const light = low.minimum === 4;
    const tail = key === "tail" && (pet.back || pet.design?.line || rows.length >= 9) && sides >= 16;
    if (tail) return [n, Math.max(distanceSteps, rows.length > 20 || light ? 2 : 3)];
    if (core.has(key)) return [n, Math.max(distanceSteps, 2)];
    if (!light && legs.test(key)) return [Math.max(n, 10), Math.max(distanceSteps, 2)];
    if (!light && profile.has(key)) return [n, Math.max(distanceSteps, 2)];
    return [n, distanceSteps];
}

// Work left-to-right on a side elevation. The third coordinate measures
// distance out of the paper. Every section is a closed three-dimensional
// ring. Adjacent sections share vertices and blend weights at the joints.
export function sculpt(pet, low = false) {
    const { side, front, origin: [center, floor], scale = 1 } = pet;
    const { side: flank, front: face, mask, cloth, chart, wild } = plateLayout(side, front, pet.mask, pet.charts, pet.id);
    const unit = scale / (floor - side[1]);
    const point = (z, y, depth = 0) => new Vector3(depth * unit, (floor - y) * unit, (z - center) * unit);
    const positions = [], uv = [], affinity = [], weights = [], indices = [], sections = [];
    const joints = new Map();
    const charts = {};
    function joint(name, parent, ...p) {
        if (joints.has(name) || (parent && !joints.has(parent))) throw Error(pet.id + ": bad joint " + name);
        joints.set(name, { name, parent, point: point(...p) });
    }
    function sweep(name, rows, skin, options = {}) {
        const { map, shape, axis, start = 0, arc = 2 * Math.PI } = options;
        const round = Math.abs(arc - 2 * Math.PI) < 1e-4;
        const [sides, segments] = resolution(pet, low, name, rows, options);
        const n = options.rim?.n ?? sides;
        const rings = (rows.length - 1) * segments;
        const continuation = options.rim?.unroll;
        const unroll = options.unroll ?? continuation;
        const stride = n + (round && !unroll ? 0 : 1), first = weights.length;
        const midpoints = [];
        const projected = Boolean(options.split);
        const panel = options.chart;
        if (panel) charts[panel] = { data: [], cols: unroll ? n : n / 2, rows: rings, stencil: options.stencil, tone: options.tone };
        // The heel shares the leg chart right through to the underside
        // of the pad. Keep the markings at their original height.
        const offset = continuation ? options.rim.rings : 0;
        const extent = offset + rings + (unroll?.extra ?? 0) * (continuation ? 0 : segments);
        if (continuation && !unroll.reverse) {
            const panel = charts[unroll.key], { stencil, tone } = panel;
            panel.rows = extent;
            if (stencil) panel.stencil = (u,v) => v * extent < offset ? stencil(u,v * extent / offset) : 0;
            if (tone) panel.tone = (u,v) => tone(u,Math.min(1,v * extent / offset));
        }
        const vertices = [];
        const brush = brushFor(pet, name, rows.length - 1, options);
        for (let i = 0; i <= rings; i++) {
            const t = i / rings * (rows.length - 1);
            const [az, ay, bz, by, radius, lateral = 0, ...other] = curve(rows, t);
            const cz = (az + bz) / 2, cy = (ay + by) / 2;
            midpoints.push(point(cz, cy, lateral));
            for (let j = 0; j < stride; j++) {
                const step = unroll ? j % n : j;
                const a = start + step * arc / n, c = Math.cos(a), s = Math.sin(a);
                const v = { c, s, a, t, j: step, n, other, radius, lateral, cz, cy, z: cz + (bz - az) * .5 * c,
                    y: cy + (by - ay) * .5 * c, d: lateral + s * Math.max(.02, radius) };
                shape?.(v);
                const p = point(v.z, v.y, v.d);
                const w = typeof skin === "function" ? skin(v) : bind(skin, axis ? v[axis] : t);
                let tex = map ? map(v, false) : flank(v.z, v.y);
                if (panel) {
                    if (unroll || j <= n / 2) {
                        const sample = [...tex, ...map(v, true), clamp(options.blend(v))];
                        if (options.overlay) sample.push(...options.overlay(v));
                        charts[panel].data.push(sample);
                    }
                    tex = v.paint ? chart(panel, ...v.paint) : chart(panel, Math.min(j, n - j) * 2 / n, i / rings);
                }
                // An unrolled sleeve has different inboard and outboard
                // paint. The second limb reads that complete panel in reverse.
                if (continuation && !unroll.reverse && i) charts[unroll.key].data.push([...tex, ...tex, 0, ...tex, 0]);
                if (unroll) tex = chart(unroll.key, unroll.reverse ? 1 - j/n : j/n, (offset+i)/extent);
                if (![...p.toArray(), ...tex, ...w.map(pair => pair[1])].every(Number.isFinite)) throw Error(pet.id + ": invalid " + name);
                positions.push(p.x, p.y, p.z);
                weights.push(w);
                uv.push(...tex);
                affinity.push(...brush(v));
                vertices.push(v);
            }
        }
        // A front projection and a profile can meet at a shared normal.
        // Duplicate the UV seam only after computing the smooth normals.
        const triangles = [];
        for (let i = 0; i < rings; i++) for (let j = 0; j < n; j++) {
            if (options.opening?.(i,j)) continue;
            const a = i * stride + j, b = i * stride + ((j + 1) % stride);
            const alt = projected && options.split(vertices[a], vertices[b]);
            triangles.push([a, b, b + stride, alt], [a, b + stride, a + stride, alt]);
        }
        const vec = i => new Vector3().fromArray(positions, 3 * (first + i));
        const mid = Math.floor(rings * .5);
        const a = mid * stride, b = a + 1, c = b + stride;
        const reverse = vec(b).sub(vec(a)).cross(vec(c).sub(vec(a))).dot(vec(a).sub(midpoints[mid])) < 0;
        const seam = new Map();
        const altIndex = i => {
            if (seam.has(i)) return seam.get(i);
            const id = weights.length;
            const src = first + i;
            positions.push(...vec(i).toArray());
            uv.push(...map(vertices[i], true));
            affinity.push(...affinity.slice(src * 4, src * 4 + 4));
            weights.push(weights[src]);
            seam.set(i, id);
            return id;
        };
        for (const [a, b, c, alt] of triangles) {
            const get = i => alt ? altIndex(i) : first + i;
            indices.push(get(a), get(reverse ? c : b), get(reverse ? b : c));
        }
        // Close the poles. Even a tiny gap can flash when a moving paw
        // crosses a light ground plane.
        // Membranes can already meet along the entire last ring.
        // A polygon fan across a scalloped edge would fill its valleys.
        if (round && !options.closedEdges) for (const end of [0, rings]) {
            // A sewn join shares its ring with the adjoining section.
            // Closing those two rims would put overlapping faces inside it.
            if (end === 0 ? options.openStart : options.openEnd) continue;
            const offset = end * stride;
            // A fan must live on one paint island. A split ear, for
            // example, uses the outer coat for its cap. When the entire
            // rim changes material carry that change over the pole too.
            const second = projected && vertices.slice(offset, offset + n)
                .every((_, i) => seam.has(offset + i));
            const get = i => second ? seam.get(offset + i) : first + offset + i;
            for (let j = 1; j < n - 1; j++) {
                const a = get(0), b = get(j), c = get(j + 1);
                const flip = reverse !== (end === 0);
                indices.push(a, flip ? c : b, flip ? b : c);
            }
        }
        const section = { name, first, count: weights.length - first, seam, rings, stride, n, reverse,
            groom: options.groom, unroll, steps: segments, opening: options.opening, joinedPad: !!options.rim };
        if (options.pin !== undefined) section.pin = options.pin;
        sections.push(section);
        return section;
    }
    function finish() {
        sculptExpression(pet, positions, sections, joints, unit);
        const flow = flexibleSkin(pet, { joints, weights, positions, sections });
        inscribe(pet, { positions, uv, affinity, weights, indices, sections, flow }, low);
        flow.finish();
        const geo = new BufferGeometry();
        geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const normal = geo.attributes.normal;
        // The last column of a full turn is the same physical edge
        // as the first. Weld its shading before connecting the hip rim.
        for (const { unroll, first, n, stride, rings } of sections) if (unroll) {
            for (let i=first; i<=first+stride*rings; i+=stride) {
                const v = new Vector3().fromBufferAttribute(normal, i).add(new Vector3().fromBufferAttribute(normal, i+n)).normalize();
                normal.setXYZ(i, v.x, v.y, v.z);
                normal.setXYZ(i+n, v.x, v.y, v.z);
            }
        }
        for (const section of sections) for (const [local, duplicate] of section.seam) {
            const src = section.first + local;
            const v = new Vector3().fromBufferAttribute(normal, src).add(new Vector3().fromBufferAttribute(normal, duplicate)).normalize();
            normal.setXYZ(src, v.x, v.y, v.z);
            normal.setXYZ(duplicate, v.x, v.y, v.z);
            if (section.unroll && local % section.stride === 0 && !section.seam.has(local + section.n))
                normal.setXYZ(src+section.n, v.x, v.y, v.z);
        }
        const normals = [...normal.array];
        const coat = pet.trim || pet.contour ? coatMotion(joints) : null;
        for (const section of sections) if (section.groom) {
            comb({ positions, uv, affinity, weights, indices, normals, coat }, section, unit, low);
        }
        coat?.bind(positions, weights);
        const jointIds = new Map([...joints.keys()].map((name, i) => [name, i]));
        const ids = new Uint8Array(weights.length * 4), fractions = new Uint8Array(ids.length);
        weights.forEach((w, i) => {
            let remaining = 255;
            if (w.length < 1 || w.length > 4) throw Error("Bad skin " + pet.id);
            w.forEach(([key, weight], k) => {
                if (!jointIds.has(key)) throw Error(pet.id + ": no joint " + key);
                const amount = k + 1 === w.length ? remaining : Math.min(remaining, Math.round(weight * 255));
                ids[i * 4 + k] = jointIds.get(key);
                fractions[i * 4 + k] = amount;
                remaining -= amount;
            });
        });
        // Keep sub-pixel detail at close range and let the vertex encoder
        // share mantissa bytes across adjacent sections of a curved surface.
        const position = new Float32BufferAttribute(positions.map(x => Math.round(x * 32768) / 32768), 3);
        const bounds = new Box3().setFromBufferAttribute(position);
        if (weights.length > 65535) throw Error("Vertex limit " + pet.id);
        if (affinity.length !== weights.length * 4) throw Error(pet.id + ": missing elemental paint");
        return { position: position.array, normal: new Float32Array(normals), uv: new Float32Array(uv), affinity: new Uint8Array(affinity),
            ids, fractions, index: new Uint16Array(indices), bounds, joints, sections, charts };
    }
    joint("root", null, center, floor);
    // The coat samples are UV islands from this animal's own painting.
    // Projects with a dedicated front view also have a separate face plate.
    const woven = Boolean(trailCloth(pet.id));
    const fabric = (i, u, v) => {
        if (woven && i === 3) return cloth(i, u, v);
        const bounds = pet.coat?.[i];
        if (!bounds) return cloth(i, u, v);
        const [x, y, w, h, profile] = bounds;
        return (profile ? flank : face)(x + clamp(u) * w, y + clamp(v) * h);
    };
    const ringSize = (name, sides) => resolution(pet, low, name, [], { sides })[0];
    return { joint, sweep, ringSize, finish, flank, face, mask: pet.mask ? mask : face, cloth: fabric, wild, point, joints, low, unit, chart };
}
