import { Quaternion, Vector3 } from "three";

export type AttackPose = Map<string, Quaternion>;
export type JointLocations = ReadonlyMap<string, Vector3>;

export function relativeRotation(parent: Quaternion, child: Quaternion) {
    return parent.clone().invert().multiply(child);
}

const offset = (from: Vector3, to: Vector3) => to.clone().sub(from);
const between = (a: Vector3, b: Vector3) => new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());

/** A chain is measured once, in the sculpture's bind space. The pole is
 * the animal's own knee or elbow direction, including splayed legs. */
function supportChain(rest: JointLocations, idle: AttackPose, end: string) {
    const side = end.at(-1)!;
    const fore = end.startsWith("front_");
    const base = rest.has("thorax") ? "thorax" : fore ? "chest" : "pelvis";
    const name = end.slice(0, end.lastIndexOf("_") + 1);
    const upper = name + "upper" + side, lower = name + "lower" + side;
    const hock = name === "hind_" && rest.has("hock" + side) ? "hock" + side : undefined;
    const parentPoint = rest.get(base), hip = rest.get(upper), knee = rest.get(lower);
    const ankle = rest.get(hock ?? end);
    if (!parentPoint || !hip || !knee || !ankle) return null;
    // Start in the actual ready stance. Several species spread the rear
    // feet or flex a joint considerably even at rest.
    const turn = (name: string) => idle.get(name)?.clone() ?? new Quaternion();
    const trunk = rest.has("thorax") ? turn("thorax") : turn("pelvis");
    const origin = rest.get("pelvis")?.clone() ?? parentPoint.clone();
    if (base === "chest") {
        const mid = rest.get("spine")!;
        origin.add(offset(rest.get("pelvis")!, mid).applyQuaternion(trunk));
        trunk.multiply(turn("spine"));
        origin.add(offset(mid, parentPoint).applyQuaternion(trunk));
        trunk.multiply(turn("chest"));
    }
    const upperRest = trunk.clone().multiply(turn(upper));
    const lowerRest = upperRest.clone().multiply(turn(lower));
    const foot = lowerRest.clone().multiply(turn(hock ?? end));
    const a = offset(hip, knee).applyQuaternion(upperRest);
    const b = offset(knee, ankle).applyQuaternion(lowerRest);
    const axis = a.clone().add(b).normalize();
    const pole = a.clone().addScaledVector(axis, -a.dot(axis));
    if (pole.lengthSq() < 1e-9) {
        pole.set(0, 0, fore ? -1 : 1);
        pole.addScaledVector(axis, -pole.dot(axis));
    }
    pole.normalize();
    const reach = a.length() + b.length();
    const socket = offset(parentPoint, hip);
    const goal = socket.clone().applyQuaternion(trunk).add(origin).add(a).add(b);
    const heel = hock ? offset(ankle, rest.get(end)!).applyQuaternion(foot) : null;
    return { upper, lower, end, hock, base, socket, a, b, upperRest, lowerRest, foot,
        axis, pole, goal, heel, reach, difference: a.lengthSq() - b.lengthSq() };
}
type Chain = NonNullable<ReturnType<typeof supportChain>>;

export function attackSupports(rest: JointLocations, idle: AttackPose, forelegs: boolean) {
    const supports: Chain[] = [];
    for (const bone of rest.keys()) {
        if (!/_(paw|foot)[LR]$/.test(bone) || (!forelegs && bone.startsWith("front_"))) continue;
        const chain = supportChain(rest, idle, bone);
        if (chain) supports.push(chain);
    }
    return supports;
}

export interface SupportFrame {
    point: Vector3;
    angle: Quaternion;
}

/** Solve the two segments above each planted ankle. Lower the whole
 * carriage just enough to keep the most extended leg in reach. Sharing
 * the correction across supports keeps the spine and shoulder width intact.
 * The hocks and feet counter-rotate so neither pads nor toes rock on edge. */
