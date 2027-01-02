// Coordinates here are measured in the skeleton's space, with +Z facing
// the defender. The route and the ankle targets use the same distance curve.
const unit = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => x * x * (3 - 2 * x);

/** Short acceleration under the hind feet, then a constant speed through
 * the airborne part. The last few frames of a retreat absorb the landing. */
export function strideProgress(phase: number, returning: boolean) {
    const t = unit(phase / (returning ? .93 : 1));
    const ramp = .18;
    const edge = Math.min(t, 1 - t);
    const distance = (edge < ramp ? edge * edge / (2 * ramp) : edge - ramp / 2) / (1 - ramp);
    return t <= .5 ? distance : 1 - distance;
}

export function strideWindow(time: number) {
    const returning = time >= .74;
    const phase = returning ? (time - .74) / .255 : (time - .34) / .2;
    if (phase <= 0 || phase >= 1) return null;
    const distance = strideProgress(phase, returning);
    return distance > 0 && distance < 1 ? { returning, distance, phase } : null;
}

type Step = NonNullable<ReturnType<typeof strideWindow>>;
type Foot = { x: number; y: number; z: number };
export type Footwork = "bound" | "sprawl" | "heavy" | "hop" | "run" | "tripod" | "scuttle";

export type AttackCurve = {
    length: number;
    sample: (progress: number) => { x: number; z: number; dx: number; dz: number };
};

function beatCount(span: number, reach: number, style: Footwork, returning: boolean, steps?: number) {
    const tripod = style === "tripod" || style === "scuttle";
    if (steps !== undefined) return steps * (tripod ? 2 : 1);
    if (style === "hop") return 1;
    const length = tripod ? 2.3 : style === "heavy" ? 3.2 : style === "run" ? 3.5 : returning ? 4 : 5.2;
    return Math.min(returning || tripod ? 3 : 2, Math.max(1, Math.ceil(span / reach / length)));
}

/** On a curved charge, face along the path at each footfall. Change heading
 * while the feet are clear, then reach back to the actual print on the arc. */
export function bendAttackStride(curve: AttackCurve, step: Step, span: number, height: number, style: Footwork) {
    const beats = beatCount(span, Math.max(.001, height), style, step.returning);
    const at = step.returning ? 1 - step.distance : step.distance;
    const from = Math.min(beats - 1, Math.floor(at * beats));
    const here = curve.sample(at);
    const a = curve.sample(from / beats), b = curve.sample((from + 1) / beats);
    // Alternating supports can still carry weight a quarter beat either
    // side of centre. A bounding animal lifts both pairs sooner.
    const plant = style === "run" || style === "tripod" || style === "scuttle" ? .27 : .18;
    const t = ease(unit((at * beats - from - plant) / (1 - 2 * plant)));
    const turn = Math.atan2(b.dx * a.dz - b.dz * a.dx, a.dx * b.dx + a.dz * b.dz);
    const yaw = Math.atan2(a.dx, a.dz) + turn * t;
    const scale = span / curve.length;
    const s = Math.sin(yaw) * scale, c = Math.cos(yaw) * scale;
    function offset(delta: Foot, distance: number) {
        const target = curve.sample(unit(at + distance / span));
        const x = target.x - here.x, z = target.z - here.z;
        delta.x += x * c - z * s;
        delta.z += x * s + z * c;
    }
    return { yaw, offset };
}

/** Keep a foot over one point on the floor throughout its supporting
 * interval. Travel between successive prints is a toe-off, a folded swing
 * and a reach, with the leading pair landing before the trailing pair. */
