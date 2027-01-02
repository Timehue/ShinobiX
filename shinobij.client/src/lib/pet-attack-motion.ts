import {
    AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack,
    type Object3D, type SkinnedMesh,
} from "three";
import { petArenaStyle } from "./pet-arena-style";
import { petTailClearance } from "./pet-tail-clearance";
import { attackSupports, plantAttackFeet, relativeRotation, type AttackPose } from "./pet-attack-stance";
import { attackStride, bendAttackStride, strideWindow, type AttackCurve, type Footwork } from "./pet-attack-stride";
import { hasPetForepawCast, petHandForm } from "./pet-cast-sockets";
import { PET_LANDING_RANGE } from "../generated/pet-landing-range";
import { petSupportMotion, type SupportGesture } from "./pet-support-motion";

const turn = (pitch = 0, yaw = 0, roll = 0) => new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, "YXZ"));
const smooth = (t: number, start: number, end: number) => {
    const u = Math.max(0, Math.min(1, (t - start) / (end - start)));
    return u * u * (3 - 2 * u);
};
const pulse = (t: number, start: number, peak: number, end: number) =>
    smooth(t, start, peak) * (1 - smooth(t, peak, end));

/** Planted casts release at the start of strike. A melee approach travels
 * between anticipation and contact, which is later in the same clip. */
function phrase(t: number, cast: boolean, heavy: boolean) {
    const hit = cast ? .34 : .54;
    const gather = cast ? (heavy ? .19 : .215) : .31;
    const thrust = heavy ? .164 : .119;
    return {
        load: pulse(t, 0, gather, hit + .022),
        push: pulse(t, hit - thrust, hit - .028, .79),
        reach: pulse(t, hit - thrust * .78, hit + .008, .83),
        recoil: pulse(t, hit + .025, hit + .16, .93),
        settle: pulse(t, .68, .805, 1),
        flare: pulse(t, .065, hit - .028, .86),
        snap: pulse(t, hit - .077, hit + .055, hit + .26),
        hit, t,
    };
}
type Phrase = ReturnType<typeof phrase>;

function measure(scene: Object3D, idle: AnimationClip, id: string) {
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh | undefined;
    if (!mesh || !scene.getObjectByName("Companion")) return null;
    const joints = new Map<string, Vector3>();
    // The painted skeleton's inverse binds are translations in anatomical
    // space, with all historical roll and scale confined to the bank pivots.
    const { bones, boneInverses } = mesh.skeleton;
    for (let i = 0; i < bones.length; i++) {
        if (!bones[i].name.startsWith("flow_")) {
            joints.set(bones[i].name, new Vector3().setFromMatrixPosition(boneInverses[i]).negate());
        }
    }
    const seat = joints.get("pelvis") ?? joints.get("thorax");
    if (!joints.has("head") || !seat || !joints.has("root")) return null;
    const ready: AttackPose = new Map();
    const origin = new Vector3();
    for (const track of idle.tracks) {
        if (track.name === "root.position") origin.fromArray(track.values);
        if (track.name.endsWith(".quaternion") && !track.name.startsWith("flow_")) {
            ready.set(track.name.slice(0, -11), new Quaternion().fromArray(track.values).normalize());
        }
    }
    // Absolute idle headings for the same chain used to aim a strike.
    // A pet can stand with its shoulders turned or its chin tipped up.
    // Starting from bind axes would straighten the torso in a single key.
    const rest = (name: string) => ready.get(name) ?? new Quaternion();
    const hips = rest(joints.has("thorax") ? "thorax" : "pelvis");
    const spine = hips.clone().multiply(rest("spine"));
    const shoulders = spine.clone().multiply(rest("chest"));
    const neck = (joints.has("thorax") ? hips : shoulders).clone().multiply(rest("neck"));
    const head = (joints.has("neck") ? neck : hips).clone().multiply(rest("head"));
    const stance = { hips, spine, shoulders, neck, head };
    const coil = joints.has("tail_flex_9");
    const seal = (joints.get("hind_pawL")?.y ?? 0) > seat.y;
    const bat = joints.has("bat_wing_upperL");
    const fins: string[] = [];
    if (joints.has("fluke")) {
        // Skin indices can put the original pivots before the extra bends.
        scene.traverse(node => {
            if (joints.has(node.name) && /^(?:tail_(?:\d+|flex_\d+)|fluke)$/.test(node.name)) fins.push(node.name);
        });
    }
    const swimmer = fins.length > 0 || joints.has("curl_0_0L");
    const bird = joints.has("wing_upperL") && !joints.has("front_upperL");
    const arms = joints.has("front_pawL") && joints.get("front_pawL")!.y > seat.y * .56;
    const free = seal || coil || swimmer || bat;
    const supports = free ? [] : attackSupports(joints, ready, !arms);
    const scale = Math.max(.09, seat.y - (joints.get("hind_pawL")?.y ?? .065));
    const liftTail = !free && !bird ? petTailClearance(mesh) : undefined;
    return { id, direction: petArenaStyle(id), joints, ready, stance, origin, seat, supports, scale, liftTail, coil, seal, swimmer, bird, bat, arms, fins };
}
type Anatomy = NonNullable<ReturnType<typeof measure>>;

function articulate(pose: AttackPose, name: string, pitch: number, yaw = 0, roll = 0) {
    pose.set(name, turn(pitch, yaw, roll).multiply(pose.get(name) ?? new Quaternion()));
}

/** The eel and minnow each need one continuous stroke through the fine
 * bends between the main tail joints. Aim each heading from the hips,
 * then convert it back to a local rotation. Adding a full turn at every
 * link made the longer tail double back in the middle of a strike. */
function swimStroke(rig: Anatomy, pose: AttackPose, p: Phrase, travelling: boolean) {
    const { t, hit, load, push, recoil } = p;
    const weight = smooth(t, 0, .2) * (1 - smooth(t, .79, 1));
    if (!weight) return;
    const long = rig.fins.length > 6;
    const phase = 2 * Math.PI * (t - hit) * (travelling ? 2.18 : 1.58);
    const rest = new Quaternion();
    let parent = new Quaternion();
    for (const [i, name] of rig.fins.entries()) {
        const u = (i + 1) / rig.fins.length;
        const lag = phase - u * (long ? 5.1 : 3.66);
        const bend = (.18 + .82 * u) * (.52 + .19 * push + .08 * recoil);
        rest.multiply(rig.ready.get(name) ?? new Quaternion());
        const heading = rest.clone().slerp(turn(
            .052 * Math.sin(lag + .86) + .038 * u * load,
            bend * Math.sin(lag) + .16 * load * u - .054 * push,
            -.051 * Math.cos(lag),
        ), weight);
        pose.set(name, relativeRotation(parent, heading));
        parent = heading;
    }
    for (const side of ["L", "R"]) {
        if (!rig.joints.has("front_upper" + side)) continue;
        const s = side === "L" ? 1 : -1;
        articulate(pose, "front_upper" + side, .16 * weight * Math.cos(phase),
            s * (.19 * push - .24 * load - .21 * recoil));
    }
}