export function plantAttackFeet(
    pose: AttackPose, supports: readonly Chain[], hips: SupportFrame, shoulders: SupportFrame,
    weight: number, leadingPaw?: Vector3, stride?: (paw: string, delta: Vector3, length: number) => number,
) {
    let drop = 0;
    const legs = supports.map(chain => {
        const parent = chain.base === "chest" ? shoulders : hips;
        const root = chain.socket.clone().applyQuaternion(parent.angle).add(parent.point);
        const delta = offset(root, chain.goal);
        if (leadingPaw && chain.end === "front_pawL") delta.add(leadingPaw);
        const before = delta.z;
        const startHeight = delta.y;
        const length = chain.reach + (chain.heel?.length() ?? 0);
        const curl = stride?.(chain.end, delta, length);
        const clear = delta.y - startHeight;
        // In flight the hock opens behind the pelvis, then folds back under
        // the knee. Trying to keep the heel vertical at full extension would
        // pull both hips down even when all four paws are clear of the ground.
        const swing = chain.heel ? (before - delta.z) / length : 0;
        const open = swing > 0 ? swing * 2.1 : swing * .68;
        // Roll the heel with the weight transfer while keeping the toes
        // stationary. Reserve a little bend to prevent a straight knee pop.
        const flex = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), weight * .26 + open);
        if (chain.heel) delta.add(chain.heel).sub(chain.heel.clone().applyQuaternion(flex));
        const reach = chain.reach * (1 - .012 * Math.abs(weight));
        // Short forelegs may already reach well in front of the shoulder
        // in the ready pose. Shorten only the free swing as it nears full
        // extension. Otherwise one flying leg can pull the entire ribcage
        // down between two steps. Never shorten a planted stride.
        if (stride && clear > 0) {
            // As a swinging paw levels out with its shoulder, solving a
            // fully straight leg makes a tiny change in reach jerk the body
            // vertically. Leave room for the elbow and ease into the limit
            // with a quadratic shoulder whose slope goes from one to zero.
            const vertical = Math.min(-.2 * reach, delta.y);
            const room = Math.sqrt(Math.max(0, reach ** 2 - vertical ** 2 - delta.x ** 2));
            const buffer = Math.min(room, .19 * reach);
            const past = Math.abs(delta.z) - room;
            const excess = Math.abs(past) >= buffer ? past : (past + buffer) ** 2 / (4 * buffer);
            if (excess > 0) delta.z -= Math.sign(delta.z) * excess * Math.min(1, clear / (.064 * reach));
        }
        const free = reach ** 2 - delta.x ** 2 - delta.z ** 2;
        drop = Math.max(drop, -delta.y - Math.sqrt(Math.max(0, free)));
        return { chain, delta, parent, flex, curl };
    });
    for (const { chain, delta, parent, flex, curl } of legs) {
        delta.y += drop;
        const length = Math.max(.00001, Math.min(delta.length(), chain.reach));
        const dir = delta.normalize();
        const along = (length * length + chain.difference) / (2 * length);
        const bend = Math.sqrt(Math.max(0, chain.a.lengthSq() - along * along));
        const pole = chain.pole.clone().applyQuaternion(between(chain.axis, dir));
        const first = dir.clone().multiplyScalar(along).addScaledVector(pole, bend);
        const second = dir.multiplyScalar(length).sub(first);
        const upper = between(chain.a, first).multiply(chain.upperRest);
        const lower = between(chain.b, second).multiply(chain.lowerRest);
        pose.set(chain.upper, relativeRotation(parent.angle, upper));
        pose.set(chain.lower, relativeRotation(upper, lower));
        if (chain.hock) {
            const heel = flex.multiply(chain.foot);
            pose.set(chain.hock, relativeRotation(lower, heel));
            pose.set(chain.end, relativeRotation(heel, chain.foot).multiply(pose.get(chain.end) ?? new Quaternion()));
        } else {
            pose.set(chain.end, relativeRotation(lower, chain.foot));
        }
        // Curl the toes after push-off and open them before contact.
        // At a planted key the sole keeps its original world angle.
        if (curl) pose.get(chain.end)!.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), curl));
    }
    return drop;
}
