import * as THREE from "three";
import { createArenaBrush } from "./showdown-signature-trails";
import { stoneFragment } from "./showdown-technique-geometry";
import { followsCaster, type ArenaDirection } from "./arena-direction";

type Position = readonly number[];

export interface ArenaStrokeFrame {
    direction: ArenaDirection;
    /** The emitter is sampled on the posed skin. A detached shot holds the
     * release point while a maintained stream follows the body. */
    origin: THREE.Vector3;
    wing?: THREE.Vector3;
    aim: Position;
    caster: Position;
    element: string;
    eye: THREE.Vector3;
    gather: number;
    travel: number;
    after: number;
    landed: boolean;
    ally?: Position;
    link?: "cover" | "heal" | "bond" | "block";
    dash?: number;
}

const { sin, cos, PI, max, min } = Math;
const smooth = THREE.MathUtils.smoothstep;
const tau = PI * 2;

/** Paint in the plane of the action, with a second coordinate perpendicular
 * to that plane. One draw call per active layer, no per-frame geometry. */
export function createArenaStrokes(layers: number, pigment: THREE.Texture) {
    const b = createArenaBrush(layers, pigment, 68);
    const { point, stroke, steps, mesh, detail } = b;
    const total = 7 + detail * 4, pose = new THREE.Object3D();
    const rocks = new THREE.InstancedMesh(stoneFragment(), new THREE.MeshStandardMaterial({
        map: pigment, color: 0xe0bda6, flatShading: true, roughness: .87,
    }), total);
    rocks.frustumCulled = false;
    rocks.visible = false;
    mesh.add(rocks);
    let x = 0, y = 0, z = 0, dx = 0, dz = 1, power = 1;
    const focus = new THREE.Vector3();
    function place(i: number, forward: number, up: number, across: number, width: number) {
        if (i < 0) {
            focus.set(x + forward * dx + across * dz, y + up, z + forward * dz - across * dx);
            return;
        }
        point(i, x + forward * dx + across * dz, y + up, z + forward * dz - across * dx, width * power);
    }
    function axes(ox: number, oy: number, oz: number, goal: Position) {
        x = ox; y = oy; z = oz;
        const length = Math.hypot(goal[0] - x, goal[2] - z);
        dx = length > .001 ? (goal[0] - x) / length : 0;
        dz = length > .001 ? (goal[2] - z) / length : 1;
        return length;
    }
    function burst(f: ArenaStrokeFrame) {
        const t = f.after;
        if (t < 0 || t >= 1 || !f.landed) return;
        const { paint, style } = f.direction;
        const water = f.element === "Water" || paint === "tentacle";
        const fire = f.element === "Fire", wind = f.element === "Wind", earth = f.element === "Earth";
        const high = paint === "wave" ? .43 : paint === "avalanche" ? .57 : earth && paint === "spines" ? .24 : .97;
        const bloom = 1 - (1 - t) ** 4, fade = 1 - smooth(t, .21, 1);
        axes(f.aim[0], high, f.aim[2], f.caster);
        const heading = Math.atan2(-dz, -dx);
        b.fragments(f.aim, heading, t, f.element, 1.12 * power, high);

        // Contact has a silhouette on the held frame. Keep the hot edge
        // moving away from the face as it loses energy.
        const cuts = 3 + detail;
        for (let i = 0; i < cuts; i++) {
            const sign = i % 2 ? -1 : 1, curl = .27 * sin(i * 5 + style.approach);
            const r = (.43 + .64 * bloom) * (1.04 + curl);
            for (let j = 0; j <= steps; j++) {
                const u = j / steps, width = sin(PI * u), tip = u * r;
                const a = (u - .41) * 3.3 + t * 1.79 + .43 * i;
                const thrust = -.68 * tip - .25 * bloom;
                let off: number, h: number, along: number;
                if (wind) {
                    off = sign * (.33 + sin(a) * 1.31) * r;
                    along = thrust + r * (cos(a) - .42);
                    h = (u - .5) * (1.25 + i * .33) + .31 * i - .6 + bloom * .72;
                } else if (water) {
                    off = sign * (tip + .18 * bloom + .38 * width);
                    along = thrust + .33 * sin(a + i);
                    h = (1.43 + .28 * i) * tip * (1.76 - u - t) - .24 * i;
                } else if (fire) {
                    off = sign * (.17 * i + tip * (.83 + .24 * cos(11.8 * u - t * 6 + i)));
                    along = thrust + .19 * sin(a * 2.4);
                    h = tip * (1.5 + i * .26) + .46 * width - .37 + t * .47;
                } else {
                    const breakOut = width * sin(j * 2.28 + i) * (earth ? .083 : .16);
                    off = sign * (tip * (1.6 - i * .14) + breakOut);
                    along = thrust * (1 + i * .31) + breakOut;
                    h = earth ? .088 - high + .54 * u ** 4 * (1 - t)
                        : tip * (1.47 * cos(i * 1.8) - .23) + breakOut;
                }
                const pressure = wind ? .32 : fire || water ? .37 : .14;
                place(j, along, max(.068 - y, h), off, pressure * width * (1.32 - u * .77) * (1 - .61 * t));
            }
            stroke(.9 * fade, i % 3 ? .11 : .83, earth, sign * 1.62);
            stroke(fade * (i ? .74 : 1), i % 2 ? .33 : .98, earth);
        }
    }

    function cast(f: ArenaStrokeFrame) {
        const { direction, travel: t, gather, after, origin, aim, element } = f;
        const { paint, id } = direction;
        if (!paint || after > .48 || gather <= 0) return;
        let length = axes(origin.x, origin.y, origin.z, aim);
        const tail = id === "rare-4";
        const beam = followsCaster(paint);
        const flare = smooth(gather, 0, .76) * (1 - smooth(t, .02, beam ? .9 : .42));
        // Gather under the jaw, into a wing, or up from the ground.
        // Keep separate starts so the pet's gesture is always visible.
        if (flare > 0) {
            for (let i = 0; i < 3; i++) {
                const sign = i % 2 ? 1 : -1;
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, s = 1 - u, arc = sin(PI * u);
                    const pull = (1.15 - .58 * gather) * s * (i ? .59 : 1);
                    const h = element === "Earth" ? (.08 - y) * s : element === "Fire" ? (.89 - i * .4) * pull
                        : (.81 * cos(i * 1.93 + u * 2.21 - gather)) * pull;
                    const bank = element === "Lightning" ? .16 * sin(j * 2.4 + i) * arc : .21 * arc;
                    // Ease the floor clearance back to zero at a planted talon.
                    place(j, (.82 - .26 * i) * pull, max(-y, min(.064 - y, .5 * s), h), sign * (pull * .63 + bank),
                        (beam ? .16 : .117) * arc * (.46 + u));
                }
                stroke(.86 * flare, i ? .79 : .21, false, 1.86 * sign);
                stroke(flare * .86, .96);
            }
        }
        if (t <= 0 || length < .04) return;
        const intensity = (1 - smooth(after, 0, f.landed ? .31 : .12)) * smooth(t, 0, .06);
        let height = (paint === "wave" ? .43 : .97) - y;
        const glide = .27 + (id === "mythic-10" ? .38 : 0);
        // Curve around the otter's flank before the tail wave drops to the
        // floor. A straight segment from a rear socket cuts through the body.
        const at = (j: number, p: number, up: number, across: number, w: number, ahead = 0) => {
            const arch = sin(PI * p);
            const curl = tail ? sin(PI * min(1, Math.pow(p / .54, .72))) : 0;
            const lift = tail ? .23 * curl : (paint === "wave" ? .08 : glide) * arch;
            const descent = paint === "wave" ? smooth(p, .03, .42) : p;
            place(j, length * p + ahead, max(.065 - y, height * descent + lift + up), across + curl * 1.42, w);
        };

        // The moving light shares the same arch and tail clearance.
        at(-1, t, 0, 0, 0);
        if (paint === "roar") {
            // Air peels away from the voice in staggered, widening fronts.
            // The open arcs never close over the actor's face.
            const grow = smooth(t, 0, .5);
            for (let i = -1; i < 4 + detail; i++) {
                const side = i % 2 ? -1 : 1;
                const lead = t * (1 - i * .102);
                const fan = grow * (1.61 - i * .14);
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    if (i < 0) {
                        at(j, t * u, .23 * bow * sin(u * 8 - 6 * t), .19 * bow * cos(u * 8 - 6 * t), .24 * bow * grow);
                        continue;
                    }
                    const a = (u - .5) * 3.48 + .37 * sin(t * 5 + .61 * i);
                    const r = fan * (.69 + .54 * u);
                    const p = lead - min(lead, 2.42 / length) * (1 - bow);
                    at(j, p, r * sin(a), side * r * cos(a), .25 * fan * bow * (1.45 - u));
                }
                stroke(intensity * .94, i % 3 ? .07 : .83, false, side * 1.91);
                stroke(intensity * .85, .95);
            }
        } else if (paint === "snap") {
            // Two charged jaws close at the victim. An antler divides the
            // current left and right instead of biting vertically.
            const horn = direction.style.strike === "gore";
            const split = sin(PI * t) * smooth(t, 0, .23);
            for (const sign of [-1, 1]) {
                const side = sign * split * (horn ? 1.37 : .43);
                const rise = horn ? split * (1 + sign * .22) : split * (sign * .92 + .18);
                b.discharge(x, y, z, x + dx * length * t + dz * side,
                    y + height * t + glide * sin(PI * t) + rise, z + dz * length * t - dx * side,
                    t, .82 * power, intensity, sign * 2.7 + direction.style.approach * 7, horn);
            }
        } else if (paint === "breaker") {
            // Two rising streams bank overhead before breaking down on the
            // same point. The heavy crest leads the finer spray into the fall.
            const open = smooth(t, 0, .3);
            const lift = (p: number) => 2.17 * sin(PI * p * p);
            focus.y += lift(t);
            for (let i = 0; i < 2 + detail; i++) {
                const side = i % 2 ? -1 : 1;
                const lead = t - .041 * i * sin(PI * t);
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    const p = lead * (.24 + .76 * u);
                    const fan = sin(PI * p) * (1.29 - .14 * i);
                    const fall = sin(5.4 * u - 4 * t + i) * .39;
                    at(j, p, lift(p) + fan * fall, side * fan * (.85 + fall),
                        open * (.53 - .059 * i) * bow * (.41 + u));
                }
                stroke(intensity, i % 2 ? .86 : .08, false, side * 1.87, true);
                stroke(intensity * .91, .8);
            }
        } else if (paint === "bind" || paint === "seal") {
            // Marks travel point-first, trailing two barbs. A snare starts
            // as paired cords and twists into a knot around its leading end.
            const knot = paint === "bind";
            const open = smooth(t * length, 0, 1.38);
            for (let i = knot ? 1 : 0; i <= 2; i++) {
                const side = i === 1 ? -1 : 1;
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    const p = t - (1 - u) * min(t, (knot ? 6.71 : i ? 1.43 : 3.2) / length);
                    const a = p * 17 - 8 * t + (knot ? 2.17 * u ** 4 : 0);
                    const span = side * open * (knot ? .57 * bow : i ? .52 * (1 - u) : 0);
                    at(j, p, knot ? span * cos(a) : span * .73, knot ? span * sin(a) : -span,
                        open * bow * (knot || i ? .16 : .39 * u));
                }
                stroke(intensity, i === 2 ? .78 : .12, false, side * 2.12, true);
                stroke(intensity * .92, .96, false, 0, true);
            }
        } else if (paint === "wave" || paint === "tentacle") {
            const whip = paint === "tentacle";
            const advance = whip ? t * (.76 + .24 * t) : t;
            const open = smooth(t, 0, .38);
            for (let i = 0; i < 3 + detail; i++) {
                const band = i - 1 - detail * .5, rise = .5 + .5 * cos(i * 1.79);
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps;
                    const p = advance * (whip ? u : u * .61 + .39);
                    const a = 6.8 * u - 5.9 * t + band * .75;
                    const swell = sin(PI * u) * open;
                    const crest = whip ? sin(a) * .85 : (.32 + .67 * rise) * (.69 + .81 * sin(6.7 * u - 2.95));
                    const side = whip ? .82 * cos(a) + .12 * band : .55 * band + .13 * cos(a);
                    const body = whip ? .41 - .29 * u : .24 + rise * .17;
                    at(j, p, swell * crest, side * swell, body * swell,
                        whip ? 0 : .22 * sin(6 * u) * swell);
                }
                stroke(intensity * .91, i % 2 ? .32 : .88, false, i % 2 ? -1.62 : 1.74);
                stroke(intensity * .76, .89);
            }
            if (!whip) {
                // The lip rolls over at different times across the breaker.
                // Each outer stream peels away as the centre curls down.
                for (let i = -1; i <= 1; i++) {
                    for (let j = 0; j <= steps; j++) {
                        const u = j / steps, a = 3.88 * u - 1.95 + t * 1.67 + i * .29;
                        const r = (.74 + .19 * cos(i * 2.86)) * open * (1 - smooth(after, 0, .29));
                        const curl = (1 - .46 * u) * r;
                        at(j, t, .76 * r + curl * sin(a), r * (i + .43 * (u - .5)),
                            .44 * r * sin(PI * u), curl * cos(a) - r * .31);
                    }
                    stroke(.95 * intensity, i ? .94 : .12, false, i < 0 ? -1.78 : 1.81);
                    stroke(.91 * intensity, 1);
                }
                for (const sign of [-1, 1]) {
                    for (let j = 0; j <= steps; j++) {
                        const u = j / steps;
                        at(j, t * (.74 + .26 * u), -.31 + .1 * sin(u * 8.7),
                            sign * (.18 + 1.57 * (1 - u)) * open, .19 * sin(PI * u));
                    }
                    stroke(intensity * .87, .98, true, 1.8);
                }
            }
        } else if (paint === "feathers") {
            // One leading quill and two staggered pairs. A feather carves a
            // path through the air and sheds the wake from its trailing edge.
            const fan = sin(PI * t), open = smooth(t, 0, .28);
            for (let i = 0; i < 5; i++) {
                const pair = Math.ceil(i / 2), sign = i % 2 ? 1 : -1;
                const source = i && f.wing ? f.wing : origin;
                length = axes(source.x, source.y, source.z, aim);
                height = .97 - y;
                const lead = t - (.093 * pair + .017 * (i % 2)) * fan;
                const scale = (1.27 - .21 * pair) * open;
                const tilt = sin(1.74 * i) * .92 + .38;
                for (let layer = 0; layer < 2; layer++) {
                    const flight = layer === 1;
                    for (let j = 0; j <= steps; j++) {
                        const u = j / steps, bow = sin(PI * u);
                        const p = max(0, lead - (1 - u) * min(lead, (flight ? 1.51 : 4.71) * scale / length));
                        const arc = sin(PI * p);
                        const lift = tilt * arc + scale * (flight ? .22 * bow : .19 * sin(8 * u - 5 * t + i) * bow);
                        const rake = sign * (pair * .81 * arc + scale * (flight ? .14 * bow : -.17 * bow));
                        const quill = (.34 + .074 * sin(23 * u)) * (1.62 - u) * bow;
                        at(j, p, lift, rake, (flight ? quill : .19 * u * bow) * scale);
                    }
                    stroke(intensity * (flight ? .98 : .8), flight ? .12 : .87, false, sign * (flight ? 1.39 : 2.4), true);
                    stroke(intensity * (flight ? .9 : .45), flight ? .91 : .42, false, 0, true);
                }
            }
        } else if (paint === "claws" || paint === "crescent") {
            const claws = paint === "claws", rake = claws ? .91 : 1.36;
            // Hold both crescent tips together as they clear the muzzle. On
            // the narrow camera their trailing edges cross the eyes if they
            // fan out at the same instant as a short claw rake.
            const open = smooth(t, 0, .26) * (1 - smooth(after, 0, .33))
                * (claws ? 1 : .22 + .78 * smooth(t, .075, .65));
            const swing = sin(PI * t);
            for (let i = 0; i < (claws ? 3 : 2); i++) {
                const line = i ? i === 1 ? -1 : 1 : 0;
                const scale = rake * open * (1 - i * (claws ? .09 : .36));
                const lead = t - i * (claws ? .038 : .13) * swing;
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, c = (u - .5) * scale;
                    const bow = sin(PI * u);
                    const p = lead - (1 - bow) * min(lead, 1.4 * scale / length);
                    const drift = line * open * (claws ? .39 : .68);
                    at(j, p, (claws ? 1.52 * c : .77 * c + swing * .39) - drift,
                        (claws ? 1.84 : 2.33) * c + drift, (claws ? .276 : .33) * bow * scale * (1.4 - .73 * u));
                }
                stroke(intensity, i ? .24 : .05, false, i ? -2.27 : 2.21);
                stroke(intensity * .93, i === 1 ? .58 : 1);
                // Sharpen each trailing point with a much thinner speed cut.
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps;
                    at(j, lead * (.52 + .47 * u), (.48 - line * .39) * scale * (1 - u),
                        (.55 + line * .53) * scale * (1 - u), .14 * scale * u * sin(PI * u));
                }
                stroke(intensity * .84, .9, false, -2.37);
            }
        } else if (paint === "fangs" || paint === "lance") {
            const bite = paint === "fangs";
            const open = smooth(t, 0, .32);
            if (element === "Lightning") {
                const back = bite ? 0 : max(0, t - .67);
                b.discharge(x + dx * back * length, y + back * height + glide * sin(PI * back), z + dz * back * length,
                    x + dx * length * t, y + t * height + glide * sin(PI * t), z + dz * length * t,
                    t, power, intensity, direction.style.approach * 11);
            }
            for (const sign of [-1, 1]) {
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, rear = 1 - u, bow = sin(PI * u);
                    const p = t - min(t, (bite ? 2.73 : 3.81) / length) * rear;
                    const arch = open * (bite ? (1 - u ** 4) * sin(u * 1.97) * .9 : bow * .16);
                    const width = bite ? bow * u * .48 : .29 * (u < .61 ? u / .61 : rear / .39);
                    at(j, p, sign * arch, sign * (.18 * bow + .26 * arch), open * width);
                }
                stroke(intensity * .97, sign > 0 ? .93 : .08, false, sign * 1.97, true);
                stroke(intensity * .89, sign > 0 ? .94 : .47, false, 0, true);
            }
        } else if ((paint === "spines" && element === "Earth") || paint === "avalanche") {
            // A fist throws a single stone. Shell Bash raises fixed slabs
            // along the lane. A ram drives a wedge of plates before it.
            const ram = paint === "avalanche";
            const throwStone = !ram && direction.style.strike === "palm";
            const lead = ram ? .23 : .31, ground = ram ? .57 : .19;
            const release = smooth(length * t, 0, 1.65);
            focus.y = throwStone ? y + height * t + .62 * sin(PI * t) : y + (ground - y) * smooth(t, 0, lead);
            for (const sign of [-1, 1]) {
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, p = t * u, a = 13 * u - 3 * t + sign;
                    const h = throwStone ? height * p + .62 * sin(PI * p) : (ground - y) * smooth(p, 0, lead);
                    const r = sin(PI * u) * release;
                    place(j, p * length, h + (throwStone ? .36 : .1) * sin(a) * r,
                        sign * r * ((ram ? .94 : .38) + .2 * cos(a)), (.19 + .15 * u) * r);
                }
                stroke(intensity, .96, false, sign * 1.86);
                stroke(intensity * .77, .7);
            }
            // All positions are evaluated from the playback clock. No chip
            // advances during hit-stop or jumps on a change of frame rate.
            rocks.visible = intensity > .001;
            rocks.count = 0;
            for (let i = 0; i < total; i++) {
                const chip = i > 5;
                const seed = i * 2.39996;
                const v = i ? (i * .61803) % 1 : 0;
                const lane = ram ? t - v * min(t, (chip ? 3.1 : 1.1) / length)
                    : throwStone ? t * (1 - v * .62) : .15 + .82 * v;
                const age = t - lane + .21 * max(0, after);
                const grow = ram ? release : throwStone ? smooth(lane, 0, .16)
                    : release * smooth(age, -.13, .08) * (1 - smooth(age, .12, .47));
                if (grow < .001) continue;
                const a = seed - t * (throwStone ? 4 : .51);
                const scatter = (i ? chip ? .91 : .43 : 0) * grow;
                const aside = ram ? Math.sign(cos(seed)) * (chip ? .69 + v : v) * grow : scatter * cos(a);
                const size = (chip ? .126 : i ? ram ? .44 : .32 : .61) * grow * intensity * (.85 + .15 * cos(i));
                const alt = ram ? focus.y + scatter * sin(seed + (chip ? t * 12 : 0))
                    : throwStone ? y + height * lane + .62 * sin(PI * lane) + scatter * sin(a)
                    : (chip ? .57 + .91 * sin(seed) ** 2 : .23) * grow;
                pose.position.set(x + lane * length * dx + aside * dz, max(.02, alt), z + lane * length * dz - aside * dx);
                if (ram && !chip) pose.rotation.set(.58 - .53 * v, Math.atan2(dx, dz), -.4 * aside, "YXZ");
                else pose.rotation.set(a, seed + t, .36 * sin(seed) + (throwStone ? -3 * t : .14), "XYZ");
                pose.scale.set(size, size * (ram ? 1.53 : throwStone ? .95 : 2.71), size * .85);
                pose.updateMatrix();
                rocks.setMatrixAt(rocks.count++, pose.matrix);
            }
            rocks.instanceMatrix.needsUpdate = true;
        } else {
            const drops = paint === "drops", spines = paint === "spines", spiral = paint === "spiral";
            const comet = paint === "comet", brush = paint === "brush";
            const open = smooth(t, 0, .31);
            const lines = drops || spines ? 5 : spiral ? 3 : 2 + detail;
            for (let i = 0; i < lines; i++) {
                const turn = i * 2.4 + direction.style.approach * 6;
                const central = i === 0;
                const lag = spines || drops ? (i % 3) * .099 : .024 * i;
                const lead = t - lag * sin(PI * t);
                const span = min(lead, (drops ? 1.49 : spines ? 2.54 : 4.86 - .37 * i) / length);
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u), p = lead - span * (1 - u);
                    const a = turn + (spiral ? 7.7 * u - 6.6 * t : brush ? .89 * sin(6.14 * u - 4 * t) : .42 * u);
                    const spread = (drops || spines ? central ? 0 : .91 : spiral ? .67 : central ? 0 : .72 * (1 - u)) * sin(PI * p);
                    const press = spines ? .29 * (u < .36 ? u / .36 : (1 - u) / .64)
                        : drops ? .64 * u * u * Math.sqrt(max(0, bow)) : brush ? (.34 + .077 * cos(15 * u)) * bow
                        : comet && central ? 1.28 * bow * u ** 3 : .252 * bow;
                    const lift = sin(PI * p) * (spines ? .31 : drops ? .68 + .36 * cos(turn) : brush ? .41 * sin(p * 8 + turn) : 0);
                    at(j, p, spread * sin(a) + lift, spread * cos(a), press * open);
                }
                stroke(intensity * .99, i % 2 ? .91 : .12, false, i % 2 ? -2.21 : 1.86, !spiral);
                stroke(intensity * (central ? .95 : .7), i % 2 ? .26 : .95, false, 0, !spiral);
            }
        }
    }

    function partnership(f: ArenaStrokeFrame) {
        const { link, ally, travel, after, origin, gather } = f;
        if (!link || !ally) return;
        const defending = link === "block" || link === "cover";
        const end = link === "bond" ? f.caster : f.aim;
        const length = axes(ally[0], ally[1] + .91, ally[2], end);
        const reach = link === "bond" ? smooth(gather, 0, .9)
            : defending ? smooth(travel, 0, .88) : travel;
        const fade = smooth(reach, 0, .19) * (1 - smooth(link === "bond" ? travel : after, .05, .71));
        if (fade <= .001 || length < .01) return;
        // A short leading stroke runs between the actual partners. The
        // three leaves catch up with it at different heights, then disperse.
        const arrival = link === "bond" ? travel : max(0, after);
        for (let i = 0; i < 4; i++) {
            const side = i % 2 ? 1 : -1;
            const head = reach - i * .064 * sin(PI * reach);
            const span = min(head, i ? .23 : .71) * (1 - smooth(arrival, 0, .7));
            for (let j = 0; j <= steps; j++) {
                const u = j / steps, t = head - (1 - u) * span;
                const wave = sin(PI * t);
                const wing = wave * (.28 + .16 * i) * side;
                const landing = (end[1] + .96 - y) * t;
                place(j, t * length, landing + wave * (defending ? .28 : 1.19 - .25 * i),
                    wing + .17 * sin(2 * t * PI), (i ? .14 : .215) * sin(PI * u) * (.51 + .65 * u));
            }
            stroke(fade * .89, i ? .13 : .87, false, side * 1.88, true, defending);
            if (!i) stroke(.91 * fade, .98, false, 0, true, defending);
        }
        if (defending && reach >= .5) {
            // A pair of crossed sweeps turns into the oncoming blow.
            axes(end[0], end[1] + .86, end[2], link === "block" ? f.caster : [origin.x, origin.y, origin.z]);
            const arc = smooth(reach, .5, 1);
            for (let i = -1; i <= 1; i++) {
                for (let j = 0; j <= steps; j++) {
                    const t = j / steps, a = (t - .5) * 4.55 * arc;
                    place(j, .94 + .39 * cos(a), .83 * sin(a) + i * .19 + .17,
                        i ? sin(a) * i * .91 : cos(a) * .77, .23 * sin(PI * t));
                }
                stroke(fade, .96, false, 1.45, false, true);
                stroke(fade, .78, false, 0, false, true);
            }
        }
    }

    function melee(f: ArenaStrokeFrame) {
        const p = f.dash ?? 0;
        if (p <= 0 || f.after >= .51 || (!f.landed && p >= 1)) return;
        const { id, style } = f.direction;
        const fog = id === "rare-12";
        const { origin } = f;
        axes(origin.x, origin.y, origin.z, f.aim);
        const fade = sin(PI * p), tracks = p >= 1 ? 0 : fog ? 5 + detail : 2;
        for (let i = 0; i < tracks; i++) {
            const angle = tau * (i + .5) / tracks;
            for (let j = 0; j <= steps; j++) {
                const u = j / steps;
                const r = fog ? .68 * (1 - u * .38) : .23 * (1 - u);
                const a = angle + (fog ? u * 4.6 + p * 2 : u * .64);
                const width = (fog ? .68 : .1) * sin(PI * u);
                place(j, -(1 - u) * (fog ? 2.8 : style.heavy ? .84 : 1.43), sin(a) * r, cos(a) * r, width);
            }
            stroke(fade * (fog ? .6 : .67), .89, false, 1.42);
            if (!fog) stroke(fade * .66, .91);
        }
        // Trace the last part of the physical strike from the animated
        // socket. The animal holds during impact, then the tips follow
        // through and lose pressure without collapsing back into the limb.
        const { strike } = style;
        const open = smooth(p, .69, 1);
        const opacity = open * (1 - smooth(f.after, .07, .51));
        if (opacity <= .001 || !f.landed) return;
        const flow = smooth(f.after, 0, .47);
        const reach = (.38 + .62 * open) * (1 + .25 * flow);
        const bank = style.approach < 0 ? -1 : 1;
        function trace(j: number, along: number, up: number, across: number, w: number) {
            place(j, along * reach, max(.035 - y, up * reach), across * reach, w * (1 - .48 * flow));
        }
        function edge(i: number, flat = false) {
            const sign = i % 2 ? -1 : 1;
            stroke(.86 * opacity, i % 2 ? .14 : .8, flat, sign * 1.88);
            stroke(.96 * opacity, i % 2 ? .64 : .98, flat);
        }
        if (strike === "pounce" || style.flight) {
            const dive = strike === "dive", swoop = strike === "swoop";
            for (let i = -1; i <= 1; i++) {
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u), v = u - .5;
                    // Broad wing cuts bank sideways. Diving talons hook
                    // back at the end of the downstroke. Paws rake across.
                    const up = swoop ? .36 * bow + i * .23 - .31 * flow
                        : (.51 - u) * (dive ? 2.23 : 1.71) * (1 - i * .12) + i * .12 - .36 * flow;
                    const across = swoop ? v * (2.93 - .31 * i) : (dive ? .37 : 1.08) * v + .28 * i + .37 * flow;
                    const along = dive ? .49 * bow - .68 * u ** 4 : .8 * bow - .53;
                    trace(j, along + flow * .23, up, bank * across, (.155 - .096 * v) * bow);
                }
                edge(i);
            }
        } else if (strike === "bite" || strike === "coil") {
            const snake = strike === "coil";
            for (let i = -1; i <= 1; i += 2) {
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    // A pair of long, inward-turning fangs or the opposing
                    // arcs of an upper and lower jaw closing together.
                    const up = snake ? .94 - 1.26 * u - .36 * flow : i * (.73 - .62 * u) * (1 - .78 * flow);
                    const across = snake ? i * (.36 - .28 * u ** 3) : .46 * i * bow;
                    trace(j, (snake ? .69 : .84) * bow - .41 + flow * .23, up, across, (.246 - .19 * u) * bow);
                }
                edge(i < 0 ? 0 : 1);
            }
        } else if (strike === "slam") {
            // The descending weight stops at the paving. Floor cracks
            // share that landing point and only travel out after contact.
            for (let sign = -1; sign <= 1; sign += 2) {
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    place(j, .38 * bow, (1 - u) * .78 * open + (.075 - y) * u, sign * .39 * bow, .22 * bow);
                }
                edge(sign < 0 ? 0 : 1);
            }
            if (f.after >= 0) {
                for (let i = 0; i < 5; i++) {
                    const a = (i - 2) * .96 + .22 * bank;
                    for (let j = 0; j <= steps; j++) {
                        const u = j / steps, d = (.71 + 1.11 * flow) * u;
                        const bend = .13 * sin(u * 14 + i) * (1 - u);
                        place(j, d * cos(a + bend), .073 - y, d * sin(a + bend), .097 * sin(PI * u) * (1 - u * .76));
                    }
                    edge(i, true);
                }
            }
        } else if (strike === "gore" || strike === "palm" || strike === "ram") {
            const tine = strike === "gore", fist = strike === "palm";
            for (let i = 0; i < (tine ? 4 : fist ? 5 : 3); i++) {
                const sign = i % 2 ? -1 : 1;
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    if (tine) {
                        // Short branches start on the rising horn.
                        const v = i < 2 ? u : .5 + .32 * u;
                        trace(j, .87 * v - .13, v * (1.14 + .26 * flow) - .32,
                            sign * (.41 * sin(v * 2.1) + (i < 2 ? 0 : .36 * u)), (i < 2 ? .186 : .102) * bow);
                    } else {
                        // A broad palm drives four short cuts ahead of
                        // the wrist. A ram compresses a rolling bow wave.
                        const finger = fist && i > 0;
                        const a = (u - .5) * (fist ? 3.13 : 2.54);
                        const r = fist ? .66 : .81 + .49 * flow;
                        const along = finger ? u * (1.03 - .09 * Math.abs(i - 2)) - .16
                            : r * cos(a) - .33 - (fist ? 0 : .16 * i) + .27 * flow;
                        const up = finger ? .22 * bow : fist ? -.37 + .31 * bow : (i - 1) * (.32 + .16 * bow);
                        trace(j, along, up, finger ? (i - 2.5) * (.21 + .13 * u) : r * sin(a), (finger ? .115 : .21) * bow);
                    }
                }
                edge(i);
            }
        } else {
            const wake = strike === "swim", spring = strike === "spring", quick = strike === "skitter";
            // Split the water at the chest, lift a kick in two scoops,
            // scatter quick low cuts, or shear past in a single bank.
            for (let i = 0; i < (quick ? 5 : wake ? 4 : 2); i++) {
                const sign = i % 2 ? -1 : 1;
                for (let j = 0; j <= steps; j++) {
                    const u = j / steps, bow = sin(PI * u);
                    if (wake) {
                        const crest = i < 2 ? .5 : .27;
                        place(j, .44 - (1.63 + flow) * u, (.09 - y) * u + crest * bow,
                            sign * u * (1.46 + .35 * bow + flow * .51 - i * .13), .16 * bow);
                    } else if (spring) {
                        trace(j, .81 * bow - .46 + .28 * flow, 1.42 * u - .62 + .48 * flow,
                            sign * (.21 + .37 * bow), .192 * bow);
                    } else if (quick) {
                        trace(j, .86 * u - .22, .37 * bow - .24 + .09 * sin(i * 3.7),
                            (i - 2) * (.14 + .34 * u), .092 * bow);
                    } else {
                        trace(j, (u - .56) * 2.14 + .44 * flow, sign * (.19 + .22 * bow),
                            bank * (.81 * bow - .37 - .23 * i), .148 * bow);
                    }
                }
                edge(i);
            }
        }
    }

    function draw(f: ArenaStrokeFrame) {
        rocks.visible = false;
        focus.copy(f.origin);
        const colour = f.link === "heal" ? "Wind" : f.link === "cover" ? "Water"
            : f.element === "None" ? f.direction.element : f.element;
        b.begin(colour, f.gather + f.travel + max(0, f.after), f.eye);
        power = .81 + .105 * f.direction.style.presence;
        if (f.direction.paint) {
            cast(f);
            burst(f);
        } else if (f.dash !== undefined) melee(f);
        partnership(f);
        b.finish();
    }
    function dispose() {
        rocks.dispose();
        rocks.geometry.dispose();
        rocks.material.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
    }
    function clear() {
        b.clear();
        rocks.visible = false;
    }
    return { mesh, focus, clear, draw, dispose };
}
