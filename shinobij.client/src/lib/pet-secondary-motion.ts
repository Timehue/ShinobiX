import { Euler, Quaternion, Vector3, type Object3D, type SkinnedMesh } from "three";
import { petTailClearance } from "./pet-tail-clearance";

interface FlowFrame {
    time: number;
    delta: number;
    drive: number;
    charge: number;
    recoil: number;
    resting: boolean;
    fallen: boolean;
    travelClip: boolean;
}

const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x));

// During the four travel takes the main wave already lives in the GLB.
// Attack, cast, hit, guard and celebration retain their source keyframes.
// Here only the flexible child bones respond to the movement of their
// sockets. One integration per bone drives both the mesh and its ink.
const appendageName = /^(?:curl_([0-3])_([2-6])|bat_wing_(upper|mid|tip)|digit_([0-3]))\.?([LR])$/;
const tailJoint = /^(?:tail_(?:[1-3]|flex_\d+)|fluke)$/;
function flexible(name: string) {
    return name.startsWith("flow_") || appendageName.test(name) || tailJoint.test(name);
}

// All lengths are measured along the live chain. The intervening original
// animation sockets are intentionally skipped. A fan pitches as a unit, a
// fluke thrusts sideways, and a hanging brush has a heavier, slower return.
function tailPerformance(surface: Object3D, id: string) {
    const chain: Object3D[] = [];
    let wing = false, fore = false;
    surface.traverse(node => {
        if (tailJoint.test(node.name)) chain.push(node);
        if (/^wing_upper\.?L$/.test(node.name)) wing = true;
        if (/^front_upper\.?L$/.test(node.name)) fore = true;
    });
    const coil = chain.some(node => node.name === "tail_flex_9");
    const fish = !coil && chain.some(node => node.name === "tail_flex_1" || node.name === "fluke");
    const fan = wing && !fore;
    const cub = id === "starter-lightning" || id === "starter-fire" || id === "standard-24" || id === "standard-29";
    const heavy = id === "mythic-15" || id === "legendary-15" || id === "legendary-8" || id === "mythic-0";
    const speed = fish ? 5.46 : fan ? 4.54 : heavy ? 2.8 : cub ? 7.12 : 3.94;
    const links = new Map<Object3D, { u: number; weight: number }>();
    chain.forEach((joint, index) => {
        const u = (index + 1) / chain.length;
        // The first turns of a grounded coil are load-bearing. Their
        // exact authored transforms are used by the floor contact probe.
        if (coil && index < chain.length - 3) return;
        links.set(joint, { u, weight: (.34 + .66*u) * (heavy ? .78 : cub ? 1.31 : 1) });
    });
    return { links, fan, coil, fish, speed };
}