function followThrough(rig: Anatomy, pose: AttackPose, p: Phrase, travelling: boolean) {
    const { load, push, recoil, settle, t, hit, flare } = p;
    const { joints, bird, bat, coil, seal } = rig;
    for (const side of ["L", "R"]) {
        const s = side === "L" ? 1 : -1;
        const down = pulse(t, hit - .025, hit + .165, .94);
        const fan = pulse(t, .09, hit + .058, .93);
        const tip = pulse(t, .16, hit + .136, .985);
        if (joints.has("wing_upper" + side)) {
            // A folded flight wing opens from the shoulder. On winged
            // quadrupeds the elbow already stands above the shoulder:
            // fan out around the back, then trail the outer feathers.
            const elbow = joints.get("wing_mid" + side)!;
            const high = elbow.y > joints.get("wing_upper" + side)!.y;
            const trailing = high && joints.get("wing_tip" + side)!.y < elbow.y;
            const lift = trailing ? .5 : high ? .24 : .79;
            const sweep = trailing ? .31 : high ? .38 : 1.07;
            const open = trailing ? -.53 : high ? -.42 : .27;
            articulate(pose, "wing_upper" + side,
                lift * flare + .11 * load - (high ? .19 : .46) * down,
                -s * sweep * flare, s * (open * flare - .085 * down));
            articulate(pose, "wing_mid" + side, (trailing ? .97 : -.19) * fan, -s * .23 * fan, s * .2 * down);
            articulate(pose, "wing_tip" + side, -.18 * tip, s * .21 * tip, s * .17 * tip);
            // The outer plume trails the wrist. Lift the elbow before the
            // body settles so the long primary feathers clear the landing.
            if (bird) {
                const brake = pulse(t, .53, .765, .975);
                articulate(pose, "wing_upper" + side, .34 * brake + .089 * load);
                articulate(pose, "wing_mid" + side, .16 * brake);
            }
            // Tall folded wings clear the mane by sweeping back before
            // the paws leave the ground. The primaries trail the wrist.
            if (travelling && high && !bird) {
                const forward = joints.get("wing_tip" + side)!.z > elbow.z;
                const sweepBack = trailing ? .46 : forward ? .39 : .17;
                articulate(pose, "wing_upper" + side, -sweepBack * flare, s * (trailing || forward ? .24 : .12) * flare);
                if (trailing) articulate(pose, "wing_mid" + side, -.09 * flare);
            }
        }
        if (bat) {
            const beat = Math.sin(4 * Math.PI * t) * Math.sin(Math.PI * t);
            articulate(pose, "bat_wing_upper" + side, .12 * load, s * .13 * down, s * (.39 * beat + .49 * flare));
            articulate(pose, "bat_wing_mid" + side, -.17 * push, -s * .14 * fan, s * .27 * beat);
            articulate(pose, "bat_wing_tip" + side, .24 * tip, s * .21 * recoil, -s * .32 * beat);
        }
        if (joints.has("wing_high" + side)) {
            const flutter = Math.sin(9 * Math.PI * t) * (.28 * flare + .14 * down);
            articulate(pose, "wing_high" + side, flutter, s * .2 * flare, s * flutter);
            articulate(pose, "wing_low" + side, flutter * .6, s * .13 * flare, s * .65 * flutter);
        }
        if (joints.has("ear" + side)) articulate(pose, "ear" + side, -.29 * load + .13 * recoil, 0, s * .14 * fan);
        if (joints.has("claw_upper" + side)) {
            articulate(pose, "claw_upper" + side, -.25 * load + .67 * p.reach, -.22 * s * push);
            articulate(pose, "claw_pincer" + side, .2 * load + .31 * fan, .13 * s * down);
            articulate(pose, "thumb" + side, -.45 * load + .18 * p.snap);
        }
        if (seal) {
            articulate(pose, "front_upper" + side, -.17 * load + .31 * push, -.15 * s * fan, .3 * s * load);
            articulate(pose, "hind_lower" + side, .19 * fan - .12 * down, s * .2 * tip);
        }
    }
    if (joints.has("crest")) articulate(pose, "crest", .19 * load - .24 * recoil);
    if (joints.has("scarf")) articulate(pose, "scarf", .08 * load - .16 * p.snap, .13 * recoil - .08 * settle);
    if (joints.has("mane")) articulate(pose, "mane", .11 * load - .18 * recoil);
    if (rig.fins.length) return swimStroke(rig, pose, p, travelling);
    if (coil) return; // Leave the load-bearing turns in the curled idle.
    let i = 0;
    for (const name of joints.keys()) {
        if (!/^tail_(?:\d+|flex_\d+)$|^fluke$/.test(name)) continue;
        const lag = Math.min(.19, .041 * i++);
        const flick = pulse(t, hit - .16 + lag, hit + lag, .79 + lag);
        const whip = pulse(t, hit + lag, hit + .14 + lag, .985);
        const horizontal = bird ? .065 : .15;
        // The otter pitches a crest off its tail. Lead from the base, carry
        // the sweep through the tip, and check underside clearance afterwards.
        if (rig.id === "rare-4" && hit === .34) {
            const throwAt = pulse(t, .06 + lag, .27 + .45 * lag, .64 + lag);
            articulate(pose, name, .48 * throwAt / i, (.58 * throwAt - .31 * whip) / i, .12 * throwAt / i);
        }
        articulate(pose, name, (.12 * load + .105 * flick - .07 * whip) / i,
            horizontal * (load - 1.3 * flick + .79 * whip) / Math.sqrt(i), .04 * whip);
    }
}

// Rabbits, frogs, toads and the jerboa spring from both hind feet together.
const springers = new Set(["standard-1", "rare-1", "standard-8", "standard-19", "rare-8", "rare-19", "rare-42"]);

