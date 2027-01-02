import * as THREE from "three";
import type { PetWardFit } from "./pet-ward-fit";
import { createArenaBrush } from "./showdown-signature-trails";
import { celestialLionTechniqueTint, moveAccentVariant, moveContactPaint } from "./showdown-vfx-map";

export interface KindAccentSpawn {
    key: number;
    kind: string;
    moveName: string;
    element: string;
    weight: "light" | "normal" | "heavy";
    delivery: "melee" | "ranged" | "self";
    superMove: boolean;
    x: number;
    z: number;
    /** Direction the cast traveled (for push/pull waves). */
    dirX: number;
    dirZ: number;
    startedAt: number;
    durationMs: number;
    reducedMotion?: boolean;
    /** The target's measured body; defensive wards grow to hold all of it. */
    ward?: PetWardFit;
}

const { sin, cos, max, min, PI } = Math;
const ramp = THREE.MathUtils.smoothstep;

/** Secondary cues are tied to the actual recipient. A miss never acquires
 * a target here. The caller supplies time from the resolved combat event. */
export function createArenaAccent(layers: number, pigment: THREE.Texture) {
    const { mesh, point, stroke, begin, finish, clear, steps, fragments, detail } = createArenaBrush(layers, pigment, 24);

    function draw(event: KindAccentSpawn, age: number, eye: THREE.Vector3) {
        const family = moveContactPaint(event.kind).accent;
        if (!family || age < 0 || age >= 1) {
            return clear();
        }
        const { x, z, ward, dirX, dirZ, moveName, element } = event;
        const t = event.reducedMotion ? .36 : age;
        const variant = moveAccentVariant(moveName);
        const r = min(1.52, max(.86, ward?.body?.reach ?? ward?.radius ?? 0));
        const top = max(1.68, (ward?.base ?? 0) + (ward?.height ?? 0));
        // A self-cast scale faces the opposite rank. Following the lens
        // swung the shield behind its owner whenever the shot changed.
        const angle = dirX || dirZ ? Math.atan2(-dirZ, -dirX)
            : (family === 21 || family === 27) && z ? -Math.sign(z) * PI / 2 : Math.atan2(eye.z - z, eye.x - x);
        const forward = cos(angle), side = sin(angle);
        const weight = (event.weight === "heavy" ? 1.15 : event.weight === "light" ? .87 : 1) * (event.superMove ? 1.11 : 1);
        const fade = ramp(t, 0, .107) * (1 - ramp(t, .49, 1));
        const spread = 1 - (1 - t) ** 3;
        const defend = family === 20 || family === 21 || family === 26 || family === 27;
        const restore = family === 24 || family === 28 || family === 29;
        const bind = family === 7 || family === 12 || family === 13 || family === 15 || family === 16 || family === 22;
        const colour = defend || family === 11 || family === 18 ? "Water" : restore ? "Wind"
            : bind ? "Bind" : family === 3 || family === 8 ? "Fire" : family === 10 ? "Lightning"
            : family === 17 || family === 14 || family === 23 || element === "None" ? "Physical" : element;
        begin(colour, t + variant * .21, eye);
        const highlight = celestialLionTechniqueTint(moveName);
        if (highlight) mesh.material.uniforms.hot.value.set(highlight);
        if (family === 29) mesh.material.uniforms.hot.value.set(0xe2fffb);

        // Stroke a surface in local incoming coordinates. Facing follows the
        // attacker even when the camera cuts to the other side of a parry.
        function local(j: number, ahead: number, up: number, across: number, width: number) {
            point(j, x + forward * ahead - side * across, max(.069, up), z + side * ahead + forward * across, width * weight);
        }
        function ink(i: number, opacity: number, grounded = false) {
            stroke(opacity * .89, i % 2 ? .83 : .12, grounded, i % 2 ? -1.89 : 1.86, false, defend);
            stroke(opacity, i % 3 ? .97 : .51, grounded, 0, false, defend);
        }

        if (defend) {
            // Shield builds a ribbed vault. Barrier overlaps three scales
            // on the incoming side. Protect folds six petals over the body.
            const shield = family === 20, barrier = family === 21, guard = family === 27;
            const count = shield ? 5 : barrier ? 3 : guard ? 2 : 6;
            const open = ramp(t, 0, .27), rise = (.38 + .62 * open) * (1 - .39 * ramp(t, .71, 1));
            const radius = max(1.32, (ward?.radius ?? r) * 1.06) * (1 + .039 * sin(PI * t));
            for (let i = 0; i < count; i++) {
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    if (shield) {
                        const a = i * PI / count + variant * .23;
                        const d = radius * cos(PI * u) * (.77 + .27 * open);
                        local(j, d * cos(a), .13 + top * rise * bow, d * sin(a), (.08 + .059 * bow) * (1 - .42 * bow));
                    } else if (barrier || guard) {
                        // Trace the measured dome in elevation and azimuth.
                        // Broad tails must not push the plates past its rim.
                        const theta = (u - .5) * 5.87, k = i - 1;
                        const a = barrier ? .68 * k + .49 * sin(theta) : (i ? 1 : -1) * (u - .52) * 2.16;
                        const high = rise * (barrier ? .55 - .067 * Math.abs(k) + .407 * cos(theta) : .145 + .77 * u);
                        const d = radius * Math.sqrt(1 - high * high);
                        // Keep the dome large enough for the whole animal.
                        // Thin the ribs where they sweep past smaller faces.
                        local(j, d * cos(a), top * high, d * sin(a), (barrier ? .115 : .17) * bow);
                    } else {
                        const a = i * PI / 3 + u * .81;
                        const d = radius * (1.13 - .47 * u + .28 * bow);
                        local(j, d * cos(a), .14 + u * top * rise, d * sin(a), .24 * bow);
                    }
                }
                ink(i, fade * (shield ? .64 : .92));
            }
        } else if (restore) {
            // Healing opens from the feet. A cleanse parts in two sweeps
            // and scatters up and out. Rest settles inward like a breath.
            const rest = family === 28, cleanse = family === 29;
            for (let i = 0; i < 4 + detail; i++) {
                const h = (i * .619 + variant * .16) % 1;
                const a = i * 2.39996 + .47 * variant;
                const k = ramp(t, h * .18, .79 + h * .2);
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    const theta = a + (cleanse ? (i % 2 ? 1 : -1) * (k + u) * 1.74 : (.76 + .26 * h) * u + k * .58);
                    const d = r * (cleanse ? .87 + 1.61 * k + .63 * u
                        : rest ? 1.58 - .91 * k + .26 * bow : .59 + .54 * bow + .42 * k);
                    const up = rest ? 1.29 - k + .41 * u : cleanse ? .16 + .37 * u + k ** 2 * 1.61
                        : .06 + (u * .74 + k * .64) * (1.16 + h * .83);
                    local(j, d * cos(theta), up, d * sin(theta), (cleanse ? .127 : rest ? .13 : .24) * bow * (1.23 - .67 * u));
                }
                ink(i, fade * (.57 + .38 * h));
            }
        } else if (family === 4 || family === 5 || family === 19) {
            // Push and pull visibly travel in opposite directions.
            const pull = family === 5, dash = family === 19;
            const d = (pull ? 1 : -1) * (.16 + 2.16 * spread);
            for (let i = 0; i < 3; i++) {
                const a = .46 + i * 1.91;
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(u * PI);
                    const sweep = r * (pull ? 1.66 - spread : .77 + spread);
                    const along = dash ? u * 2.41 : .83 * bow + i * .19;
                    const arc = dash ? a : a + u * 2.19;
                    local(j, d + (pull ? along : -along), .94 + .73 * sweep * sin(arc), sweep * cos(arc), .18 * bow);
                }
                ink(i, .83 * (1 - t));
            }
        } else if (family === 14 || family === 23 || family === 10 || family === 12) {
            // Read the short status marks above the head in either seat.
            const mark = family === 14, daze = family === 12, stun = family === 10;
            const n = mark ? 4 : 3;
            const bearing = Math.atan2(eye.z - z, eye.x - x);
            for (let i = 0; i < n; i++) {
                const theta = 2 * PI * i / n + variant * .17 + (stun ? .46 * spread : 0);
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, v = u - .5, bow = sin(PI * u);
                    const a = daze ? theta + t * 5.82 + u * 1.79 : theta + v * 1.1;
                    const d = mark ? (.41 + (1 - spread) * .73 + Math.abs(v) * .39)
                        : stun ? .17 + .59 * u : daze ? .76 + .11 * sin(a * 3) : .48 + .26 * v + .54 * spread;
                    const p = d * cos(a) + (stun ? .069 * sin(j * 1.96) * bow : 0);
                    const y = daze ? .19 * sin(a * 2.21) : mark || stun ? d * sin(a)
                        : .71 * v + .16 * i;
                    const zDepth = daze ? d * sin(a) : .23;
                    point(j, x + cos(bearing) * zDepth - p * sin(bearing), (ward?.body?.top ?? top) + .23 + y,
                        z + sin(bearing) * zDepth + p * cos(bearing), (mark ? .123 : .1) * bow);
                }
                ink(i, fade * .96);
            }
        } else if (family === 1 || family === 2 || family === 8) {
            // An additional contact mark is only needed when the main move
            // has no physical or elemental impact of its own.
            const ground = family === 2;
            const direction = Math.atan2(dirZ, dirX);
            const size = family === 8 ? .78 : ground ? 1.33 : .92;
            fragments([x, 0, z], direction, t, ground ? "Earth" : colour, size * weight, ground ? .21 : 1);
        } else {
            const weather = family === 25, lock = family === 16, chill = family === 11;
            const descending = family === 13 || family === 15;
            const thick = family === 17, haste = family === 18, consume = family === 22;
            const drain = family === 3, venom = family === 7;
            for (let i = 0; i < (weather ? 8 : 3 + detail); i++) {
                const arc = i * 2.4 + variant * .32;
                const lift = .67 + .29 * cos(arc);
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    let h = .14, theta = arc, d = r, width = .16;
                    if (weather) {
                        d = .26 + (3.1 + lift) * spread * (.4 + .6 * u);
                        theta += 1.1 * u;
                        h += lift * u ** 3 * (1 - t);
                    } else if (thick || haste) {
                        h += (.23 + 2.8 * spread) * u * lift;
                        d *= thick ? 1.26 - .45 * u : .98 + .87 * u;
                        theta += haste ? 1.51 * u + 1.15 * t : .21 * u;
                        width = thick ? .26 : .113;
                    } else if (descending || lock || consume) {
                        h += lock ? .26 + .11 * bow : consume ? .41 + 1.37 * u : (1.43 * u + 1.2) * (1 - .77 * spread);
                        d *= lock ? 2.36 - 1.45 * spread : consume ? 1.61 - spread * u : 1.17;
                        theta += (lock ? 2.65 : consume ? 3.16 : family === 15 ? 2.2 : .55) * u;
                    } else if (chill) {
                        h += lift * spread * u * 2.44;
                        d *= .81 + .48 * u;
                        width = .36 * (1 - u);
                    } else {
                        h += .21 + lift * (u + spread) * (venom ? .87 : 1.25);
                        d *= drain ? 1.34 - spread * .92 : .94 + .21 * sin(PI * u + i);
                        theta += venom ? 1.41 * u - 2 * t : .46 * u;
                    }
                    local(j, cos(theta) * d, h, sin(theta) * d, width * bow);
                }
                ink(i, fade * .83, weather || lock);
            }
        }
        finish();
    }
    function dispose() {
        mesh.geometry.dispose();
        mesh.material.dispose();
    }
    return { mesh, draw, clear, dispose };
}
