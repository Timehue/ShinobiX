import { lineTension } from './ground-work-tool';

/**
 * Poses are keyed in degrees, in the local frame of each shoulder. Positive
 * opens away from the body on either side. Angles for the forearm are absolute
 * so the hand can stay steady while the elbow rises. Times are fractions of
 * one action, with an approach, contact and release back to breathing.
 */
export type Action =
    | 'rest' | 'sash' | 'stretch' | 'scan' | 'cuff' | 'bow' | 'pray' | 'ledger' | 'map' | 'count'
    | 'parcel' | 'tea' | 'medicine' | 'attend' | 'listen' | 'greet' | 'respect' | 'report' | 'reply'
    | 'warm' | 'pet' | 'beckon' | 'fold' | 'inspect' | 'sweep' | 'dig' | 'fish'
    | 'net' | 'line' | 'tracks' | 'cairn' | 'sample' | 'basket' | 'lantern' | 'fan' | 'cards';
export type Item = 'ledger' | 'map' | 'purse' | 'parcel' | 'tea' | 'medicine' | 'net' | 'line' |
    'sample' | 'basket' | 'lantern' | 'fan' | 'cards' | 'fitting';
export type Beat = { action: Action; phase: number; side: number };
type Arm = { upper: number; lower: number };
export type Pose = {
    left: Arm; right: Arm; breath: number; lean: number; gaze: number; tilt: number; nod: number;
    blink: boolean; wind: number; sink: number; item?: Item; reveal: number; stroke: number;
};
export function ease(t: number) {
    const u = Math.min(1, Math.max(0, t));
    return u * u * (3 - 2 * u);
}
const pulse = (t: number, a: number, b: number, c: number, d: number) =>
    ease((t - a) / (b - a)) * ease((d - t) / (d - c));