/** Settle into a run without carrying any of the preceding attack's jaw,
 * paw or chest wind-up. Shoulder and tail lag the change of direction.
 * A bird lifts its feet for the crossing and brakes with the outer wing. */
function runningFollowThrough(rig: Anatomy, pose: AttackPose, phase: number, steps: number) {
    const envelope = Math.sin(Math.PI * phase);
    const wave = Math.PI * 2 * phase * steps;
    const drive = Math.sin(wave) * envelope;
    const beat = Math.cos(wave) * envelope;
    const flex = (joint: string, pitch: number, yaw = 0, roll = 0) => {
        if (rig.joints.has(joint)) articulate(pose, joint, pitch, yaw, roll);
    };
    flex("neck", -.095 * drive, .026 * beat);
    flex("head", .07 * drive - .045 * envelope, -.017 * beat);
    flex("mane", -.21 * envelope + .12 * beat);
    flex("crest", .085 * beat - .14 * envelope);
    flex("scarf", .16 * beat, .11 * drive);
    for (const side of ["L", "R"]) {
        const s = side === "L" ? 1 : -1;
        flex("ear" + side, -.34 * envelope + .14 * beat, s * .07 * drive);
        if (rig.arms) {
            flex("front_upper" + side, s * .58 * beat, .09 * drive, -.12 * s * envelope);
            flex("front_lower" + side, -.25 * envelope - s * .18 * drive);
        }
        if (rig.bird) {
            flex("wing_upper" + side, .6 * envelope, -s * 1.05 * envelope, s * .23 * envelope);
            flex("wing_mid" + side, -.23 * envelope, -s * .23 * envelope);
        } else {
            flex("wing_upper" + side, -.18 * envelope, .12 * s * envelope, -.24 * s * envelope);
        }
        flex("wing_high" + side, s * .39 * drive, .21 * envelope);
        flex("wing_low" + side, s * .29 * drive, .18 * envelope);
        flex("claw_upper" + side, -.21 * envelope, s * .14 * beat);
    }
    let i = 0;
    for (const name of rig.joints.keys()) {
        if (!/^tail_(?:\d+|flex_\d+)$/.test(name)) continue;
        const lag = wave - .57 * i++;
        flex(name, envelope * (.13 * Math.cos(lag) - .11) / i,
            envelope * .21 * Math.sin(lag) / Math.sqrt(i));
    }
}