export function createPetSecondaryMotion(surface: Object3D, outline: Object3D | null, element = "", id = "") {
    const train = tailPerformance(surface, id);
    function socket(node: Object3D) {
        return { node, last: new Quaternion(), spin: new Vector3() };
    }
    const pivots = new Map<Object3D, ReturnType<typeof socket>>();
    const ink = new Map<string, Object3D>();
    outline?.traverse(node => { if (flexible(node.name)) ink.set(node.name, node); });
    const makeLink = (node: Object3D) => {
        // Loaders may remove punctuation from the joint names. Restrict
        // this pass to free arm joints, never the two grounded bases.
        const appendage = appendageName.exec(node.name);
        const arm = appendage?.[1] === undefined ? -1 : Number(appendage[1]);
        const shaft = appendage?.[3];
        const finger = appendage?.[4] === undefined ? -1 : Number(appendage[4]);
        const [, kind, hand, row, order, depth] = node.name.split("_");
        const caudal = train.links.get(node);
        const end = depth === "1";
        let anchor = node.parent!;
        while (anchor.name.startsWith("flow_") && anchor.parent) anchor = anchor.parent;
        if (!pivots.has(anchor)) pivots.set(anchor, socket(anchor));
        const wing = kind === "vane", cloth = kind === "silk", tail = kind === "plume";
        const direction = appendage?.[5] ?? hand;
        const side = direction === "L" ? 1 : direction === "R" ? -1 : 0;
        const waveDelay = caudal ? caudal.u * (train.fish ? 3.55 : 1.84)
            : arm >= 0 ? .86 * Number(appendage![2]) + 1.67 * arm + .82 * side
            : appendage ? 0 : .48 * Number(row) + .26 * side + (end ? .81 : 0)
            + (tail ? 2.14 : wing ? .67 : 1.34 + .42 * (Number(order) % 6));
        const frequency = (end ? 12 : 20) * (element === "Water" ? .85 : element === "Lightning" ? 1.21 : 1);
        const flex = (end ? .73 : 1) * (wing ? .62 : tail ? .78 : kind === "wisp" ? 1.18 : 1)
            * (element === "Earth" ? .71 : element === "Wind" ? 1.14 : 1);
        return {
            node, kind, arm, shaft, finger, outline: ink.get(node.name), pivot: pivots.get(anchor)!, wing, cloth, tail, side, waveDelay,
            caudal, frequency: caudal ? 22 - 10 * caudal.u : frequency,
            flex, neutral: node.quaternion.clone(), angle: new Vector3(), velocity: new Vector3(),
        };
    };
    const links: ReturnType<typeof makeLink>[] = [];
    surface.traverse(node => {
        if (!node.parent || !flexible(node.name)) return;
        if (!tailJoint.test(node.name) || train.links.has(node)) links.push(makeLink(node));
    });
    const skin = !train.coil && !train.fan && !train.fish
        ? surface.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh | undefined : undefined;
    const liftTail = skin && petTailClearance(skin);
    const root = liftTail && surface.getObjectByName("root");
    const pelvis = liftTail && surface.getObjectByName("pelvis");
    const tail = liftTail && surface.getObjectByName("tail_1");
    const lower = liftTail && surface.getObjectByName("tail_2");
    const tip = liftTail && surface.getObjectByName("tail_3");
    const rot = new Quaternion(), change = new Quaternion(), angles = new Euler(), target = new Vector3();
    let fresh = true, applied = false;
    function restore() {
        if (!applied) return;
        for (const link of links) {
            link.node.quaternion.copy(link.neutral);
            link.outline?.quaternion.copy(link.neutral);
        }
        applied = false;
    }
    function reset() {
        restore();
        fresh = true;
        for (const link of links) {
            link.velocity.setScalar(0);
            link.angle.setScalar(0);
        }
    }
    function apply(f: FlowFrame) {
        if (!links.length) return;
        const dt = Math.max(0, Math.min(.1, f.delta));
        // Capture the world turn of each unmodified socket, including a
        // fighter facing a new opponent. Ignore discontinuous teleports.
        if (fresh || dt > 0) for (const p of pivots.values()) {
            p.node.getWorldQuaternion(rot);
            change.copy(p.last).invert().multiply(rot);
            const scale = fresh || !dt || Math.abs(change.w) < .81 ? 0 : Math.sign(change.w) * 2 / dt;
            p.spin.set(change.x, change.y, change.z).multiplyScalar(scale).clampLength(0, 9);
            p.last.copy(rot);
        }
        const stepCount = Math.ceil(dt * 120);
        const step = dt / Math.max(1, stepCount);
        const rate = element === "Water" ? 3.31 : element === "Wind" ? 4.82 : element === "Fire" ? 6.41 : 4.4;
        const gust = f.time * rate;
        const power = (f.travelClip ? .039 : .136) * (f.resting ? .57 : 1);
        const impulse = clamp(.27 * f.drive - .32 * f.recoil - .104 * f.charge, .37);
        for (const link of links) {
            const { angle, velocity, frequency, pivot: { spin }, flex, side, waveDelay, wing, tail, cloth,
                kind, arm, shaft, finger } = link;
            link.neutral.copy(link.node.quaternion);
            if (dt > 0 && !f.fallen) {
                const phase = gust - waveDelay;
                const breeze = Math.sin(phase) + .38 * Math.sin(1.72 * gust - 1.38 * waveDelay);
                const flick = element === "Lightning" ? Math.sin(3.87 * gust - waveDelay) * (.39 + .32 * Math.cos(phase))
                    : element === "Fire" ? .52 * Math.sin(2.48 * gust - waveDelay) : 0;
                target.set(
                    power * (breeze + flick) + (wing || tail || cloth ? .72 : -1) * impulse - spin.x * .027,
                    .68 * power * Math.cos(phase * .73) - side * .39 * impulse - spin.y * .036,
                    .57 * power * Math.sin(phase * 1.32) + side * (.14 * f.charge - .61 * impulse) - spin.z * .022,
                ).multiplyScalar(flex).clampLength(0, wing ? .23 : .39);
                // The travel clips already carry these beats. During a
                // technique the upper arms retain their keyed accents,
                // and a wave passes through successive flexible bends.
                if (link.caudal) {
                    const { u, weight } = link.caudal;
                    const beat = train.speed * f.time - waveDelay;
                    const wave = Math.sin(beat) + .29 * Math.sin(beat * 1.89 - .63);
                    const swing = .091 * wave - .022 * spin.y;
                    const tuck = .098 * f.charge - .078 * f.drive + .054 * f.recoil;
                    if (train.coil) target.set(0, .071 * wave - .16 * impulse, 0);
                    else if (train.fish) target.set(.021 * Math.cos(beat), .41 * swing - .132 * impulse, .011 * wave);
                    else if (train.fan) target.set(.054 * wave + tuck, .41 * swing, .024 * Math.sin(beat + u));
                    else target.set(
                        .032 * Math.sin(beat + 1.1) + tuck - .013 * spin.x,
                        swing + .11 * impulse * Math.cos(beat),
                        .047 * Math.cos(beat * .71) - .017 * spin.z,
                    );
                    target.multiplyScalar(weight * (f.resting ? .46 : 1)).clampLength(0, .18);
                    if (f.travelClip) target.setScalar(0);
                } else if (train.fish && (kind === "wisp" || tail)) {
                    // The fin already inherits several vertebrae. Keep
                    // the extra ripple shorter than the tail beat.
                    target.multiplyScalar(.44);
                } else if (kind === "watch") {
                    // The shoulder dragon tracks first with the neck and
                    // then the jaw. Neither inherits the lion's head nod.
                    const neck = side === 0;
                    target.set(
                        .048 * breeze - .073 * f.charge + .085 * f.recoil,
                        (neck ? .096 : .072) * Math.sin(phase*.69) - .016 * spin.y,
                        .042 * Math.sin(phase*.82) - .012 * spin.z,
                    ).clampLength(0,neck ? .172 : .128);
                } else if (kind === "jaw") {
                    // Open on the exhale. The hinge stays square to the
                    // skull, including when the animal pivots to a target.
                    const breath = .016 * Math.cos(phase);
                    const gape = breath + .184*f.drive + .071*f.charge - .058*f.recoil;
                    target.set(f.travelClip ? 0 : Math.min(.215, Math.max(-.064, gape)), 0, 0);
                } else if (kind === "coat") {
                    // The comb roots stay on the chest. Tips sweep back
                    // on a lunge and flare out as the animal gathers power.
                    const lift = side * (.26 * f.charge + .09 * f.recoil);
                    target.set(
                        .79 * power * breeze - spin.x * .024 + impulse * .42,
                        side * impulse + power * .52 * Math.cos(phase) - spin.y * .029,
                        lift + .78 * power * Math.sin(phase * 1.32) - spin.z * .025,
                    ).multiplyScalar(flex).clampLength(0,.34);
                } else if (kind === "quill") {
                    // Raise the anchored quills in anticipation, tuck them
                    // into the silhouette on a dash, let impact shake them.
                    target.set(
                        .18 * f.charge - .09 * f.drive + .068 * f.recoil + power * .46 * breeze - spin.x * .014,
                        side * (.092 * f.charge + .047 * f.drive) - spin.y * .018,
                        side * .04 * f.charge + .39 * power * Math.cos(phase),
                    ).clampLength(0,.219);
                } else if (arm >= 0) {
                    const lift = arm === 2 ? 1 : .27;
                    const drive = f.travelClip ? 0 : .13 + .11 * Math.abs(impulse);
                    target.set(
                        lift * drive * Math.cos(phase),
                        side * drive * Math.sin(phase + .69),
                        side * lift * drive * Math.sin(phase - .44),
                    );
                } else if (shaft || finger >= 0) {
                    // Fold the wrist after the elbow, then fan the
                    // fingers with the same wave that drives the web.
                    const beat = 8.53 * f.time;
                    const b = Math.sin(beat);
                    const w = Math.sin(beat - .69);
                    const fold = .5 + .5 * Math.cos(beat);
                    if (shaft === "upper") target.set(.05, .117 * side * fold, side * (.42 * b - .12));
                    else if (shaft === "mid") target.set(0, -.17 * side * fold, side * (-.17 - .135 * Math.cos(beat)));
                    else if (shaft === "tip") target.set(-.26 + .073 * w, .22 * side * fold, .115 * side * (w - b));
                    else target.set(-.081 * Math.cos(beat), side * finger * .044 * fold,
                        .134 * side * Math.sin(beat - 1.04 - .065 * finger));
                    if (f.travelClip) target.setScalar(0);
                }
            } else target.setScalar(0);
            // A short damped recovery has a single small overshoot. Splitting
            // a slow display frame keeps it stable at phone refresh rates.
            for (let i = 0; i < stepCount; i++) {
                velocity.multiplyScalar(1 - 1.24 * frequency * step)
                    .addScaledVector(target, frequency * frequency * step)
                    .addScaledVector(angle, -frequency * frequency * step);
                angle.addScaledVector(velocity, step);
            }
            change.setFromEuler(angles.set(angle.x, angle.y, angle.z, "ZXY"));
            link.node.quaternion.multiply(change);
            link.outline?.quaternion.copy(link.node.quaternion);
        }
        // A turn or a lingering tail swing can lower the tip even after
        // the footwork has settled. Keep this correction out of the spring
        // history. restore() returns both layers to the mixer pose.
        if (!f.fallen && liftTail && root && pelvis && tail && lower && tip) {
            liftTail(root.position, pelvis.quaternion, tail.quaternion, lower.quaternion, tip.quaternion);
            ink.get(tail.name)?.quaternion.copy(tail.quaternion);
        }
        fresh = false;
        applied = true;
    }
    return { apply, reset, restore };
}