export function attackStride(step: Step, span: number, height: number, style: Footwork,
    steps?: number, angle = 0, retreat = Math.cos(angle) < 0, bend?: ReturnType<typeof bendAttackStride>) {
    const { distance, returning } = step;
    const run = style === "run", heavy = style === "heavy", crab = style === "scuttle";
    const tripod = style === "tripod" || crab;
    const hop = style === "hop";
    const reach = Math.max(.001, height);
    const beats = beatCount(span, reach, style, returning, steps);
    const width = span / beats;
    const size = Math.min(reach, width * .48);
    // The run may be oblique to the animal's gaze. Keep the distance
    // correction on the path, including on a backstep away from a target.
    const lateral = Math.sin(angle), forward = Math.cos(angle);
    const direction = returning ? -1 : 1;
    const along = distance * span;
    const cycle = distance * beats;
    const beat = Math.min(beats - 1, Math.floor(cycle));
    const at = cycle - beat;
    // The rear feet finish the push before the centre of mass rises.
    // On long routes the middle plant is a second push, not a stop.
    const plant = (run ? .29 : .20) * size / width;
    const air = unit((at - plant) / (1 - 2 * plant));
    const arc = tripod ? 0 : Math.sin(Math.PI * air) ** 2;
    const lift = tripod ? 0 : size * arc * (heavy ? .29 : hop ? 1.03 :
        returning ? (beat === beats - 1 ? .38 : .46) : beat === beats - 1 ? .55 : .34);
    const crouch = (1 - arc) * ease(Math.min(1, along / (.285 * size), (span - along) / (.285 * size)));
    // On a sprawling leg the shin sits almost parallel to the floor.
    // Load that stance with a shallow crouch so the knee clears the stone.
    const sink = size * (tripod ? .065 : heavy ? .062 : style === "sprawl" ? .039 : .113) * crouch;

    function swing(paw: string, delta: Foot, length = reach) {
        const left = paw.endsWith("L");
        const front = paw.startsWith("front");
        const side = left ? 1 : -1;
        // Opposite tripods on six legs. Two-legged fighters alternate
        // the supporting foot. The second pair leads a backward jump.
        // A crab's outer leg sits between its middle and front legs.
        // Split its four prints on each side in anatomical order.
        const otherSet = paw.startsWith("leg_mid_") || (crab && paw.startsWith("leg_front_"));
        const first = tripod ? left !== otherSet : run ? left : front;
        // The bearing can pass through broadside in flight. Preserve the
        // leading foot chosen at takeoff even as the reach rotates.
        const lead = first !== (returning !== retreat);
        const stagger = run || tripod || hop ? 0 : side * (heavy ? .052 : .033);
        const bias = tripod ? (lead ? -.22 : .22) : run ? (lead ? -.19 : .19)
            : ((lead ? -.154 : .154) + stagger) * size / width;
        const start = Math.max(0, Math.min(beats - 1, Math.floor(cycle - bias)));
        const a = start === 0 ? 0 : (start + bias) * width;
        const b = start + 1 === beats ? span : (start + 1 + bias) * width;
        const last = b === span;
        const plantWidth = Math.min((b - a) * .48, size);
        // Shorter pendulums on a crab keep consecutive toes from crossing.
        const grip = crab ? .094 : .075;
        const release = a + (tripod ? (lead && a === 0 ? .035 : grip) : a === 0 ? (lead ? .075 : .194) + stagger : .145) * plantWidth;
        const contact = b - (tripod ? (!lead && last ? .035 : grip) : last ? (lead ? .194 : .075) - stagger : .145) * plantWidth;
        const u = unit((along - release) / (contact - release));
        const carry = Math.sin(Math.PI * u);
        const liftFoot = tripod ? carry : carry * Math.sqrt(carry);
        // Interpolate in the world, then subtract the route translation.
        // Only limit the airborne swing. Planted targets retain their exact
        // distance, even on a short charge against a much larger opponent.
        const raw = a + (b - a) * ease(u) - along;
        const flat = size * (crab ? .1 : tripod ? .078 : heavy ? .25 : .23);
        const room = size * (crab ? .039 : tripod ? .129 : heavy ? .063 : .14);
        const stretch = Math.abs(raw) <= flat ? raw
            : Math.sign(raw) * (flat + room * Math.tanh((Math.abs(raw) - flat) / room));
        // A long bound reads through the paws reaching apart underneath the
        // body. During a sprint, drive the opposite arm and leg forward.
        // A broad chest can hide the whole stride when both pairs gather
        // underneath it. The trailing legs push back as the forearms reach.
        const reachForward = heavy ? .167 : .215;
        const reachBack = heavy ? -.139 : -.193;
        const extend = tripod ? 0 : size * arc * (lead ? reachForward : reachBack);
        // Keep a sideways push within the animal's stance. Only narrow the
        // airborne reach, after the last toe has actually released.
        const sideReach = Math.max(flat, Math.abs(stretch)) - flat;
        if (bend) {
            bend.offset(delta, direction * stretch);
            delta.z += direction * extend;
        } else {
            delta.x += direction * lateral * (stretch - .88 * Math.sign(stretch) * sideReach);
            delta.z += direction * forward * (stretch + extend);
        }
        const folding = Math.abs(stretch) / size * (tripod ? .065 : .235);
        delta.y += size * (liftFoot * (crab ? .185 : tripod ? .242 : heavy ? (lead ? .264 : .205) : lead ? .33 : .285)
            + folding * ease(Math.min(1, 5 * carry)));
        let curl = direction * liftFoot * (.38 - .62 * u);
        if (hop && !front) {
            // A frog or toad has well over twice its resting height in
            // folded leg. Unfold from the hip through the ankle, with a
            // shorter kick for a rabbit. Draw the feet back under the
            // belly before contact. A backward hop reaches later to land.
            const long = unit((length / reach - 1.3) / 1.05);
            const heading = direction * forward;
            const kick = ease(unit(u / .39)) * ease(unit((.83 - u) / .44));
            const catchStep = ease(unit((u - .17) / .44)) * ease(unit((1 - u) / .39));
            const push = Math.max(0, heading) * kick + .54 * Math.max(0, -heading) * catchStep;
            delta.z -= size * (.211 + .879 * long) * push;
            delta.y -= size * (.107 - .054 * long) * push;
            // Let the webbed toes trail behind after takeoff, then sweep
            // them back under the ankle as the knees recover.
            // The arc is smaller on a short hop. Wait for clearance
            // before pointing the long toes down through the vertical.
            const trail = ease(unit((u - .075) / .37)) * ease(unit((.81 - u) / .365));
            const unfold = 1.98 * long * trail * Math.max(0, heading) * ease(unit(lift / reach));
            curl += .20 * push + unfold * size / reach;
        }
        // A shuffle has much less clearance than a charge. Scale the
        // toe roll with the step so a long pad or claw cannot dig in.
        return curl * (size / reach);
    }
    return { lift, sink, swing, arc, beats, at };
}