function poseAt(rig: Anatomy, p: Phrase, take: string, heavy: boolean, punch: boolean, distance: number,
    style: Footwork, run?: PetRunFrame, bend?: PetTravelFrame["bend"]) {
    const { load, push, reach, recoil, settle, snap } = p;
    const { joints, seat, scale, supports, arms, bird, bat, coil, seal, swimmer } = rig;
    const pose = new Map(rig.ready);
    const rise = take === "rise", roar = take === "roar";
    const rake = take === "swipe", slam = take === "slam", bite = take === "bite";
    const thorax = joints.has("thorax");
    const step = run ? { returning: false, distance: run.time, phase: run.time } : distance > 0 ? strideWindow(p.t) : null;
    const moth = joints.has("wing_highL");
    const stride = step && supports.length && !bird && !moth ? attackStride(step, distance, scale, style, run?.steps, run?.angle, run?.retreat, bend) : null;
    const form = !run && rig.direction;
    const strike = form && form.strike;
    const casting = p.hit === .34;
    // Keep the calibrated contact frame. Load the animal through its hind
    // quarters before lift-off, then drive the leading joint through the step.
    const gather = form && !casting ? pulse(p.t, .04, .30, .50) : 0;
    const bank = step && !run ? Math.sin(step.distance * Math.PI) ** 2 * (step.returning ? -1 : 1) : 0;
    const spring = strike === "pounce" || strike === "spring";
    const shoulder = strike === "slam" || strike === "ram";
    const compress = gather * (spring ? .132 : shoulder ? .068 : strike === "bite" ? .079 : .035);
    const flank = form ? form.approach : 0;
    const drive = (rise ? .34 : heavy ? .82 : bite ? 1.14 : 1) * push;
    const brace = heavy ? .105 : bird ? .175 : .146;
    const free = !supports.length;
    const wind = punch ? .32 : rake ? .23 : bird ? .08 : .058;
    // The arm already swings out on a swipe. Counter-turn the ribs while
    // it loads so the knuckles stay ahead of the muzzle through the arc.
    const coilTurn = strike === "palm" && punch && rake ? -.16
        : shoulder ? -.132 : strike === "lash" || strike === "palm" ? .167 : flank * .13;
    const twist = wind * (load - 1.18 * drive + .43 * recoil) + coilTurn * gather;
    const lean = (punch || rake ? .058 : .024) * (load - drive + .46 * settle)
        + (bird || bat ? .55 : .13) * bank * flank + (shoulder ? .092 : 0) * gather;
    const seatPitch = .027 * load - .032 * drive + .022 * recoil;
    const pitch = thorax ? .096 * (drive - load) : coil || seal ? 0 : seatPitch;
    const weightShift = stride ? Math.sin(2 * Math.PI * stride.at) * stride.arc * (step?.returning ? -1 : 1) : 0;
    const gallop = run && stride ? Math.sin(2 * Math.PI * stride.at) * stride.arc : 0;
    // The thorax tips towards the loaded set of legs. The ankle solve
    // below keeps the opposite set free to pass, even in a retreat.
    const rock = thorax && stride && step
        ? Math.sin(2 * Math.PI * stride.at) * Math.sin(Math.PI * step.distance) : 0;
    const hips = turn(pitch - .073 * weightShift + .12 * gallop, twist * .33 + .01 * rock, lean * .42 + .03 * rock);
    if (coil) hips.multiply(rig.ready.get("pelvis") ?? new Quaternion());
    const spine = turn((coil ? .31 : arms || bird ? .155 : .053) * (drive - load) + .024 * snap, twist * .64, lean);
    const shoulders = turn((coil ? .33 : bird || arms ? .23 : .115) * (drive - load)
        + .038 * recoil - .092 * weightShift - .085 * gallop, twist, lean);
    // Hold the eyes on the lane. The chin draws up on the inhale,
    // the neck reaches last and the head absorbs the recoil.
    const extend = (bird ? .39 : heavy ? .23 : .31) * reach;
    const neckLoad = strike === "coil" ? -.24 : strike === "gore" ? .36 : shoulder ? .20
        : strike === "bite" ? -.105 : spring ? .13 : 0;
    const neck = turn(extend - .265 * load - .185 * recoil - (rise ? .24 * reach : 0) + neckLoad * gather,
        twist * .42, lean * .63);
    const aim = turn(.105 * load + (bite || slam ? .18 : .047) * snap - .117 * recoil
        + (strike === "bite" ? -.18 : strike === "gore" ? .27 : bird ? .09 : 0) * gather
        - (rise || roar ? .204 : .073) * reach + .046 * settle, -.31 * twist, -.53 * lean);
    // Hand off to and from the actual idle before solving the planted
    // feet. Full extension, release and impact keep their authored aim.
    const t = run?.time ?? p.t;
    const handoff = 1 - smooth(t, 0, .14) + smooth(t, .86, 1);
    if (handoff > 0) {
        hips.slerp(rig.stance.hips, handoff);
        spine.slerp(rig.stance.spine, handoff);
        shoulders.slerp(rig.stance.shoulders, handoff);
        neck.slerp(rig.stance.neck, handoff);
        aim.slerp(rig.stance.head, handoff);
    }
    const shift = new Vector3(
        scale * ((punch ? -.067 : -.025) * load + .043 * drive),
        scale * (-brace * load - (slam ? .14 : .059) * drive - .05 * recoil - .029 * settle - compress),
        scale * (-.117 * load + .17 * drive - .048 * recoil + .014 * settle - compress * .68),
    );
    if (free) {
        if (seal || coil) shift.set(0, 0, 0);
        else shift.set(0, -.048 * load + .051 * push - .029 * recoil, -.052 * load + .091 * drive);
    }
    pose.set(thorax ? "thorax" : "pelvis", hips);
    if (stride) shift.y -= stride.sink;
    if (rock) shift.y += .062 * scale * rock ** 2;
    // The short middle legs cannot brace an extended thorax while the
    // opposite set is passing underneath it. Ease the forward thrust in
    // over the last plant and let it unwind during the first backstep.
    if (stride && thorax && step) shift.z *= 1 - smooth(Math.min(step.distance, 1 - step.distance), 0, .17);
    const base = seat.clone().add(shift);
    const chest = base.clone();
    if (!thorax) {
        pose.set("spine", relativeRotation(hips, spine));
        pose.set("chest", relativeRotation(spine, shoulders));
        const mid = joints.get("spine")!;
        chest.add(mid.clone().sub(seat).applyQuaternion(hips))
            .add(joints.get("chest")!.clone().sub(mid).applyQuaternion(spine));
    }
    if (joints.has("neck")) {
        pose.set("neck", relativeRotation(thorax ? hips : shoulders, neck));
        pose.set("head", relativeRotation(neck, aim));
    } else {
        pose.set("head", relativeRotation(hips, aim));
    }
    if (arms && !coil) {
        // Draw the striking hand back while the off arm takes guard.
        // The socket layer supplies final aim along the line to the target.
        articulate(pose, "front_upperL", .52 * load - .49 * reach, .25 * load - .38 * reach, .13 * load);
        articulate(pose, "front_lowerL", -.43 * load - .12 * reach);
        articulate(pose, "front_upperR", -.38 * load + .28 * drive, .19 * load, -.094 * push);
        articulate(pose, "front_lowerR", -.35 * load - .24 * drive);
    }
    if (supports.length) {
        // Cats open the lead elbow on the bound and cross the lane as the
        // claws descend. Heavier animals plant three feet through a shorter,
        // wider stroke. The behemoth drives straight down into the floor.
        const swipe = rake && !arms && !punch && !thorax;
        const claws = swipe && (strike === "pounce" || casting && hasPetForepawCast(rig.id));
        const arc = claws ? pulse(p.t, p.hit - .16, p.hit - .042, p.hit + .14) : 0;
        const paw = !swipe ? undefined : !claws
            ? new Vector3(.15 * load - .18 * reach, .37 * load + .29 * reach, .09 * load + .51 * reach)
            : heavy ? new Vector3(.22 * load + .21 * arc - .19 * snap,
                .57 * load + .48 * arc + (strike === "ram" ? .04 : .24) * reach, .08 * load + .69 * reach)
            : new Vector3(.23 * load + .18 * arc - .33 * snap, .46 * load + .52 * arc + .37 * reach,
                .08 * load + .8 * reach);
        paw?.multiplyScalar(scale);
        shift.y -= plantAttackFeet(pose, supports, { point: base, angle: hips },
            { point: chest, angle: shoulders }, drive - load, paw, stride?.swing);
        if (claws && paw) articulate(pose, "front_pawL", -.37 * arc + .25 * snap, -.23 * snap, .16 * arc);
        if (stride) {
            const lift = step?.returning || run ? 1 : strike === "pounce" ? 1.37 : strike === "skitter" ? .46
                : strike === "dash" ? .67 : strike === "bite" ? .8 : shoulder ? .86 : 1;
            shift.y += stride.lift * lift;
        }
    }
    if (bat || swimmer) {
        articulate(pose, "pelvis", .09 * recoil - .12 * drive, .16 * load - .115 * push);
    }
    if (joints.has("curl_0_0L")) {
        // The mantle follows the jet. The outer arms open clear of the
        // eyes and the shorter pair curls back in after the leading arm.
        for (const side of ["L", "R"]) {
            const s = side === "L" ? 1 : -1;
            for (let arm = 0; arm < 4; arm++) {
                const wave = pulse(p.t, .09 + arm * .028, p.hit + arm * .041, .91);
                const spread = (.29 + arm * .015) * wave - .11 * settle;
                articulate(pose, "curl_" + arm + "_0" + side, -.23 * load + .15 * recoil, s * spread, s * .18 * push);
                articulate(pose, "curl_" + arm + "_1" + side, .13 * wave, -s * .23 * recoil, -s * .19 * wave);
            }
        }
    }
    if (joints.has("lower_jaw")) {
        // Inhale, part the lips, then open all the way into the roar.
        // A bite closes at impact. A sustained breath stays open longer.
        const inhale = .092 * pulse(p.t, .06, .19, .32);
        const call = pulse(p.t, p.hit - .152, p.hit + .007, .795);
        const biteGap = pulse(p.t, .12, p.hit - .09, p.hit);
        const gape = rise ? .07 * reach : bite ? .48 * biteGap : (roar ? .53 : .47) * call;
        articulate(pose, "lower_jaw", inhale + gape);
    }
    if (distance > 0 && coil) {
        // Draw the leading turns out in sequence. The taper lags behind
        // the head and gathers under it again as the animal retreats.
        // Rotate along the floor and return to the measured contact pose.
        let link = 0;
        for (const joint of joints.keys()) {
            if (!/^tail_(?:\d+|flex_\d+)$/.test(joint)) continue;
            const lag = Math.min(1, link++ / 8);
            const stretch = pulse(p.t, .34 + .048 * lag, .416 + .065 * lag, .54);
            const gather = pulse(p.t, .74 + .063 * lag, .83 + .085 * lag, .995);
            const curve = rig.ready.get(joint)?.y ?? 0;
            articulate(pose, joint, 0, curve * (-.49 * stretch + .19 * gather));
        }
    }
    if (run) runningFollowThrough(rig, pose, run.time, run.steps);
    else followThrough(rig, pose, p, distance > 0);
    if (seal && distance > 0) {
        // One pull per crossing. The shoulders gather before the body
        // leaves its mark, then the wrists and rear flippers follow.
        // Reverse the sweep to brake and push away from the target.
        const pull = (lag: number) => pulse(t, .286 + lag, .456 + lag, .602 + lag)
            - pulse(t, .689 + lag, .858 + lag, .954 + lag);
        for (const side of ["L", "R"]) {
            const s = side === "L" ? 1 : -1;
            const stroke = pull(s * .008);
            const wrist = pull(.035 + s * .006);
            articulate(pose, "front_upper" + side, .33 * stroke, s * .49 * stroke, s * .12 * Math.abs(stroke));
            articulate(pose, "front_lower" + side, -.18 * wrist, s * .13 * wrist);
            articulate(pose, "hind_upper" + side, -.24 * pull(.024), s * .12 * Math.abs(wrist));
        }
    }
    if (step) {
        const u = step.distance, arc = Math.sin(u * Math.PI);
        const direction = step.returning ? -1 : 1;
        if (coil) {
            // The turns move in sequence from the leading end. The low coil
            // stays on the floor through the extension and the gathering wave.
            let index = 0;
            for (const bone of joints.keys()) {
                if (!/^tail_(?:\d+|flex_\d+)$/.test(bone)) continue;
                const wave = Math.sin(3.2 * Math.PI * u - direction * .86 * index++);
                articulate(pose, bone, 0, arc * wave * .154);
            }
        }
        if (swimmer) shift.y += .064 * arc;
        if (seal) shift.y += .112 * arc;
        for (const side of ["L", "R"]) {
            const s = side === "L" ? 1 : -1;
            if (bird || joints.has("wing_upper" + side)) {
                // A running animal uses the wings for balance. Keep the
                // full downstroke for a bird carrying its weight aloft.
                const spread = bird ? arc : .66 * arc;
                const beat = Math.sin(2 * Math.PI * u * (run?.steps ?? 1)) * spread;
                // Take off with a downstroke. Raise the wrists as the
                // paws reach forward. Open again to brake on the return.
                articulate(pose, "wing_upper" + side, bird ? -.38 * beat : -.19 * beat,
                    -.12 * s * spread, -.31 * s * beat);
                articulate(pose, "wing_mid" + side, .19 * spread, -.2 * s * beat);
                articulate(pose, "wing_tip" + side, .14 * beat);
            }
            if (bird) {
                articulate(pose, "hind_upper" + side, .58 * arc);
                articulate(pose, "hind_lower" + side, -.52 * arc);
            }
            if (moth) {
                const flap = Math.sin(4 * Math.PI * u * (run?.steps ?? 1)) * arc;
                articulate(pose, "wing_high" + side, .39 * flap, s * .16 * arc, s * .53 * flap);
                articulate(pose, "wing_low" + side, .21 * flap, s * .11 * arc, s * .31 * flap);
                for (const pair of ["front", "mid", "rear"]) {
                    articulate(pose, "leg_" + pair + "_upper" + side, .39 * arc, -s * .15 * arc);
                    articulate(pose, "leg_" + pair + "_lower" + side, -.26 * arc);
                }
            }
        }
        if (bird) {
            // Feet lead a raptor's dive. On the return it banks away while
            // the outer wing carries the turn. Small birds climb less.
            const dive = !run && strike === "dive";
            shift.y += scale * arc * (dive ? .97 + .28 * (.5 - u) + (form ? .08 * form.presence : 0) : .62);
            if (dive) {
                articulate(pose, "chest", .17 * Math.sin(2 * Math.PI * (u - .38)) * arc, 0, .23 * flank * bank);
                for (const side of ["L", "R"]) {
                    const gain = side === "L" ? 1 : -1;
                    articulate(pose, "wing_upper" + side, -.17 * bank, -.24 * gain * arc, .29 * bank * flank);
                    articulate(pose, "wing_tip" + side, .12 * bank, .095 * gain * arc);
                }
            }
        }
        if (moth) shift.y += scale * arc * (.97 - .14 * Math.sin(4 * Math.PI * u));
        if (bat) shift.y += .19 * arc;
    }
    return { pose, position: shift.add(rig.origin) };
}

