/*
 * The merchant's horse and cart, drawn from painted parts.
 *
 * Nothing here plays on a clock. The wheels turn by the ground covered over
 * their own radius, and a planted hoof moves back under the horse by exactly
 * the ground covered, so the cart cannot slide, and stops when it stops.
 *
 * `u` is a pixel of the wagon painting. The parts and their numbers come from
 * art-source/merchant-cart-v1/pack.py.
 */
export const CART_SHEET = 'cart-bc9351ec66.webp', ROBBED_CART = 'cart-robbed.webp';
type Point = readonly [number, number];
/** Sheet x, y, width, height, then where the part sat in its painting. */
type Rect = readonly [number, number, number, number, number, number, number, number];

const WAGON: readonly Rect[] = [[0,0,178,255,104,91,373,478],[180,0,265,254,529,94,930,479],[0,257,339,198,979,147,1492,447],[652,0,296,224,78,586,527,925],[447,0,203,238,613,558,920,919]];
const BODY: readonly Rect[] = [[570,457,103,150,139,55,372,396],[415,457,153,150,549,60,897,402],[626,257,231,163,980,67,1504,438],[446,257,178,183,103,522,507,937],[341,257,103,187,652,532,885,957]];
const FORE: readonly Rect[] = [[675,457,34,99,128,95,260,475],[783,457,34,98,426,96,556,474],[858,457,38,98,716,97,863,473],[711,457,37,99,1011,95,1153,474],[750,457,31,99,1284,94,1405,473]];
const HIND: readonly Rect[] = [[819,457,37,98,123,574,265,951],[980,457,38,97,420,573,567,945],[0,615,41,97,706,573,863,945],[935,457,43,97,996,571,1161,944],[898,457,35,97,1278,570,1412,944]];
/** Shoulder, knee and hoof of each painted leg. */
const FORE_BONES: readonly (readonly [Point, Point, Point])[] = [[[194,150],[193,290],[192,466]],[[490,150],[492,290],[506,466]],[[800,150],[772,295],[800,466]],[[1090,150],[1062,290],[1092,466]],[[1345,150],[1345,290],[1345,466]]];
const HIND_BONES: readonly (readonly [Point, Point, Point])[] = [[[193,630],[192,760],[191,940]],[[495,630],[458,750],[505,936]],[[795,630],[748,745],[803,936]],[[1090,630],[1045,745],[1090,936]],[[1345,630],[1345,760],[1345,936]]];
const WHEEL: Rect = [261,457,152,152,36,35,989,983];
/** The guard on the wagon. From behind he is hidden by the load. */
const GUARD: readonly Rect[] = [[859,257,85,156,96,189,225,426],[0,457,92,156,612,179,751,416],[94,457,75,156,1185,184,1299,421],[171,457,88,156,322,617,456,854]];

const RADIUS = 88, BODY_SCALE = .66, LEG_SCALE = .335, HIP = 122;
type View = {
    axle: Point; near: Point; /** The wheel's own plane on screen. */ plane: Point; tread: Point;
    /** Travel on screen, and how far the horse stands ahead of the axle. */ way: Point; ahead: Point;
    /** The middle of the hips in the body painting, and each leg: hips from there, fore or hind, in front of the body. */
    hips: Point; legs: readonly { at: Point; fore: boolean; front: boolean; phase: number }[];
    shafts: readonly { from: Point; to: Point; front: boolean }[]; horseFirst?: boolean; stride: number;
};
const D = Math.SQRT1_2;
const LH = 0, LF = .25, RH = .5, RF = .75;
/** South, south-east, east, north-east, north. The westward views are these mirrored. */
const VIEWS: readonly View[] = [
    { axle: [240,360], near: [128,0], plane: [.2,0], tread: [18,0], way: [0,1], ahead: [0,232], hips: [257,332], stride: 96,
        legs: [{ at: [-44,-40], fore: false, front: false, phase: RH }, { at: [44,-40], fore: false, front: false, phase: LH },
            { at: [-54,34], fore: true, front: true, phase: RF }, { at: [54,34], fore: true, front: true, phase: LF }],
        shafts: [{ from: [175,455], to: [162,560], front: false }, { from: [301,455], to: [316,560], front: false }] },
    { axle: [703,339], near: [-105,36], plane: [.46,.36], tread: [-15,5], way: [D,D], ahead: [222,172], hips: [722,338], stride: 112,
        legs: [{ at: [8,-46], fore: false, front: false, phase: LH }, { at: [-78,-14], fore: false, front: true, phase: RH },
            { at: [92,-6], fore: true, front: false, phase: LF }, { at: [18,30], fore: true, front: true, phase: RF }],
        shafts: [{ from: [905,440], to: [1000,500], front: false }, { from: [812,455], to: [915,520], front: true }] },
    { axle: [1155,408], near: [0,18], plane: [1,0], tread: [0,9], way: [1,0], ahead: [372,0], hips: [1215,346], stride: 124,
        legs: [{ at: [-86,-12], fore: false, front: false, phase: LH }, { at: [112,-12], fore: true, front: false, phase: LF },
            { at: [-98,0], fore: false, front: true, phase: RH }, { at: [98,0], fore: true, front: true, phase: RF }],
        shafts: [{ from: [1470,373], to: [1600,366], front: false }, { from: [1422,409], to: [1606,382], front: true }] },
    { axle: [258,827], near: [92,39], plane: [.58,-.24], tread: [14,6], way: [D,-D], ahead: [282,-128], hips: [318,806], stride: 112, horseFirst: true,
        legs: [{ at: [14,-32], fore: true, front: false, phase: LF }, { at: [-104,14], fore: false, front: false, phase: LH },
            { at: [92,-18], fore: true, front: true, phase: RF }, { at: [-44,26], fore: false, front: true, phase: RH }],
        shafts: [{ from: [488,723], to: [570,680], front: false }, { from: [518,757], to: [606,712], front: true }] },
    { axle: [767,858], near: [136,0], plane: [.2,0], tread: [18,0], way: [0,-1], ahead: [0,-250], hips: [768,808], stride: 96, horseFirst: true,
        legs: [{ at: [-44,-48], fore: true, front: false, phase: LF }, { at: [44,-48], fore: true, front: false, phase: RF },
            { at: [-54,12], fore: false, front: false, phase: LH }, { at: [54,12], fore: false, front: false, phase: RH }],
        shafts: [] },
];

