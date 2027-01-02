import { Bone, Euler, MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { petArenaStyle } from "./pet-arena-style";
import type { PetCombatMotion } from "./pet-combat-performance";
import type { AttackPose } from "./pet-attack-stance";

const { abs, sin, cos, PI, min, max } = Math;
const { clamp, smoothstep } = MathUtils;

export interface ArenaReaction {
    health: number;
    /** Angles relative to the current lane, positive to the animal's left. */
    glance: number;
    acknowledge: number;
    protect: number;
    mourn: number;
    threatened: number;
    intensity: number;
}

export interface ArenaResponse extends ArenaReaction {
    time: number;
    dt: number;
    motion: PetCombatMotion;
    looking: number;
    action: number;
    arrival: number;
    celebration: number;
    won: boolean;
}

export type ArenaFooting = (pose: AttackPose, root: Vector3, sink: number, side: number, forward: number,
    paw: number, lift: number) => void;

// The mixer owns the unmodified pose. Work only on an upper body or give
// the foot solver the new weight centre before taking a step. Restoring
// first is required even when a clip has no tracks on these joints.
export function createArenaExpression(surface: Object3D, outline: Object3D | null, id: string, footing?: ArenaFooting) {
    const style = petArenaStyle(id);
    if (!style) return;
    const joints = new Map<string, { bones: Bone[]; prior: Quaternion[] }>();
    const pose: AttackPose = new Map();
    const roots: { bone: Bone; prior: Vector3 }[] = [];
    const unique = new Set<Bone>();
    for (const scene of [surface, outline]) scene?.traverse(node => {
        if (!(node instanceof Bone) || unique.has(node) || node.name.startsWith("flow_")) return;
        unique.add(node);
        const key = node.name.replace(/[._]([LR])$/, "$1");
        const joint: { bones: Bone[]; prior: Quaternion[] } = joints.get(key) ?? { bones: [], prior: [] };
        joint.bones.push(node);
        joint.prior.push(new Quaternion());
        joints.set(key, joint);
        if (key === "root") roots.push({ bone: node, prior: new Vector3() });
    });
    if (!joints.has("head") || !roots.length) return;
    const angles = new Euler(0, 0, 0, "YXZ"), change = new Quaternion();
    const root = new Vector3();
    let applied = false, gaze = 0, pulse = 0, bracing = 0;
    const fast = style.strike === "dash" || style.strike === "bite" || style.strike === "pounce";
    const young = style.presence === 0, guardian = style.presence >= 2;
    const coiled = joints.has("tail_flex_9"), wings = joints.has("wing_upperL");
    const heavy = style.heavy, flight = style.flight;
    const sign = Math.sign(style.approach) || 1;
    const strength = .78 + style.presence * .13;
    function restore() {
        if (!applied) return;
        for (const { bones, prior } of joints.values()) for (let i = 0; i < bones.length; i++) {
            bones[i].quaternion.copy(prior[i]);
        }
        for (const r of roots) r.bone.position.copy(r.prior);
        applied = false;
    }
    function flex(name: string, pitch: number, yaw = 0, roll = 0) {
        const entry = joints.get(name);
        if (!entry) return;
        change.setFromEuler(angles.set(pitch, yaw, roll));
        for (const bone of entry.bones) bone.quaternion.multiply(change);
    }
    function apply(f: ArenaResponse) {
        restore();
        const { motion, time, arrival, won, celebration, action } = f;
        if (motion === "dead") { gaze = pulse = bracing = 0; return; }
        const idle = motion === "idle" && !won && arrival >= 1;
        const guard = motion === "guard";
        const waiting = idle || guard || motion === "rest";
        const tired = 1 - smoothstep(f.health, .08, .56);
        const rate = heavy ? 2.54 : young ? 4.85 : fast ? 3.47 : 3.1;
        const breath = sin(time * (rate + 1.36 * tired));
        const tiredBreath = breath * (.017 + .062 * tired);
        const lookAt = clamp(Math.atan2(sin(f.looking), cos(f.looking)) + f.glance, -.57, .57);
        const blend = 1 - Math.exp(-min(f.dt, .1) * 14);
        gaze += ((waiting ? lookAt : 0) - gaze) * blend;
        bracing += ((waiting ? max(f.protect, f.threatened * .41) : 0) - bracing) * blend;
        const twitch = waiting ? .5 + .5 * sin(time * 2.73 + 1.32 * cos(time)) : 0;
        const watch = idle ? .065 * sin(time * 1.46) * twitch * (guardian ? .52 : 1) : 0;
        const win = won ? sin(PI * min(1, celebration)) : 0;
        const opening = sin(PI * arrival);
        const hit = motion === "stagger" ? sin(action * PI) * f.intensity : 0;
        const nod = f.acknowledge * (idle ? .25 : .105);
        const sad = f.mourn * .27;
        const call = win * strength;
        const pitch = (waiting ? tiredBreath + .14 * tired + .063 * bracing - (guardian ? .045 : 0) : 0)
            + nod + sad + .105 * hit - (fast ? .39 : .21) * call - (guardian ? .155 : .06) * opening;
        const yaw = (waiting ? gaze : 0) + watch + (young ? .09 : .045) * opening * sign;
        const roll = (.105 * f.acknowledge + (young ? .155 : .062) * opening + .093 * hit + .067 * win) * sign;
        // Look before turning. Leave the final attack frame completely to the
        // calibrated take so that bites, wing strokes and talons stay on target.
        if (abs(pitch) + abs(yaw) + abs(roll) + opening + hit + win < .0001 && !waiting && !bracing) return;
        for (const [key, { bones, prior }] of joints) {
            for (let i = 0; i < bones.length; i++) prior[i].copy(bones[i].quaternion);
            pose.set(key, prior[0]);
        }
        for (const r of roots) r.prior.copy(r.bone.position);
        applied = true;
        const hasNeck = joints.has("neck");
        if (hasNeck) flex("neck", pitch * .61, yaw * .43, roll * .31);
        flex("head", pitch * (hasNeck ? .53 : 1), yaw * (hasNeck ? .57 : 1), roll * .69);
        if (waiting || won) {
            flex("lower_jaw", .22 * win + tired * (.042 + .04 * breath));
            flex("lower_bill", .24 * win + .026 * tired * (1 + breath));
        }
        flex("scarf", -.16 * hit + .11 * bracing - .064 * opening, .16 * yaw, .045 * breath * Number(idle));
        flex("crest", .19 * hit - .11 * opening - .07 * win);
        const fan = .14 * bracing + .27 * call + (guardian ? .17 : .08) * opening;
        for (const side of ["L", "R"]) {
            const s = side === "L" ? 1 : -1;
            const listen = twitch ** 6 * (s * sign < 0 ? -.12 : .175);
            flex("ear" + side, listen + .16 * bracing - .18 * hit - .13 * sad, -.3 * yaw, s * (.21 * tired * Number(waiting) - .1 * win));
            if (wings) {
                const bank = (waiting ? .04 * breath : 0) + .18 * hit * (s === sign ? 1 : -.47);
                flex("wing_upper" + side, bank + .54 * fan, -s * fan, -.27 * s * fan);
                flex("wing_mid" + side, -.22 * fan, -.19 * s * fan);
                flex("wing_tip" + side, .083 * sin(time * 3.7 + s) * fan);
            }
            if (id === "legendary-20" && waiting) {
                for (let k = 0; k < 4; k++) {
                    const lag = time * 3 - k * .37 - .61 * s;
                    flex("curl_" + k + "_4" + side, -.075 * sin(lag), s * .137 * cos(lag));
                    flex("curl_" + k + "_5" + side, -.11 * sin(lag - .68), s * .16 * cos(lag - .68));
                }
            }
        }
        if (!coiled && !flight && (waiting || won)) {
            const wag = young ? .28 : fast ? .142 : .063;
            const sway = (wag * Number(idle) * (1 - .74 * tired) + .18 * win) * (1 - bracing);
            const tempo = time * (young ? 7.4 : guardian ? 3.13 : 4.07);
            for (let i = 1; i <= 3; i++) flex("tail_" + i, 0, sway * sin(tempo - i * .56) / i);
        }
        if (!footing || !idle) { pulse = 0; return; }
        // Deliberate paw-to-paw stalk. The lead paw plants in front, stays
        // there while the weight comes forward, then lifts for the return.
        const phase = ((time + 3) % (young ? 3.41 : guardian ? 6.73 : 4.9)) / (young ? 3.41 : guardian ? 6.73 : 4.9);
        const stalk = (fast || young) && !coiled && !flight ? (1 - bracing) * (1 - tired) : 0;
        const paw = smoothstep(phase, .16, .24) - smoothstep(phase, .36, .44);
        const lift = sin(PI * smoothstep(phase, .16, .24)) + sin(PI * smoothstep(phase, .36, .44));
        const advance = stalk * paw;
        const sink = .079 * tired + .023 * tired * breath + .11 * bracing + .036 * advance + .074 * f.mourn;
        const weight = clamp(max(tired, bracing, f.mourn, advance * 2, lift * stalk), 0, 1);
        pulse += (weight - pulse) * blend;
        if (pulse < .003) return;
        const lean = bracing * clamp(gaze * 4, -1, 1);
        const forward = .09 * advance + .117 * bracing;
        root.copy(roots[0].prior);
        footing(pose, root, sink, .12 * lean - .022 * advance, forward, .161 * advance + .125 * bracing, .088 * lift * stalk);
        for (const r of roots) r.bone.position.lerp(root, pulse);
        for (const [key, rotation] of pose) {
            const entry = joints.get(key);
            if (!entry || rotation === entry.prior[0]) continue;
            for (const bone of entry.bones) bone.quaternion.slerp(rotation, pulse);
        }
    }
    return { apply, restore, reset() { restore(); gaze = pulse = bracing = 0; } };
}