function braceStance(rig: Anatomy, pose: AttackPose, shift: Vector3, weight: number, step?: Vector3) {
    if (!rig.supports.length) return;
    const { joints, seat, supports } = rig;
    const thorax = joints.has("thorax");
    const base = thorax ? "thorax" : "pelvis";
    const hips = pose.get(base)!;
    let shoulders = hips;
    const hipPoint = seat.clone().add(shift);
    const chestPoint = hipPoint.clone();
    if (!thorax) {
        const spine = hips.clone().multiply(pose.get("spine")!);
        shoulders = spine.clone().multiply(pose.get("chest")!);
        const mid = joints.get("spine")!;
        chestPoint.add(mid.clone().sub(seat).applyQuaternion(hips))
            .add(joints.get("chest")!.clone().sub(mid).applyQuaternion(spine));
    }
    shift.y -= plantAttackFeet(pose, supports, { point: hipPoint, angle: hips },
        { point: chestPoint, angle: shoulders }, -.67 * weight, step);
}

// Keep the feet in the prints they occupied when the hit landed. The
// chest yields first, the hind legs take the weight, and the loose parts
// finish a little later. A flipper or a wing never serves as a roll axis.
function collapsePose(rig: Anatomy, age: number, heavy: boolean, range: number) {
    const { joints, arms, scale, coil, bird, bat, swimmer, seal, supports } = rig;
    const pose = new Map(rig.ready);
    const flex = (joint: string, pitch: number, yaw = 0, roll = 0) => {
        if (joints.has(joint)) articulate(pose, joint, pitch, yaw, roll);
    };
    const t = age * (heavy ? 1.35 : 1.5);
    const reach = Math.sqrt(range);
    const hit = pulse(t, 0, .15, .38) * reach;
    const give = range * smooth(t, .115, .475);
    const sit = range * smooth(t, .215, .655);
    const settle = range * smooth(t, .36, .85);
    const lag = reach * smooth(t, .45, 1);
    const dip = range * pulse(t, .35, .565, .84);
    const breath = .055 * range * pulse(t, .58, .73, .96);
    const weight = .48 * give + .52 * sit + .074 * dip - breath;
    const shift = new Vector3();
    const arthropod = joints.has("thorax");
    const feet = supports.length > 0;
    const broad = arthropod || supports.some(s => s.end === "hind_pawL" && !s.hock && Math.abs(s.a.x) > .35 * scale);
    const kraken = joints.has("curl_0_0L");
    if (feet) {
        shift.set(.032 * sit, -(broad ? .29 : arms ? .5 : bird ? .4 : .47) * weight,
            -.072 * hit - .08 * sit + .073 * give).multiplyScalar(scale);
    } else if (bat || swimmer) {
        shift.y = .039 * hit - (bat ? .16 : kraken ? .117 : .103) * weight;
    }
    const tip = give - .62 * sit + .27 * dip;
    const hip = coil || seal ? 0 : arms ? .112 * sit : .071 * tip - .032 * hit;
    flex(arthropod ? "thorax" : "pelvis", hip, .073 * hit, (coil || seal ? 0 : feet ? .034 : .11) * sit);
    flex("spine", (coil ? .41 : arms ? .22 : seal ? .24 : .049) * tip - .053 * hit, -.076 * give, .034 * settle);
    flex("chest", (coil ? .51 : arms ? .209 : seal ? .29 : .058) * give - .064 * hit, -.098 * sit);
    flex("neck", (coil || seal ? .5 : bird ? .49 : .32) * settle - .21 * hit + .106 * dip, .16 * settle);
    flex("head", (arthropod ? .22 : .33) * lag + .19 * give - .19 * hit - breath, .19 * lag, .14 * lag);
    flex("crest", .17 * lag);
    flex("scarf", .38 * dip + .42 * settle, .22 * settle, .29 * give);
    flex("lower_jaw", .22 * hit);
    flex("lower_bill", .21 * hit);
    for (const side of ["L", "R"]) {
        const s = side === "L" ? 1 : -1;
        flex("ear" + side, .51 * settle + .19 * hit, 0, .13 * s * lag);
        if (seal || coil) {
            flex("front_upper" + side, .18 * give, -.38 * s * sit, .22 * s * settle);
        } else if (arms) {
            flex("front_upper" + side, .33 * sit - .34 * hit, -.24 * s * give);
            flex("front_lower" + side, -.32 * hit + .3 * settle);
        }
        const fan = hit + .43 * dip;
        flex("wing_upper" + side, .32 * fan + (bird ? .09 : -.2) * settle, s * (.18 * sit - .5 * fan), s * (.41 * hit - .07 * settle));
        flex("wing_mid" + side, -.31 * hit + .22 * lag, s * (.18 * settle + .24 * fan));
        flex("wing_tip" + side, .27 * lag - .19 * dip, -s * .22 * fan);
        flex("bat_wing_upper" + side, -.11 * settle, s * .48 * settle, s * (.33 * hit + .17 * give));
        flex("bat_wing_mid" + side, .19 * sit, s * .17 * lag);
        flex("wing_high" + side, .32 * hit - .36 * settle, s * .14 * lag);
        flex("wing_low" + side, .19 * hit - .21 * lag);
        flex("claw_upper" + side, .44 * give, -s * .16 * sit);
        for (let i = 0; i < 4 && kraken; i++) {
            flex("curl_" + i + "_0" + side, .12 * hit - .21 * sit, s * (.23 * hit - .18 * give), s * .26 * settle);
            flex("curl_" + i + "_1" + side, .29 * lag, s * .17 * dip);
            // The trailing arms tuck as the mantle rocks back. The front
            // pair opens at the elbow to take its weight on the way down.
            if (i === 3) {
                flex("curl_3_2" + side, .49 * hit);
                flex("curl_3_3" + side, .48 * hit, 0, s * .43 * hit);
            }
            if (i === 0) flex("curl_0_2" + side, -.4 * settle);
        }
    }
    const high = (joints.get("tail_3")?.y ?? 0) > rig.seat.y && !bird && !seal && !joints.has("fan_1");
    let n = 0;
    for (const joint of joints.keys()) {
        if (!/^tail_(?:\d+|flex_\d+)$|^fluke$/.test(joint)) continue;
        const i = n++;
        const delay = Math.min(.32, i * .071);
        const wave = (high ? reach : range) * (pulse(t, delay, .19 + delay, .52 + delay) - .76 * smooth(t, .34 + delay, .68 + delay));
        // A plume hanging below the hip needs to counterbalance the bend.
        // A raised brush can trail down behind it instead.
        const pitch = (joint === "tail_1" && high ? .68 : .086) * wave / (1 + i);
        const rise = joint === "tail_1" && feet && !high ? (bird ? .27 : .17) * weight : 0;
        flex(joint, coil ? 0 : rise + pitch, (coil ? .054 : swimmer ? .189 : high ? .24 : .142) * wave / Math.sqrt(1 + i));
    }
    braceStance(rig, pose, shift, weight);
    return { pose, position: shift.add(rig.origin) };
}