/** Where the cart is headed: 0 to 4 for south round to north, and whether that painting is mirrored. */
export type CartFacing = { view: number; mirror: boolean };
export const CART_STRIDE = (view: number) => VIEWS[view]!.stride;

/** The nearest of the eight directions, keeping the last one until the road has clearly turned. */
export function cartFacing(dx: number, dy: number, last?: CartFacing): CartFacing {
    if (!dx && !dy) return last ?? { view: 2, mirror: false };
    // 0 is south, 180 north; the side is kept apart as the mirror.
    const turn = Math.atan2(Math.abs(dx), dy) * 180 / Math.PI;
    let view = Math.round(turn / 45);
    if (last && view !== last.view && Math.abs(turn - last.view * 45) < 28) view = last.view;
    const mirror = view === 0 || view === 4 ? false : dx < 0;
    return { view, mirror };
}

/** Keep the last leg on the ground for most of its stride, then swing it forward and lift it. */
const STANCE = .64;
export function hoofAt(phase: number, stride: number): { x: number; lift: number } {
    const p = ((phase % 1) + 1) % 1, reach = stride * STANCE / 2;
    if (p < STANCE) return { x: reach - p * stride, lift: 0 };
    const s = (p - STANCE) / (1 - STANCE), ease = s * s * (3 - 2 * s);
    return { x: -reach + 2 * reach * ease, lift: Math.sin(Math.PI * s) * 20 };
}

const length = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Draw one bone of a painted leg so its two joints land on `a` and `b`. */
function bone(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, rect: Rect, from: Point, to: Point, a: Point, b: Point, top: number, bottom: number) {
    const [x, y, w, h, x0, y0, x1, y1] = rect, ky = (y1 - y0) / h;
    const cut0 = Math.max(0, (top - y0) / ky), cut1 = Math.min(h, (bottom - y0) / ky);
    const long = length(a, b) / (length(from, to) * LEG_SCALE);
    ctx.save();
    ctx.translate(a[0], a[1]);
    ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
    ctx.scale(LEG_SCALE * long, LEG_SCALE);
    ctx.rotate(-Math.atan2(to[1] - from[1], to[0] - from[0]));
    ctx.translate(-from[0], -from[1]);
    ctx.drawImage(sheet, x, y + cut0, w, cut1 - cut0, x0, y0 + cut0 * ky, x1 - x0, (cut1 - cut0) * ky);
    ctx.restore();
}

function leg(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, view: number, fore: boolean, hip: Point, phase: number, way: Point, stride: number) {
    const rect = (fore ? FORE : HIND)[view]!, [h, k, f] = (fore ? FORE_BONES : HIND_BONES)[view]!;
    const upper = length(h, k) * LEG_SCALE, lower = length(k, f) * LEG_SCALE;
    const hoof = hoofAt(phase, stride);
    // Solve the knee in the plane the leg swings in, then lay that plane on the screen.
    const x = hoof.x, y = HIP - hoof.lift, far = Math.hypot(x, y), reach = Math.min(1, (upper + lower) * .995 / far);
    const d = far * reach, along = (upper * upper - lower * lower + d * d) / (2 * d), out = Math.sqrt(Math.max(0, upper * upper - along * along));
    const side = fore ? 1 : -1, ux = x / far, uy = y / far;
    const kx = (ux * along + side * uy * out) / reach, ky = (uy * along - side * ux * out) / reach;
    const place = (px: number, py: number): Point => [hip[0] + px * way[0], hip[1] + py + px * way[1]];
    const knee = place(kx, ky), foot = place(x, y);
    bone(ctx, sheet, rect, k, f, knee, foot, k[1] - 22, 1e4);
    bone(ctx, sheet, rect, h, k, hip, knee, 0, k[1] + 16);
}