export function postPose({ action, phase: t, side }: Beat, seconds: number, seed: number): Pose {
    const clock = seconds + seed * .001;
    const breath = Math.sin(clock * (1.36 + seed % 39 * .01)) * .85 + Math.sin(clock * 2.75) * .15;
    const sway = Math.sin(clock * .88);
    // Different blink intervals within one long cycle avoid a metronomic face.
    const blinkTime = clock % (15 + seed % 5);
    const p: Pose = {
        left: { upper: 1.5 + sway, lower: 2 + 2 * Math.sin(clock * 1.15) },
        right: { upper: 1.5 - sway, lower: 1 - 2.2 * Math.sin(clock * 1.08) },
        breath, lean: sway * .85, gaze: .14 * Math.sin(clock * .61), tilt: Math.sin(clock * .69),
        nod: .08 * (1 - breath), sink: 0, reveal: 0, stroke: 0,
        blink: blinkTime < .145 || Math.abs(blinkTime - 4.1) < .071 || Math.abs(blinkTime - 11.6) < .076,
        wind: Math.sin(seconds * 2.25 + seed % 6 * .08) * (.6 + .4 * Math.sin(seconds * .72)),
    };
    if (action === 'rest') return p;
    const lead = pulse(t, 0, .19, .77, 1);
    const hold = pulse(t, .045, .31, .69, .97);
    const reach = pulse(t, .1, .33, .67, .91);
    const swing = Math.sin(Math.PI * (t - .29) * 8);
    const near = side < 0 ? p.left : p.right;
    const far = side < 0 ? p.right : p.left;
    const arm = (part: Arm, upper: number, lower: number, amount = hold) => {
        part.upper += (upper - part.upper) * amount;
        part.lower += (lower - part.lower) * amount;
    };
    const both = (upper: number, lower: number) => {
        arm(p.left, upper, lower);
        arm(p.right, upper, lower);
    };
    const carry = (item: Item, width: number, lift: number) => {
        p.reveal = pulse(t, .19, .35, .65, .82);
        p.item = item;
        both(width, lift);
        p.nod += .86 * reach;
        p.tilt += side * 3 * reach;
    };
    switch (action) {
        case 'sash':
            arm(near, 19, -68 + 6 * swing);
            p.lean -= 2 * side * lead;
            p.nod += .52 * hold;
            break;
        case 'stretch':
            arm(near, 33, -31);
            arm(far, 11, 12);
            p.tilt -= 7 * side * hold;
            p.lean -= 4 * side * lead;
            break;
        case 'scan':
        case 'cairn':
            // Shade the eyes, pause, follow the horizon.
            arm(near, 149, -97);
            arm(far, 13, -38);
            p.gaze = side * lead * (1 - 1.9 * ease((t - .35) / .31));
            p.lean += 2 * p.gaze;
            p.tilt -= 3 * p.gaze;
            break;
        case 'cuff':
            arm(near, 14, -75, lead);
            arm(far, 8, -96 + 6 * swing, reach);
            p.nod += .9 * hold;
            break;
        case 'pray':
        case 'bow':
            if (action === 'pray') both(3, -104);
            else both(6, -22);
            p.nod += (action === 'pray' ? 1.4 : 1.9) * pulse(t, .19, .47, .64, .86);
            p.sink = .24 * hold;
            break;
        case 'ledger':
        case 'map':
            carry(action, 26, -83);
            p.gaze += .48 * reach * (1 - 2 * ease((t - .36) / .23));
            p.stroke = pulse(t, .37, .49, .51, .66);
            if (action === 'ledger') arm(p.right, 13, -91, p.stroke);
            break;
        case 'parcel':
        case 'basket':
            carry(action, 32, -67);
            p.stroke = pulse(t, .34, .44, .56, .65);
            arm(near, 18, -90, p.stroke);
            break;
        case 'tea':
        case 'medicine':
            carry(action, 14, -72);
            p.stroke = pulse(t, .35, .45, .58, .66);
            both(18, -72 - p.stroke * (action === 'tea' ? 52 : 14));
            break;
        case 'count':
        case 'cards':
        case 'sample':
        case 'inspect':
            carry(action === 'count' ? 'purse' : action === 'inspect' ? 'fitting' : action, 16, -76);
            p.stroke = (.5 + .5 * swing) * reach;
            arm(p.right, 12 + 10 * p.stroke, -73 - 26 * p.stroke);
            break;
        case 'attend':
        case 'listen':
        case 'greet':
        case 'respect':
        case 'report':
        case 'reply':
            p.gaze += side * lead;
            p.lean += side * 2.5 * hold;
            p.tilt -= side * 3.5 * hold;
            p.nod += (action === 'respect' ? 1.2 : .72) * pulse(t, .2, .39, .43, .62);
            if (action === 'greet') arm(near, 58, 165 + 10 * swing);
            if (action === 'respect') arm(near, 12, -108);
            if (action === 'report') arm(near, 31, 62 + swing * 16);
            if (action === 'reply') arm(near, 16, -82);
            if (action === 'listen') p.nod += .48 * pulse(t, .54, .66, .69, .83);
            break;
        case 'warm':
            both(23, -76);
            p.nod += .85 * hold;
            arm(near, 20, -75 + swing * 8);
            break;
        case 'pet':
            p.gaze += lead;
            p.lean += 7.5 * hold;
            p.nod += 1.18 * hold;
            p.sink = .28 * hold;
            arm(p.right, 27 + 6 * swing, 23 - 3 * swing);
            arm(p.left, 9, -31);
            break;
        case 'beckon':
            arm(near, 29, 95 + 28 * swing);
            p.gaze += side * hold;
            break;
        case 'fold':
            arm(near, 12, -80, lead);
            arm(far, 9, -109, reach);
            p.gaze -= side * .55 * reach;
            p.tilt += 2 * side * reach;
            break;
        case 'sweep':
        case 'dig':
        case 'fish':
            // These beats use the tool clock, including at either end of the
            // stroke. The renderer leaves the shaft and float on the ground layer.
            p.stroke = action === 'fish' ? lineTension(seconds * 1000) : Math.sin(seconds / .65);
            p.lean += side * (2.5 - p.stroke * 2.4) * lead;
            if (action === 'dig') p.sink = (.22 + p.stroke * .2) * hold;
            p.gaze += side * .56 * lead;
            p.nod += (action === 'dig' ? 1.1 : .62) * lead;
            if (action === 'fish') arm(near, 24 - 6 * p.stroke, 32 + 34 * p.stroke, lead);
            else arm(near, 14 - 7 * p.stroke, -9 - 14 * p.stroke, lead);
            arm(far, 11, action === 'fish' ? -66 + p.stroke * 7 : -27, lead);
            break;
        case 'net':
        case 'line':
            carry(action, 31, -68);
            p.stroke = swing * reach;
            arm(p.right, 27 + 8 * swing, -70 - 15 * swing);
            break;
        case 'tracks':
            p.sink = hold;
            p.lean += 8 * hold;
            p.nod += 1.15 * lead;
            arm(p.right, 15, 8 + swing * 5);
            arm(p.left, 13, -54);
            break;
        case 'lantern':
        case 'fan':
            p.item = action;
            p.reveal = pulse(t, .18, .31, .7, .83);
            p.stroke = swing * reach;
            if (action === 'fan') arm(p.right, 23, -118 + 14 * swing);
            // Keep the elbow close so the hanging lantern can swing past a broad sleeve.
            else arm(p.right, 8, 52);
            p.gaze += .74 * lead;
            break;
    }
    return p;
}

/** Normal beats already ease in and out. Catch a mid-gesture interruption
 * (for example opening Talk during a page turn) without popping the hands. */
export function blendPose(from: Pose, to: Pose, phase: number) {
    const t = ease(phase);
    const mix = (a: number, b: number) => a + (b - a) * t;
    for (const key of ['lean', 'gaze', 'tilt', 'nod', 'sink', 'stroke'] as const) to[key] = mix(from[key], to[key]);
    for (const arm of ['left', 'right'] as const) {
        to[arm].upper = mix(from[arm].upper, to[arm].upper);
        to[arm].lower = mix(from[arm].lower, to[arm].lower);
    }
    if (from.item && from.item !== to.item && t < .5) {
        to.item = from.item;
        to.reveal = from.reveal * (1 - 2 * t);
    } else if (from.item === to.item) to.reveal = mix(from.reveal, to.reveal);
    else to.reveal *= Math.max(0, t * 2 - 1);
}