function supportPose(rig: Anatomy, t: number, heavy: boolean, kind: SupportGesture) {
    const pose = new Map(rig.ready);
    const flex = (name: string, pitch: number, yaw = 0, roll = 0) => {
        if (rig.joints.has(name)) articulate(pose, name, pitch, yaw, roll);
    };
    const { shift, weight } = petSupportMotion(rig, flex, kind, t, heavy);
    braceStance(rig, pose, shift, weight);
    return { pose, position: shift.add(rig.origin) };
}

/** Start the flinch in this animal's actual resting stance. The old take
 * begins on a straight bind skeleton. Switching to it at full weight moved
 * the paws apart and completely unrolled a serpent in a single frame.
 * The neck yields first, then the weight reaches the hips and tail. */
function absorbHit(rig: Anatomy, t: number, heavy: boolean) {
    const { joints, ready, supports, scale, arms, bat, bird, coil, seal, swimmer } = rig;
    const pose = new Map(ready);
    function flex(name: string, pitch: number, yaw = 0, roll = 0) {
        if (joints.has(name)) articulate(pose, name, pitch, yaw, roll);
    }
    const give = pulse(t, 0, heavy ? .19 : .132, .52);
    const brace = pulse(t, .04, heavy ? .31 : .232, .68);
    const returnBeat = pulse(t, .325, .545, .82);
    const settle = pulse(t, .56, .755, 1);
    const weight = (heavy ? .66 : 1) * (brace + .18 * settle);
    const bend = (heavy ? .76 : 1) * (give - .45 * returnBeat + .125 * settle);
    const thorax = joints.has("thorax");
    const base = thorax ? "thorax" : "pelvis";
    const shift = new Vector3();
    if (supports.length) {
        shift.set(.022 * weight, -.121 * weight, -.126 * weight + .02 * returnBeat).multiplyScalar(scale);
    } else if (!coil && !seal) {
        shift.set(.017 * brace, .062 * give - .043 * returnBeat, -.083 * brace);
    }

    // Leave the supporting coil level. Bend above the seat while the
    // last turns tighten. A planted animal folds its knees instead.
    flex(base, coil || seal ? 0 : (bat || swimmer ? -.12 : -.045) * weight,
        (swimmer ? .123 : .034) * bend, coil ? 0 : -.033 * weight);
    if (!thorax) {
        flex("spine", (coil ? -.176 : -.056) * bend, .049 * bend, -.027 * bend);
        flex("chest", (coil ? -.096 : -.041) * bend + .068 * weight, .029 * bend);
    }
    braceStance(rig, pose, shift, weight);
    flex("neck", (bird ? -.24 : -.155) * bend + .073 * brace, -.053 * brace);
    flex("head", -.106 * give + .19 * brace - .074 * returnBeat, -.127 * bend, .093 * bend);
    flex("lower_jaw", .128 * give);
    flex("crest", .27 * give - .105 * returnBeat);
    flex("mane", .21 * brace - .114 * returnBeat);
    flex("scarf", -.21 * give + .22 * returnBeat, .11 * weight);

    for (const side of ["L", "R"]) {
        const s = side === "L" ? 1 : -1;
        const lag = side === "L" ? 0 : .047;
        const flare = pulse(t, .048 + lag, .27 + lag, .71 + lag);
        const trail = pulse(t, .127 + lag, .408 + lag, .85 + lag);
        flex("ear" + side, .38 * give, 0, s * .14 * brace);
        if (arms || seal) {
            flex("front_upper" + side, .31 * brace, s * .18 * flare, -s * .14 * bend);
            flex("front_lower" + side, -.34 * flare);
        }
        if (joints.has("wing_upper" + side)) {
            const high = joints.get("wing_mid" + side)!.y > joints.get("wing_upper" + side)!.y;
            flex("wing_upper" + side, (high ? .21 : .39) * flare - .15 * returnBeat,
                -s * (high ? .17 : .56) * flare, s * (high ? -.24 : .14) * flare);
            flex("wing_mid" + side, (high ? .32 : -.18) * trail, -s * .19 * trail);
            flex("wing_tip" + side, -.16 * trail, s * .13 * returnBeat);
            if (bird) flex("wing_upper" + side, .076 * pulse(t, 0, .117, .326) + .18 * pulse(t, .35, .63, .915));
        }
        if (bat) {
            flex("bat_wing_upper" + side, -.18 * bend, s * .13 * flare, s * (.51 * give - .27 * returnBeat));
            flex("bat_wing_mid" + side, .21 * flare, 0, s * .23 * trail);
        }
        flex("wing_high" + side, -.32 * bend, s * .21 * flare);
        flex("wing_low" + side, -.22 * weight, s * .17 * trail);
        flex("claw_upper" + side, .28 * flare, s * .16 * weight);
        for (let arm = 0; arm < 4 && swimmer; arm++) {
            flex("curl_" + arm + "_0" + side, .22 * bend, -s * .21 * flare, s * .17 * trail);
        }
    }
    let n = 0;
    for (const joint of joints.keys()) {
        if (!/^tail_(?:\d+|flex_\d+)$|^fluke$/.test(joint)) continue;
        const i = n++;
        const delay = Math.min(.345, i * .053);
        const lift = pulse(t, .039 + delay, .26 + delay, .71 + .62 * delay);
        const drop = pulse(t, .38 + delay, .58 + delay, 1);
        const wave = lift - .58 * drop;
        if (coil) flex(joint, 0, .054 * wave);
        else flex(joint, .123 * wave / (1 + i), (swimmer ? .22 : .113) * wave / Math.sqrt(1 + i));
    }
    return { pose, position: shift.add(rig.origin) };
}