function wheel(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, at: Point, plane: Point, tread: Point, angle: number) {
    const [x, y, w, h] = WHEEL, disc = (dx: number, dy: number) => {
        ctx.setTransform(base);
        ctx.transform(plane[0], plane[1], 0, 1, at[0] + dx, at[1] + dy);
    };
    const base = ctx.getTransform();
    // The iron tyre has a width: the back rim, then the band joining it to the front one.
    ctx.lineWidth = 9; ctx.strokeStyle = '#241d18';
    for (let i = 0; i <= 12; i++) { disc(-tread[0] * i / 12, -tread[1] * i / 12); ctx.beginPath(); ctx.arc(0, 0, RADIUS - 4.5, 0, Math.PI * 2); ctx.stroke(); }
    disc(0, 0);
    ctx.rotate(angle);
    ctx.drawImage(sheet, x, y, w, h, -RADIUS, -RADIUS, RADIUS * 2, RADIUS * 2);
    ctx.setTransform(base);
}

/**
 * Draw the cart with the middle of horse and wagon, on the ground, at 0,0.
 * `strides` is the walk so far (see CART_STRIDE) and `rolled` the ground covered in `u`.
 */
export function drawMerchantCart(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, facing: CartFacing, strides: number, rolled: number, guarded = false) {
    const view = facing.view, v = VIEWS[view]!, { axle, near, way, ahead } = v, angle = rolled / RADIUS;
    ctx.save();
    if (facing.mirror) ctx.scale(-1, 1);
    ctx.translate(-axle[0] - ahead[0] / 2, -axle[1] - RADIUS - ahead[1] / 2);
    const ground: Point = [axle[0] + ahead[0], axle[1] + RADIUS + ahead[1]];
    const bob = Math.sin(strides * Math.PI * 4) * 1.6;
    const hips: Point = [ground[0], ground[1] - HIP];

    const shaft = ({ from, to }: View['shafts'][number]) => {
        // A length of the painted shaft, laid from the wagon to the collar.
        ctx.save(); ctx.translate(from[0], from[1]); ctx.rotate(Math.atan2(to[1] - from[1], to[0] - from[0]));
        ctx.drawImage(sheet, 293, 257 + 167, 40, 14, 0, -11, length(from, to), 22); ctx.restore();
    };
    const horse = () => {
        const draw = (front: boolean) => {
            for (const l of v.legs) if (l.front === front) {
                leg(ctx, sheet, view, l.fore, [hips[0] + l.at[0] * BODY_SCALE, hips[1] + l.at[1] * BODY_SCALE], strides + l.phase, way, v.stride);
            }
        };
        for (const s of v.shafts) if (!s.front) shaft(s);
        draw(false);
        const [x, y, w, h, x0, y0, x1, y1] = BODY[view]!;
        ctx.drawImage(sheet, x, y, w, h, hips[0] + (x0 - v.hips[0]) * BODY_SCALE, hips[1] + bob + (y0 - v.hips[1]) * BODY_SCALE, (x1 - x0) * BODY_SCALE, (y1 - y0) * BODY_SCALE);
        draw(true);
        for (const s of v.shafts) if (s.front) shaft(s);
    };
    const [wx, wy, ww, wh, ax, ay, bx, by] = WAGON[view]!;
    const endOn = view === 0 || view === 4;
    if (v.horseFirst) horse();
    if (!endOn) wheel(ctx, sheet, [axle[0] - near[0], axle[1] - near[1]], v.plane, [0, 0], angle);
    ctx.drawImage(sheet, wx, wy, ww, wh, ax, ay + bob * .3, bx - ax, by - ay);
    if (guarded && GUARD[view]) { const [x, y, w, h, x0, y0, x1, y1] = GUARD[view]!; ctx.drawImage(sheet, x, y, w, h, x0, y0 + bob * .3, x1 - x0, y1 - y0); }
    wheel(ctx, sheet, [axle[0] + near[0], axle[1] + near[1]], v.plane, v.tread, angle);
    if (endOn) wheel(ctx, sheet, [axle[0] - near[0], axle[1] - near[1]], v.plane, [-v.tread[0], 0], angle);
    if (!v.horseFirst) horse();
    ctx.restore();
}

/** The cart after a robbery, without horse or driver, with its axle over the ground at 0,0. */
export function drawRobbedCart(ctx: CanvasRenderingContext2D, picture: CanvasImageSource) {
    ctx.drawImage(picture, 515 - 703, 84 - 339 - RADIUS, 430, 430);
}
