import { MathUtils, Vector3 } from "three";
import type { JointLocations } from "./pet-attack-stance";

export type SupportGesture = "guard" | "rest" | "victory";

interface Anatomy {
    joints: JointLocations;
    scale: number;
    arms: boolean;
    bat: boolean;
    bird: boolean;
    coil: boolean;
    seal: boolean;
    swimmer: boolean;
}
type Flex = (name: string, pitch: number, yaw?: number, roll?: number) => void;

/** Begin in the animal's own idle. A brace gathers and holds, a breath
 * cycles back to its first key, and a call finishes looking up. The leg
 * solver handles the centre of mass after the spine has taken its pose. */
export function petSupportMotion(rig: Anatomy, flex: Flex, kind: SupportGesture, t: number, heavy: boolean) {
    const { joints, scale, arms, bat, bird, coil, seal, swimmer } = rig;
    const ease = (start: number, end: number) => MathUtils.smoothstep(t, start, end);
    const guard = kind === "guard", rest = kind === "rest", victory = kind === "victory";
    const set = guard ? ease(0, heavy ? .32 : .21) : 0;
    const block = set * (1 - .28 * ease(.26, .54) + .06 * Math.sin(2 * Math.PI * t));
    const inhale = rest ? ease(.04, .46) * (1 - ease(.46, .92)) : 0;
    const exhale = rest ? ease(.41, .72) * (1 - ease(.72, 1)) : 0;
    const gather = victory ? ease(0, .18) * (1 - ease(.18, .37)) : 0;
    const call = victory ? ease(.17, .46) * (1 - ease(.56, .89)) : 0;
    const proud = victory ? ease(.23, .62) : 0;
    const open = call + .32 * proud;
    const lower = block + .72 * gather + .46 * exhale;
    const weight = (heavy ? .68 : 1) * lower;
    const thorax = joints.has("thorax");
    const shift = new Vector3();
    if (bat || swimmer) {
        shift.set(0, .086 * open + .051 * inhale - .033 * lower, -.071 * block);
    } else if (!coil && !seal) {
        shift.set(.019 * block, -.149 * weight, -.075 * lower + .032 * open).multiplyScalar(scale);
    }
    // Keep a seal on its belly and keep all turns of a coil level.
    const tip = .054 * lower - .041 * open - .032 * inhale;
    const yaw = .069 * block - .05 * gather + .039 * proud;
    flex(thorax ? "thorax" : "pelvis", coil || seal ? 0 : thorax ? 1.8 * tip : .4 * tip, .21 * yaw);
    flex("spine", (coil ? 2.25 : .66) * tip, .45 * yaw);
    flex("chest", (coil ? 1.32 : .55) * tip, .62 * yaw);
    flex("neck", (bird ? .16 : .103) * lower - .128 * open - .052 * inhale, -.35 * yaw);
    flex("head", -.128 * block + .078 * exhale - .18 * open - .06 * inhale, -.77 * yaw, .054 * exhale);
    flex("lower_jaw", .39 * call + .095 * exhale);
    flex("lower_bill", .25 * call + .053 * exhale);
    flex("crest", .21 * block - .15 * open);
    flex("mane", -.157 * open + .073 * inhale);
    flex("scarf", -.211 * lower + .195 * call + .065 * exhale, .14 * block);

    for (const side of ["L", "R"]) {
        const s = side === "L" ? 1 : -1;
        flex("ear" + side, .37 * block + .123 * exhale - .13 * open, 0, s * .106 * block);
        if (seal || (coil && joints.has("front_pawL"))) {
            // A seal props up its chest with its foreflippers and sweeps
            // them outwards to brace. One flipper lifts to greet the player.
            flex("front_upper" + side, .12 * block + (s > 0 ? .65 : .12) * call + .09 * inhale,
                -s * (.32 * block + .19 * call), s * (.16 * block + .15 * open));
            flex("front_lower" + side, -.11 * block + .18 * call);
        } else if (arms) {
            const salute = (s > 0 ? .88 : .29) * call;
            flex("front_upper" + side, -.28 * block - salute + .09 * exhale,
                -s * .18 * block, s * (.13 * block + .14 * open));
            flex("front_lower" + side, -.58 * block - .26 * call + .123 * inhale);
        }
        if (joints.has("wing_upper" + side)) {
            const high = joints.get("wing_mid" + side)!.y > joints.get("wing_upper" + side)!.y;
            // A high wing folds around the shoulder. A bird's wing opens
            // out from below it. Lift the primaries clear of the legs.
            const spread = open + .18 * inhale;
            flex("wing_upper" + side, (high ? .15 : .48) * spread + .092 * block,
                s * (.14 * block - (high ? .26 : .79) * spread), s * ((high ? .16 : -.06) * block + (high ? -.25 : .18) * spread));
            flex("wing_mid" + side, (high ? .23 : -.21) * spread, -s * .11 * spread);
            flex("wing_tip" + side, .086 * block - .115 * call);
        }
        if (bat) {
            flex("bat_wing_upper" + side, -.13 * block, s * (.23 * block - .11 * call), s * (.42 * open - .25 * block));
            flex("bat_wing_mid" + side, .21 * block, 0, s * .21 * open);
        }
        flex("wing_high" + side, .34 * call - .12 * block, s * .13 * open);
        flex("wing_low" + side, .23 * call - .069 * block);
        flex("claw_upper" + side, -.54 * block - .38 * open, -s * .12 * block);
        for (let i = 0; i < 4 && swimmer; i++) {
            const flare = (1 - .13 * i) * (open - .65 * block);
            flex("curl_" + i + "_0" + side, .164 * lower, s * .28 * flare, s * .18 * flare);
            flex("curl_" + i + "_1" + side, -.27 * flare, s * .15 * inhale);
        }
    }
    let link = 0;
    for (const name of joints.keys()) {
        if (!/^tail_(?:\d+|flex_\d+)$|^fluke$/.test(name)) continue;
        const i = link++;
        const wave = Math.sin(2 * Math.PI * t - .58 * i) * Math.sin(Math.PI * t) ** 2;
        if (coil) flex(name, 0, .036 * wave + .019 * block);
        else flex(name, (.15 * open - .07 * block + .075 * wave) / (1 + i),
            ((swimmer ? .236 : .125) * wave + .061 * block) / Math.sqrt(1 + i));
    }
    return { shift, weight };
}