// Include the exact launch, impact and handoff keys. Each actor only
// builds the techniques it uses. The mixer interpolates them at render rate.
const standingKeys = Float32Array.from({ length: 101 }, (_, i) => i / 100);

// On stage, evaluate one pose at the exact distance the root has reached.
// A constant key on a per-actor clip keeps mixer fades, outlines and the
// independent element tracks, without allocating a new take per opponent.
export type PetRunFrame = { distance: number; time: number; steps: number; angle?: number; retreat?: boolean };
export type PetTravelFrame = Omit<PetRunFrame, "steps"> & { steps?: number; bend?: ReturnType<typeof bendAttackStride> };

/** A swimming or slithering cycle already contains a whole-body stroke.
 * Ease it in over the first beat of a crossing, and out on the last.
 * Long serpents keep a small loop in the trailing end of the coil, so a
 * short manoeuvre never straightens the whole animal in one frame. */
function freeCrossing(rig: Anatomy, source: AnimationClip) {
    const rot = new Quaternion(), point = new Vector3();
    const times = new Float32Array([0]);
    const position = new VectorKeyframeTrack("root.position", times, rig.origin.toArray());
    const root = source.tracks.find(track => track.name === position.name)?.InterpolantFactoryMethodLinear();
    const angles = source.tracks
        .filter(track => track.name.endsWith(".quaternion") && !track.name.startsWith("flow_"))
        .map(track => {
            const bone = track.name.slice(0, -11);
            const start = rig.ready.get(bone) ?? new Quaternion();
            const target = new QuaternionKeyframeTrack(track.name, times, start.toArray());
            const gain = rig.coil && bone.startsWith("tail_") ? .48 : 1;
            return { start, target, gain, stroke: track.InterpolantFactoryMethodLinear() };
        });
    const take = new AnimationClip(source.name, source.duration, [
        position, ...angles.map(item => item.target),
        ...source.tracks.filter(track => track.name.startsWith("flow_")),
    ]);
    function sample(t: number, _index: number, _distance: number, route?: PetTravelFrame) {
        const count = route?.steps ?? 1;
        const clock = t * count;
        const phase = (clock % 1) * source.duration;
        const edge = Math.min(clock, count - clock);
        const strength = smooth(edge, 0, rig.coil ? .46 : .275);
        if (root) point.fromArray(root.evaluate(phase)).lerp(rig.origin, 1 - strength).toArray(position.values);
        for (const { start, target, gain, stroke } of angles) {
            rot.fromArray(stroke.evaluate(phase)).slerp(start, 1 - gain * strength).toArray(target.values);
        }
    }
    return { take, sample };
}

