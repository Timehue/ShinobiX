import { Bone, Euler, MathUtils, Quaternion, SkinnedMesh, Vector3, type Object3D, type AnimationClip } from 'three';
import { petCastSkin, petHandForm } from './pet-cast-sockets';
import type { PetCombatMotion } from './pet-combat-performance';

type Joint = [bone: Bone, pose: Quaternion, track: string, role: 'wing' | 'leg' | 'neck' | 'chest', side: number, gain: number, offset: number, paired: boolean];
type RigMotionFrame = { motion: PetCombatMotion; timeline: number; billOpen?: number; fistReach?: number; talonReach?: number; talonDive?: boolean; delta: number; phase: number; galloping: boolean;
    locomotion: boolean; wingPhase: number | null; breath: number; lookYaw: number; contact: boolean; };
const canonical = (name: string) => name.replace(/[._]([LR])$/u, '$1');
const { sin, cos, atan2, exp, max, PI } = Math;

// Pitch and yaw at shoulder, elbow and wrist, followed by neck and
// head targets (pitch, yaw, weight and optional roll). Lean away from
// the striking arm to let a large cuff pass under the cheek on turns.
type ArmAim = readonly [number, number];
type HeadAim = readonly [number, number, number, number?];
type Reach = readonly [ArmAim, ArmAim, ArmAim, HeadAim?, HeadAim?];
const armAngles = {
    monkey: [[-1.32, .36], [-.88, -.22], [-.23, -.1]],
    ape: [[-1.44, .67], [-.8, .12], [-.63, -.11], [-.51, -.34, .91], [-.16, -.18, .9, .29]],
    golem: [[-1.39, .15], [-.88, -.35], [-.49, -.11], [-.22, -.1, .91], [-.09, .03, .9]],
    storm: [[-1.55, .42], [-.86, .09], [-.55, -.11], [-.67, -.32, .91], [-.12, -.14, .9, .3]],
    guardian: [[-1.64, -.16], [-.94, -.61], [-.49, -.34]],
    treant: [[-1.9, -.17], [-1.03, -.65], [-.44, -.39]],
    claw: [[-1.9, .29], [-.89, -.2], [-.33, -.1]],
} as const satisfies Record<string, Reach>;

// The painted rig passes each preserved take through an entry matrix, a
// bank joint and the inverse basis. Only this exact bridge can sit between
// two anatomical bones. Arbitrary parents must not authorize a grasp.
function followsBone(child: Bone, parent: Bone): boolean {
    if (child.parent === parent) return true;
    const inverse = child.parent, bank = inverse?.parent, entry = bank?.parent;
    return inverse?.name === '' && !!bank?.name.startsWith('bank_') && entry?.name === '' && entry.parent === parent;
}

// How far the bill projects beyond the lead toe in the neutral pose.
// A compact bird with a long bill folds farther back to bring its
// talons past the face. Measure once, before the first mixer update.
function billOverhang(scene: Object3D, spine: Bone, visualId?: string) {
    if (!visualId) return 0;
    let fold = 0;
    scene.updateMatrixWorld(true);
    scene.traverse(mesh => {
        if (!(mesh instanceof SkinnedMesh)) return;
        const sockets = petCastSkin(visualId, mesh.geometry.attributes.position.count);
        if (!sockets || sockets[1] < 0 || sockets[2] < 0) return;
        const tip = (index: number) => mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld);
        const span = tip(sockets[1]).sub(tip(sockets[2])).applyQuaternion(spine.getWorldQuaternion(new Quaternion()).invert());
        fold = MathUtils.clamp((atan2(span.z, span.y) - .52) / .15, 0, 1);
    });
    return fold;
}

/** Small skeletal secondary motions for the inspected roster topology.
 * No mesh deformation or limb guessing from a creature's presentation profile.
 * Save the mixer-produced pose and restore BEFORE its next evaluation: unkeyed
 * joints otherwise accumulate the delta and leak it into guard/KO/idle.
 * Detailed showcase takes retain their authored leg/head performances. */