function perform(rig: Anatomy, source: AnimationClip, cast: boolean, heavy: boolean, punch: boolean,
    distance: number, style: Footwork, live: boolean, running: boolean, range: number) {
    const samples = live ? new Float32Array([0]) : standingKeys;
    const times = samples.map(t => t * source.duration);
    const positions = new Float32Array(samples.length * 3);
    const rotations = new Map<string, Float32Array>();
    function sample(t: number, i: number, span: number, route?: PetTravelFrame) {
        const { pose, position } = source.name === "death" ? collapsePose(rig, t, heavy, range)
            : source.name === "guard" || source.name === "rest" || source.name === "victory"
            ? supportPose(rig, t, heavy, source.name)
            : source.name === "idle_hitreact1" ? absorbHit(rig, t, heavy)
            : poseAt(rig, phrase(running ? 0 : t, cast, heavy), source.name, heavy, punch, span, style,
                running ? { time: t, distance: span, steps: route?.steps ?? 1, angle: route?.angle, retreat: route?.retreat } : undefined, route?.bend);
        rig.liftTail?.(position, pose.get("pelvis")!, pose.get("tail_1")!, pose.get("tail_2")!, pose.get("tail_3")!);
        position.toArray(positions, i * 3);
        for (const [name, rotation] of pose) {
            if (!rig.joints.has(name)) continue;
            let keys = rotations.get(name);
            if (!keys) rotations.set(name, keys = new Float32Array(samples.length * 4));
            rotation.toArray(keys, i * 4);
        }
    }
    samples.forEach((t, i) => sample(t, i, distance));
    const take = new AnimationClip(source.name, source.duration, [
        new VectorKeyframeTrack("root.position", times, positions),
        ...Array.from(rotations, ([name, values]) => new QuaternionKeyframeTrack(name + ".quaternion", times, values)),
        ...source.tracks.filter(track => track.name.startsWith("flow_")),
    ]);
    return { take, sample };
}

/** Build on the actual skinned skeleton and its field idle. Keep the
 * recorded move bank immutable, including its duration and lookup names. */
export function createPetAttackMotion(scene: Object3D, idle: AnimationClip | undefined, visualId: string, profile: string,
    landingRange = PET_LANDING_RANGE[visualId] ?? 1) {
    const rig = idle && measure(scene, idle, visualId);
    if (!rig) return null;
    const cache = new Map<string, ReturnType<typeof perform>>();
    const punch = !!petHandForm(visualId);
    const heavy = profile === "heavy" || rig.joints.has("claw_upperL");
    const rear = rig.supports.find(leg => leg.end === "hind_pawL");
    const sprawling = rear && !rear.hock && Math.abs(rear.a.x) > .35 * rig.scale;
    const style: Footwork = rig.joints.has("leg_outer_footL") ? "scuttle" : rig.joints.has("thorax") ? "tripod" : springers.has(visualId) ? "hop"
        : rig.arms ? "run" : heavy ? "heavy" : sprawling ? "sprawl" : "bound";
    const fit = (clip: AnimationClip, cast: boolean, travel: boolean | PetTravelFrame = false) => {
        const stationary = clip.name === "death" || clip.name === "idle_hitreact1" || clip.name === "guard" || clip.name === "rest" || clip.name === "victory";
        const moving = !cast && !stationary && travel;
        const live = typeof moving === "object" ? moving : null;
        const running = live?.steps !== undefined;
        const key = clip.name + (running ? ".run" : live ? ".stride" : cast ? ".cast" : moving ? ".bound" : ".standing");
        let action = cache.get(key);
        if (!action) {
            action = running && !rig.supports.length ? freeCrossing(rig, clip)
                : perform(rig, clip, cast, heavy, punch, moving ? rig.scale * 3.8 : 0, style, !!live, running, landingRange);
            cache.set(key, action);
        }
        if (live) action.sample(live.time, 0, live.distance, live);
        return action.take;
    };
    const bend = (curve: AttackCurve, distance: number, time: number) => {
        const step = strideWindow(time);
        if (step && distance > 0 && rig.supports.length && !rig.bird && !rig.joints.has("wing_highL")) {
            return bendAttackStride(curve, step, distance, rig.scale, style);
        }
    };
    const lean = new Vector3(), paw = new Vector3();
    // An idle weight transfer goes through the same inverse kinematics as
    // Guard. Only the lifted forepaw gets a new print, all other goals hold.
    const balance = rig.supports.length ? (pose: AttackPose, root: Vector3, sink: number,
        side: number, forward: number, stride: number, lift: number) => {
        const scale = rig.scale;
        lean.set(side, -sink, forward).multiplyScalar(scale).add(root).sub(rig.origin);
        const step = paw.set(side * .4, lift, stride).multiplyScalar(scale);
        braceStance(rig, pose, lean, sink, step);
        root.copy(rig.origin).add(lean);
    } : undefined;
    return Object.assign(fit, { groundedFeet: rig.supports.map(leg => leg.end), bend, balance });
}