export function createPetCombatRigMotion(scenes: readonly (Object3D | null)[], detailed = false, visualId?: string) {
    const joints: Joint[] = [];
    const talons: Array<[Bone, Quaternion, number]> = [];
    type Aim = { scene: Object3D; chain: {
        bone: Bone; pose: Quaternion; world: Quaternion; aim: Quaternion; weight: number;
    }[] };
    const arms: Aim[] = [], brakes: Aim[] = [];
    const bills: [Bone, Quaternion, number][] = [];
    const local = new Quaternion(), facing = new Quaternion();
    const strike = new Quaternion(), strikeArc = new Quaternion(), arc = new Euler(0, 0, 0, 'YXZ');
    const joint = (bone: Bone, pitch: number, yaw: number, weight = 1, roll = 0) => ({
        bone, weight, pose: bone.quaternion.clone(), world: new Quaternion(),
        aim: new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ')),
    });
    // Sample before rotating parents. Aim in rig space to keep the
    // release direction stable during turns and interrupted attacks.
    const align = (poses: Aim[], amount: number, swing?: Quaternion) => {
        for (const { scene, chain } of poses) {
            scene.getWorldQuaternion(facing);
            if (swing) strike.copy(facing).multiply(swing);
            for (const { bone, pose, world } of chain) {
                pose.copy(bone.quaternion);
                bone.getWorldQuaternion(world);
            }
            for (let i = 0; i < chain.length; i++) {
                const { bone, world, aim, weight } = chain[i];
                // The first joints carry the hand or curled arm. The neck and
                // eyes still sight the target throughout the striking arc.
                const basis = swing && i < 3 ? strike : facing;
                world.slerp(local.copy(basis).multiply(aim), amount * weight);
                bone.quaternion.copy(bone.parent!.getWorldQuaternion(local).invert()).multiply(world);
            }
        }
    };
    for (const scene of scenes) {
        if (!scene) continue;
        const bones = new Map<string, Bone>();
        scene.traverse(node => { if (node instanceof Bone) bones.set(canonical(node.name), node); });
        // The first two curl bones carry the arm forward. The tip keeps
        // its separate wave and grip as it gathers and releases water.
        const form = petHandForm(visualId);
        if (form === 'tentacle') {
            const root = bones.get('curl_2_0L'), bend = bones.get('curl_2_1L');
            if (root && bend && followsBone(bend, root)) {
                arms.push({ scene, chain: [joint(root, .31, -.87), joint(bend, .84, -.52)] });
            }
        } else if (form) {
            const chest = bones.get('chest'), shoulder = bones.get('front_upperL');
            const elbow = bones.get('front_lowerL'), wrist = bones.get('front_pawL');
            if (chest && shoulder && elbow && wrist && followsBone(shoulder, chest)
                    && followsBone(elbow, shoulder) && followsBone(wrist, elbow)) {
                // Absolute pitch and yaw in rig space. A titan punches across
                // its chest. A knuckle walker lifts the elbow clear of the body.
                const [a, b, c, lift, turn]: Reach = armAngles[form];
                const chain = [joint(shoulder, a[0], a[1]), joint(elbow, b[0], b[1]), joint(wrist, c[0], c[1])];
                const neck = bones.get('neck'), head = bones.get('head');
                if (neck && head && followsBone(neck, chest) && followsBone(head, neck)) {
                    chain.push(lift ? joint(neck, ...lift) : joint(neck, -.14, -.08, .68),
                        turn ? joint(head, ...turn) : joint(head, -.075, .025, .8));
                }
                arms.push({ scene, chain });
            }
        }
        const bill = bones.get('lower_bill');
        if (bill && bill.parent === bones.get('head') && Number.isFinite(bill.userData.gape)) {
            bills.push([bill, bill.quaternion.clone(), MathUtils.clamp(bill.userData.gape, 0, .6)]);
        }
        const add = (bone: Bone, role: Joint[3], side = 1, gain = 1, offset = 0, paired = false) =>
            joints.push([bone, bone.quaternion.clone(), `${bone.name}.quaternion`, role, side, gain, offset, paired]);
        // The published bird skeleton pairs folded wings with two talon
        // chains, unlike the membrane wing, foreleg and insect rigs. Require
        // both chains before layering a grasp on the airborne attack take.
        if (bones.has('wing_upperL') && bones.has('wing_upperR') && !bones.has('front_upperL')) {
            const feet: typeof talons = [];
            for (const side of ['L', 'R']) {
                const hip = bones.get('hind_upper' + side), ankle = bones.get('hind_lower' + side), foot = bones.get('hind_paw' + side);
                if (!hip || !ankle || !foot || !followsBone(ankle, hip) || !followsBone(foot, ankle)) continue;
                const reach = side === 'L' ? 1 : .74;
                feet.push([hip, hip.quaternion.clone(), -.78 * reach], [ankle, ankle.quaternion.clone(), -.23 * reach],
                    [foot, foot.quaternion.clone(), .61 * reach]);
            }
            if (feet.length === 6) {
                talons.push(...feet);
                const spine = bones.get('spine'), chest = bones.get('chest');
                const neck = bones.get('neck'), head = bones.get('head');
                if (spine && chest && neck && head && followsBone(chest, spine)
                        && followsBone(neck, chest) && followsBone(head, neck)) {
                    // The neutral spine includes the original rig's facing
                    // correction, even for a bird exported facing back.
                    const basis = scene.getWorldQuaternion(local).invert().multiply(spine.getWorldQuaternion(facing));
                    const fold = billOverhang(scene, spine, visualId);
                    const chain = [
                        joint(spine, -.33 - .46 * fold, 0, .91), joint(chest, -.36 - .47 * fold, 0, .94),
                        joint(neck, .09 - .25 * fold, 0, .94), joint(head, .59 + .025 * fold, 0, .97),
                    ];
                    // Lead with the left foot. Both shanks extend, but the
                    // toes stay curled toward the opponent as the bird brakes.
                    for (const [index, [bone]] of feet.entries()) {
                        const pitch = index % 3 === 2 ? -.12 + .28 * fold : -1.29 + .14 * fold;
                        chain.push(joint(bone, pitch * (index < 3 ? 1 : .7), 0, .96));
                    }
                    for (const pose of chain) pose.aim.premultiply(basis);
                    brakes.push({ scene, chain });
                } else if (neck && head && followsBone(head, neck)) {
                    brakes.push({ scene, chain: [joint(neck, .23, 0), joint(head, .63, 0)] });
                }
            }
        }
        for (const side of ['L', 'R']) {
            const sign = side === 'L' ? 1 : -1;
            const upperWing = bones.get(`wing_upper${side}`), midWing = bones.get(`wing_mid${side}`);
            // Other wings (bat, moth, winged lion) have different axes/banks.
            if (upperWing && midWing?.parent === upperWing) { add(upperWing, 'wing', sign); add(midWing, 'wing', sign, .55); }
            if (detailed) continue;
            for (const [upperName, lowerName, tipName, offset] of [
                ['front_upper','front_lower','front_paw',0], ['hind_upper','hind_lower','hind_paw',.5], ['thigh','shin','foot',.5],
            ] as const) {
                const upper = bones.get(upperName+side), lower = bones.get(lowerName+side), tip = bones.get(tipName+side);
                if (!upper || lower?.parent !== upper || tip?.parent !== lower) continue;
                // All thigh banks (biped, avian, bat) swing forward in the
                // opposite half-cycle from quadruped front-shoulder banks.
                // Bipeds keep alternating feet at speed; only quadruped banks
                // pair left/right forelegs and hindlegs through their gallop.
                const pairedGallop = upperName !== 'thigh';
                // Store the recovery rotation gain once for both distal joints.
                add(lower, 'leg', sign, -1, offset, pairedGallop);
                add(tip, 'leg', sign, .65, offset, pairedGallop);
            }
        }
        if (!detailed) {
            const neck = bones.get('neck'), head = bones.get('head'), chest = bones.get('chest');
            if (neck && head?.parent === neck) add(neck, 'neck');
            if (chest && neck?.parent === chest) add(chest, 'chest');
        }
    }
    const keyedJoints = new WeakMap<AnimationClip, Set<string>>();
    let applied = false, gaitWeight = 0, attentiveWeight = 0, look = 0;
    let grasp = false, braking = false, calling = false, punching = false;
    const restore = () => {
        if (punching) {
            for (const { chain } of arms) for (const { bone, pose } of chain) bone.quaternion.copy(pose);
            punching = false;
        }
        if (calling) {
            for (const [bill, pose] of bills) bill.quaternion.copy(pose);
            calling = false;
        }
        if (braking) {
            for (const { chain } of brakes) for (const { bone, pose } of chain) bone.quaternion.copy(pose);
            braking = false;
        }
        if (grasp) {
            for (const [bone, pose] of talons) bone.quaternion.copy(pose);
            grasp = false;
        }
        if (!applied) return;
        for (const [bone, pose] of joints) bone.quaternion.copy(pose);
        applied = false;
    };
    return {
        jointCount: joints.length,
        hasTalons: talons.length > 0,
        hasFist: arms.length > 0,
        restore,
        reset: () => { restore(); gaitWeight = 0; attentiveWeight = 0; look = 0; },
        apply: (frame: RigMotionFrame, clip: AnimationClip | null) => {
            restore();
            let keyed = clip ? keyedJoints.get(clip) : undefined;
            if (clip && !keyed) { keyed = new Set(clip.tracks.map(track => track.name)); keyedJoints.set(clip, keyed); }
            const blend = 1 - exp(-max(0, frame.delta) * 12);
            const neutral = frame.motion === 'idle' || frame.motion === 'guard' || frame.motion === 'rest';
            // Contact/KO owns its exact authored silhouette, including hit-stop.
            const committed = frame.contact || frame.motion === 'dead' || frame.motion === 'stagger';
            gaitWeight = committed ? 0 : MathUtils.lerp(gaitWeight, frame.locomotion ? 1 : 0, blend);
            attentiveWeight = committed ? 0 : MathUtils.lerp(attentiveWeight, neutral ? 1 : 0, blend);
            const lookError = atan2(sin(frame.lookYaw), cos(frame.lookYaw));
            look = MathUtils.lerp(look, MathUtils.clamp(lookError, -.16, .16), blend);
            for (const [bone, pose, track, role, side, gain, offset, paired] of joints) {
                pose.copy(bone.quaternion);
                // Baked wing/attention curves own these joints too. Stacking a
                // second fold or breath would defeat their reviewed skin poses.
                if (keyed?.has(track)) continue;
                if (role === 'wing') {
                    if (frame.wingPhase === null || committed) continue;
                    // Current feather weights tolerate a restrained fold; the
                    // former >1 radian drive sheared their layered wing tips.
                    // Land unkeyed middle wings before the clip changes. A
                    // terminal offset otherwise snaps off on return to idle.
                    const phase = MathUtils.clamp(frame.wingPhase, 0, 1);
                    const envelope = MathUtils.smoothstep(phase, 0, .12) * (1 - MathUtils.smoothstep(phase, .78, 1));
                    const spread = (.22 + (.5 + sin(phase * PI * 3.2) * .5) * .44) * envelope;
                    bone.rotateX(side * spread * gain);
                    bone.rotateZ(side * .08 * gain * sin(PI * phase) * envelope);
                } else if (role === 'leg') {
                    // Supplement only unkeyed distal joints. Imported authored
                    // knee/ankle curves always win over this recovery layer.
                    if (gaitWeight === 0) continue;
                    const sideOffset = frame.galloping && paired ? 0 : side < 0 ? .5 : 0;
                    const swing = max(0, sin((frame.phase + offset + sideOffset + .5) * PI * 2));
                    const flex = swing * swing * gaitWeight * (frame.galloping ? .42 : .28);
                    bone.rotateX(flex * gain);
                } else if (attentiveWeight !== 0) {
                    // The authored head take remains intact; neck attention is
                    // restrained and driven by the same slowed combat clock.
                    if (role === 'neck') bone.rotateY(attentiveWeight * (look + sin(frame.timeline * .7) * .025));
                    else bone.rotateX(sin(frame.timeline * 2.4) * .012 * frame.breath * attentiveWeight);
                }
            }
            applied = joints.length > 0;
            // Pose-relative rotation only. Restore before the next mixer
            // evaluation, including during a frozen or interrupted strike.
            const gap = MathUtils.clamp(frame.billOpen ?? 0, 0, 1);
            if (gap > 0 && (frame.motion === 'windup' || frame.motion === 'strike' || frame.motion === 'recover')) {
                for (const [bill, pose, travel] of bills) {
                    pose.copy(bill.quaternion);
                    bill.rotateX(travel * gap);
                }
                calling = bills.length > 0;
            }
            const striking = frame.motion === 'windup' || frame.motion === 'dash' || frame.motion === 'strike' || frame.motion === 'recover';
            const punch = MathUtils.clamp(frame.fistReach ?? 0, 0, 1);
            if (punch > 0 && striking) {
                // Pass through the fitted contact direction at impact. A
                // sweep winds out and crosses the body, a slam rolls over the
                // shoulder. Use normalized clip time so hit stop holds the arc.
                const sweep = clip?.name === 'swipe';
                const slam = clip?.name === 'slam';
                if (sweep || slam) {
                    const t = frame.phase;
                    const load = 1 - MathUtils.smoothstep(t, .315, .54);
                    const follow = MathUtils.smoothstep(t, .54, .66);
                    const pitch = slam ? -.36 * load + .21 * follow : -.075 * load + .09 * follow;
                    const yaw = sweep ? .46 * load - .16 * follow : .26 * load + .055 * follow;
                    align(arms, punch, strikeArc.setFromEuler(arc.set(pitch, yaw, 0)));
                } else {
                    align(arms, punch);
                }
                punching = arms.length > 0;
            }
            const reach = MathUtils.clamp(frame.talonReach ?? 0, 0, 1);
            if (reach > 0 && striking) {
                for (const [bone, pose, angle] of talons) {
                    pose.copy(bone.quaternion);
                    bone.rotateX(angle * reach);
                }
                // Rock back from the spine as the legs extend. Fold the
                // neck and keep looking down the lane so the claws reach
                // first. A ranged cast keeps its authored upper body.
                if (frame.talonDive) {
                    align(brakes, reach);
                    braking = brakes.length > 0;
                }
                grasp = talons.length > 0;
            }
        },
    };
}
