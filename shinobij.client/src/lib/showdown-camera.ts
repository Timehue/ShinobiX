import type { ArenaDirection } from "./arena-direction";
import type { PetSignaturePerformance } from "./pet-signature-performance";
import { PET_RUSH_LIFT, PET_RUSH_OUTLINE } from "../generated/pet-windup-bounds";

/**
 * Framing maths for the Pet Showdown action camera.
 *
 * The director authors each shot as an ANGLE — a side dolly, a shoulder swoop,
 * an orbit. What it cannot author is how far back that angle has to sit, because
 * that depends on three things the shot does not know: how big the creatures in
 * it are, how far the element effect throws, and what shape the viewport is.
 *
 * The old rule was a pair of minimum distances (never nearer than 7.6 to the
 * subject, 6.0 to any body). A minimum distance does not frame anything: it says
 * where the lens may not go, not what ends up on screen. A move whose shock ring
 * opens past five units still overflowed the frame, and it overflowed sooner on
 * a narrow phone because a fixed distance ignores horizontal FOV entirely —
 * which is why the action read as "zoomed so far in you cannot see the effect".
 *
 * The two frame axes are deliberately kept SEPARATE here rather than fitting one
 * bounding sphere. Almost every impact effect in PetShowdownVfx3d is a ground
 * feature — the shock ring especially — so it is wide but flat. Fitting it as a
 * sphere would demand the vertical room of a five-unit ball, shoving every blow
 * out to the arena's containment limit and flattening the difference between a
 * jab and a signature. Width and height are asked for independently, and the
 * lens honours whichever is tighter.
 */

/** Vertical→horizontal FOV, in radians. three.js `PerspectiveCamera.fov` is vertical. */
export function horizontalFov(verticalFovDeg: number, aspect: number): number {
    const v = (Math.max(1, verticalFovDeg) * Math.PI) / 180;
    const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
    return 2 * Math.atan(Math.tan(v / 2) * a);
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** Exponential damping gives the director the same settle at every refresh rate. */
export function showdownCameraBlend(delta: number, rate: number): number {
    return 1 - Math.exp(-Math.max(0, delta) * rate);
}

/** Keep the release in close-up, then follow the moving head of the stroke.
 * A tall paired view runs out of horizontal room sooner on a cross-lane shot. */
export function showdownLaneCut(release: number, contact: number, aspect: number, pairedCast: boolean): number {
    return release + (contact - release) * (pairedCast && aspect < .8 ? .08 : .16);
}

/** Put a technique's lane across the image. A world-X shoulder offset can
 * align exactly with a cross-lane cast and hide the victim behind its caster. */
export function showdownTechniqueCamera(actor: readonly number[], target: readonly number[], groundEffect: boolean) {
    const length = Math.hypot(target[0] - actor[0], target[2] - actor[2]) || 1;
    const dx = (target[0] - actor[0]) / length, dz = (target[2] - actor[2]) / length;
    const mx = (actor[0] + target[0]) / 2, mz = (actor[2] + target[2]) / 2;
    // Choose the lateral side that faces the player's half of a diagonal
    // lane; otherwise an enemy signature can put the lens behind its own row.
    const side = dx < 0 ? -1 : 1;
    return {
        position: [mx - dz * 8.6 * side - dx * 3, groundEffect ? 7.2 : 5.1, mz + dx * 8.6 * side - dz * 3] as const,
        look: [mx, groundEffect ? .65 : 1.5, mz] as const,
    };
}

/** Each mirrored pair has one forward and one reverse tile. The wall
 * closes behind the player, so the UV direction must agree at both ends
 * even after centring the landmark for an off-axis camera. */
export function showdownWallRepeat(panoramic: boolean): number {
    return panoramic ? 4 : 2;
}

/**
 * Horizontal texture offset that puts an authored backdrop's centre on the
 * resting camera's centre ray when that image is mirrored around a full
 * cylinder. The arena art is painted with one strong focal point (gate, crest,
 * glacier, volcano); repeating it without an offset put that focal point well
 * left of the floor seal in the broadcast shot.
 *
 * Three's cylinder UV starts at +Z and advances around Y. The wall point behind
 * the fight is opposite the camera, so its U coordinate comes from the inverse
 * camera vector. With MirroredRepeatWrapping, every half-integer in repeated
 * texture space is the image centre. We move the nearest one onto that ray,
 * keeping the adjustment below half a tile and preserving seamless action cuts.
 */
export function showdownBackdropOffset(cameraX: number, cameraZ: number, repeat: number): number {
    if (!Number.isFinite(repeat) || repeat <= 0) return 0;
    const angle = Math.atan2(-cameraX, -cameraZ);
    const u = ((angle / (Math.PI * 2)) % 1 + 1) % 1;
    const repeatedU = u * repeat;
    const nearestImageCentre = Math.round(repeatedU - 0.5) + 0.5;
    return nearestImageCentre - repeatedU;
}

/**
 * Vertical FOV for a viewport shape. Showdown used a fixed 48° at every aspect,
 * which on an upright phone leaves barely 22° of HORIZONTAL coverage — so an
 * impact effect could only be framed by dollying back past the arena's own
 * backdrop wall, and the containment clamp silently ate the difference. Opening
 * the lens on narrow viewports buys that coverage without leaving the shell.
 *
 * Portrait uses a higher master shot and a shifted optical centre to keep the
 * front line above the command deck. Its wider lens fits the formation inside
 * the arena shell without putting a near body against an extreme frame edge.
 */
export function showdownFov(aspect: number): number {
    const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
    const narrow = clamp01((1.2 - a) / 0.74);
    return 48 + narrow * 26;
}

/** A ward starts at the floor in front of the pet. Keep the camera near
 * chest height so that the close rim does not hide the animal or leave
 * the bottom of the shot. Protect sweeps wider as its petals fold. */
export function showdownWardFrame(radius: number, top: number, protect: boolean) {
    const span = radius * (protect ? 1.45 : 1.15);
    const focusY = top * .4;
    // Allow for the nearer edge in perspective and the width of the brush.
    return { focusY, lift: 1.55, horiz: span + top * .135 + .15, vert: focusY + .62 * span + .12 };
}

export function showdownPortraitComposition(aspect: number): number {
    return clamp01((0.95 - aspect) / 0.45);
}

// A ten-unit lane leaves the painted seal open for a rush. The leading
// fighters occupy the inside diagonal. Partners start two units deeper.
const PAIR_FRONT = 3.98;
const PAIR_REAR = 6.02;

/**
 * Four fighters need room on both sides of the attack line. The closer end
 * of each pair steps towards the seal so the other pet stays in view. Keep
 * the opposing lane mirrored and leave space for a complete wing stroke.
 */
export function showdownPairMark(laneX: number, baseline: number) {
    const x = laneX * 1.42;
    return [x, Math.sign(baseline) * (laneX * baseline > 0 ? PAIR_FRONT : PAIR_REAR)] as const;
}

/** A signature can hit the whole line. Start broadside on wide screens
 * and look down the lanes on a phone. Keep the lens on the player's side
 * as it pulls back from the release. Earth ruptures the floor, while
 * Lightning needs space for the forks above the victims. */
export function showdownSignatureCamera(aspect: number, elapsed: number, element: string, lanes: number, from?: Mark, to?: Mark) {
    const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
    const wide = clamp01((a - .84) / .85);
    const t = clamp01(elapsed);
    const ease = t * t * (3 - 2 * t);
    const ground = element === "Earth", sky = element === "Lightning";
    // The mirrored short diagonal points straight down a fixed three-quarter
    // lens. Look across that flight and leave the long one above its partners.
    const pair = lanes === 2 && !!from && !!to;
    const side = pair && from[0] < 0 ? -1 : 1;
    const cross = pair && Math.abs(from[0] - to[0]) > 2;
    const long = cross && from[0] * from[2] < 0;
    const open = !cross ? .99 : side < 0 ? 1.2 : long ? .69 : 1.405;
    const angle = .045 + (side * open - .045) * wide + (.06 + .11 * wide) * (ease - .5);
    const radius = 15.1 + (lanes === 2 ? .83 : .25 * wide) + ease * .6;
    const rise = pair ? .45 + wide * (side < 0 || long ? 2.1 : 1) : 0;
    const height = (ground ? 8.6 : sky ? 6.65 : 7.4) + (1 - wide) * 1.2 + ease * (ground ? .68 : -.35) + rise;
    // The left rear partner stands closer to the phone camera. Centre
    // the pair on both silhouettes and leave the third lane its full width.
    const left = lanes === 2 ? -.54 : 0;
    const halfWidth = lanes >= 3 ? .54 : lanes === 2 ? .515 : .4;
    return {
        position: [Math.sin(angle) * radius, height, Math.cos(angle) * radius] as const,
        look: [left + (.38 * side - left) * wide, ground ? 1.11 : sky ? 1.68 : 1.35, .67 - .31 * wide] as const,
        fov: Math.max(showdownFov(a) + (lanes === 2 ? 9 * wide * (1 - wide) : 0), 2 * Math.atan(halfWidth / Math.max(.32, a)) * 180 / Math.PI),
    };
}

/** The command tray changes the aspect of the stage. On a wide stage read
 * across both lanes. On small screens read from the player's side. */
export function showdownPairView(aspect: number, exchange: boolean) {
    const wide = clamp01((aspect - 1.06) / .76);
    const angle = .2 + wide * (exchange ? .85 : .78);
    // At intermediate angles the two inner fighters line up. Rise above
    // the near crest and leave space behind the outer bird's wing tips.
    const rise = 4 * wide * (1 - wide);
    const distance = 15.7 - wide * (exchange ? 2.14 : 3.64) + 1.06 * rise;
    return [
        Math.sin(angle) * distance,
        8.7 - wide * (exchange ? 1.95 : 3.8) + 1.23 * rise,
        Math.cos(angle) * distance,
    ] as const;
}

type Mark = readonly [number, number, number];

/** The rear left lead is two units nearer than its partner. Centre on the
 * two silhouettes, including the feathers behind the shoulder, as the
 * vertical composition takes over. The command tray has its own aspect. */
export function showdownPairOverview(aspect: number, exchange: boolean) {
    const p = showdownPortraitComposition(aspect);
    const [x, y, z] = showdownPairView(aspect, exchange);
    return {
        position: [x + (1.1 - x) * p, y + (10.9 - y) * p, z + (14 - z) * p] as const,
        look: [-.56 * p, 1.15, .55 + p * .65] as const,
    };
}

type CommandExtent = { upper: number; lower: number; left: number; right: number };

/** Project the planted shape of one fighter at its current mark. Include
 * the low side nearest the lens and the high edge furthest from it. The
 * overhead view can put the near foot well below the centre of its ring. */
export function showdownPairCommandExtent(
    band: CommandExtent,
    eye: Point3, look: Point3, fov: number, mark: Mark, id: string, arrivalLift = 0,
) {
    const shape = PET_RUSH_OUTLINE[id];
    if (!shape) return;
    const x = eye.x - look.x, y = eye.y - look.y, z = eye.z - look.z;
    const flat = Math.hypot(x, z);
    if (flat < .001) return;
    const range = ((eye.x - mark[0]) * x + (eye.z - mark[2]) * z) / flat;
    const lens = 2 * Math.tan(fov * Math.PI / 360);
    const floor = eye.y - mark[1];
    const crown = floor - shape[4] + (PET_RUSH_LIFT[id] ?? 0) - arrivalLift;
    const foot = range - shape[6];
    const tip = range + (crown >= 0 ? shape[5] : -shape[5]);
    band.lower = Math.max(band.lower, (floor * flat - foot * y) / (lens * (foot * flat + floor * y)));
    band.upper = Math.max(band.upper, (tip * y - crown * flat) / (lens * (tip * flat + crown * y)));

    // Tangents to the horizontal support circle at the highest resting
    // point enclose a full turn. A long tail on just one flank should
    // shift the view before it costs the other three fighters any scale.
    const length = Math.hypot(flat, y);
    const across = ((mark[0] - eye.x) * z - (mark[2] - eye.z) * x) / flat;
    const depth = (range * flat + crown * y) / length;
    const slope = flat / length;
    const radius = shape[5] + .01; // Allow one measurement step for motion between samples.
    const tangent = depth ** 2 - (radius * slope) ** 2;
    if (tangent <= 0 || depth <= 0) return;
    const half = radius * Math.sqrt(tangent + (across * slope) ** 2);
    band.left = Math.max(band.left, (half - across * depth) / (tangent * lens));
    band.right = Math.max(band.right, (half + across * depth) / (tangent * lens));
}

/** Hold headroom through the opening drop, including the small landing
 * rebound. The silhouette settles a little later than the root's descent.
 * Ease into the normal framing without following individual wing beats. */
export function showdownArrivalClearance(
    direction: Pick<PetSignaturePerformance, "entrance" | "entranceLift">, height: number, progress: number,
) {
    const arc = direction.entrance === "descent" ? .85 : direction.entrance === "vault" ? .62 : .44;
    const remaining = 1 - clamp01(progress);
    return height * (arc * direction.entranceLift + .07) * remaining * Math.sqrt(remaining);
}

/** The order deck already reserves the bottom of the canvas. Keep the four
 * silhouettes in the remaining space below the measured controls. The low
 * side view includes a taller near row than the overhead portrait view. */
export function showdownPairCommandFrame(aspect: number, height: number, header: number, band?: CommandExtent) {
    if (!(height > 0 && header > 0)) return { zoom: 1, offsetY: 0 };
    const wide = clamp01((aspect - 1.06) / .76);
    const upper = Math.max(.19 + .05 * wide, band?.upper ?? 0);
    const lower = Math.max(.27 + .13 * wide, band?.lower ?? 0);
    const top = Math.min(header, height * .52);
    const fit = (height - top - 14) / (height * (upper + lower));
    const width = band && aspect > 0 ? (band.left + band.right) / aspect : 0;
    const zoom = Math.max(.36, Math.min(1, fit, width ? .96 / width : 1));
    const offsetX = band && width ? Math.max(0, band.right * zoom / aspect - .48)
        - Math.max(0, band.left * zoom / aspect - .48) : 0;
    return { zoom, offsetX, offsetY: Math.round((height * (lower - upper) * zoom - top) / 2) };
}

/** Keep the whole lane in frame on a tall phone. The lens is already at
 * the arena wall in the overview. Give the approach and the return the
 * same horizontal coverage without changing the close-ups. */
export function showdownPairFieldFov(aspect: number, overview = false): number {
    const normal = showdownFov(aspect);
    if (!Number.isFinite(aspect) || aspect <= 0) return normal;
    return Math.max(normal, 2 * Math.atan((overview ? .44 : .48) / Math.max(.3, aspect)) * 180 / Math.PI);
}

/** The final beat shows the surviving side from the front. The camera
 * moves to their side of the action line, leaving planted feet alone. */
export function showdownWinnersCamera(marks: readonly Mark[], aspect: number, progress: number, radii: readonly (number | undefined)[] = []) {
    let left = Infinity, right = -Infinity, depth = 0;
    // Centre the combined outline. A bird unfolding its wings beside a
    // narrow partner needs more of the frame than the lane midpoint gives it.
    for (let i = 0; i < marks.length; i++) {
        const [x, , z] = marks[i];
        const radius = radii[i] ?? 2.1;
        left = Math.min(left, x - radius);
        right = Math.max(right, x + radius);
        depth += z;
    }
    const x = (left + right) * .5, z = depth / marks.length;
    const front = z > 0 ? -1 : 1;
    const single = marks.length === 1;
    const p = clamp01(progress);
    const ease = p * p * (3 - 2 * p);
    const angle = (single ? -Math.sign(x || front) : front) * (single ? .52 - .24 * ease : .41 - .14 * ease);
    const radius = (single ? 7.55 : 9.1) - ease * .65;
    const phone = showdownPortraitComposition(aspect);
    return {
        position: [x + radius * Math.sin(angle), 3.35 + phone * 4.1, z + front * radius * Math.cos(angle)] as const,
        look: [x, 1.91, z] as const,
        horiz: Math.max(2.65, (right - left) * .5 + .54),
    };
}

/** Move towards the face from the open side of the actor. The turn's clock
 * drives the push so pausing, replay and hit stop use the same pose. */
export function showdownWindupCamera(
    from: Mark, to: Mark, enemy: boolean, progress: number, variant: number, paired = false,
    bounds?: readonly [height: number, radius: number], oppositeRadius = 0,
) {
    const p = clamp01(progress);
    const ease = p * p * (3 - 2 * p);
    const side = Math.sign(from[0]) || (variant === 1 ? -1 : 1);
    const across = Math.abs(to[0] - from[0]) > 2;
    // The forward fighter's far shoulder opens onto the gap between the
    // partner and the diagonal rival. Look through that gap to keep the
    // caster's face and the first stroke clear of both silhouettes.
    const inside = paired && from[0] * from[2] > 0;
    const angle0 = paired ? (across ? .44 : .646) - ease * .108 : (across ? .38 : .89) - ease * .17;
    // On a tall phone the dolly backs past the opposite row. Allow for
    // the third animal's wing even if the cast crosses to the other lane.
    // Project its radius plus a clear view of the muzzle onto the baseline.
    const clearance = paired && oppositeRadius > 0
        ? Math.asin(Math.min(.57, (oppositeRadius + .77 + .19 * (bounds?.[1] ?? 0)) / (PAIR_FRONT + PAIR_REAR))) : 0;
    const angle = inside ? -1.125 - .031 * ease : Math.max(angle0, clearance * (1.04 - .04 * ease));
    // A near wing can open several units towards the lens. Fit the whole
    // windup once and keep the dolly smooth as the silhouette changes.
    const extra = Math.max(0, (bounds?.[0] ?? 0) * .5 - 1.35);
    const radius = inside ? 6.36 - ease * .34 + extra * 3.25 : 7.15 - ease * .72 + extra * 3.55;
    const height = inside ? 4.1 + variant * .25 + ease * .1 + extra * 1.7
        : 2.2 + variant * .34 + ease * .22 + extra;
    const dx = to[0] - from[0], dz = to[2] - from[2];
    const reach = .3 / Math.max(1, Math.hypot(dx, dz));
    return {
        position: [
            from[0] + side * Math.sin(angle) * radius,
            height,
            from[2] + (enemy ? 1 : -1) * Math.cos(angle) * radius,
        ] as const,
        look: [from[0] + reach * dx, 1.35 + extra, from[2] + reach * dz] as const,
        // Include the .3 lead towards the victim in the horizontal fit.
        horiz: bounds ? bounds[1] * 1.03 + .3 : 0,
    };
}

/** Frame the whole line of travel. Choose the open side of the active lane,
 * and look obliquely across it so the other pair remains in the distance. */
export function showdownExchangeCamera(from: Mark, to: Mark, aspect: number, progress: number, paired = false,
    paint?: ArenaDirection["paint"]) {
    const dx = to[0] - from[0], dz = to[2] - from[2];
    const mx = (from[0] + to[0]) * .5, mz = (from[2] + to[2]) * .5;
    const across = Math.abs(dx) > 2;
    const side = across ? -Math.sign(dx * dz) || 1 : Math.sign(mx) || 1;
    const wide = clamp01((aspect - .63) / .95);
    // For tall screens project roughly four world units across the frame.
    // A long diagonal can already be wider than that before the lens turns.
    const span = Math.max(1, Math.hypot(dx, dz));
    const narrow = Math.asin(Math.min(1, 3.9 / span)) - Math.atan2(Math.abs(dx), Math.abs(dz));
    // A low side view can put the idle pets in the line of fire.
    // On the long diagonal the nearer partner has room for a full
    // wingspan. Turn less to see past it, even during a low cast.
    // This also keeps a charging pet clear on the way to contact.
    const diagonal = paired && across;
    const short = diagonal && insidePairCrossing(from, to);
    const azimuth = diagonal ? (short ? .22 : .14) : across ? 1.02 : .94;
    const angle = narrow + wide * (azimuth - narrow) + (.045 + wide * .03) * clamp01(progress);
    const reach = span * .5;
    const distance = 9.8 + .58 * reach + 3.1 * (1 - wide) + (short ? 1.95 * wide : 0);
    // A partner in flight can sweep a wing well above a standing pet.
    // Keep even a low water jet visible on the long diagonal.
    const elevation = diagonal ? (short ? 8.35 : 13.4) : 5.25;
    // At full zoom a cast between the two rear marks hid the nearer
    // fighter's hind legs. Keep the push short there, and centre the
    // shot a little closer to the foreground in either attack direction.
    const long = paint && diagonal && Math.abs(dz) > PAIR_FRONT + PAIR_REAR;
    const sweep = paint ? Math.sin(Math.PI * clamp01(progress)) : 0;
    const width = clamp01((aspect - .57) / 1.03);
    const push = width * width * (3 - 2 * width);
    const advance = paint ? (.085 + (long ? -.04 : .15) * push) * (.74 + .26 * sweep) : 0;
    const low = paint === "wave" || paint === "tentacle";
    const focus = .35 + (short ? wide * 1.1 : long ? wide * 1.16 : 0);
    const height = 10.75 + (elevation - 10.75) * wide;
    return {
        position: [
            mx + side * Math.sin(angle) * distance * (1 - advance),
            height + (1.35 - height) * advance - (paint ? .68 * push : 0) - (low ? .44 * sweep : 0),
            mz + Math.cos(angle) * distance * (1 - advance) + focus * advance,
        ] as const,
        look: [mx, 1.35 + (low ? -.36 : paint === "feathers" ? .29 : 0) * sweep, mz + focus] as const,
    };
}

// On the short diagonal of a pair, both supporting pets line up with
// the camera. Use the same raised angle in both directions. The nearer
// crest passes under the shot and the other clears the impact above it.
function insidePairCrossing(from: Mark, to: Mark) {
    return from[0] * to[0] < 0 && Math.max(Math.abs(from[2]), Math.abs(to[2])) <= PAIR_FRONT;
}

/** Track the last stride from the defender's open flank. The origin of a
 * narrow release shot can cross the centre line as the lens opens. Using
 * that position to choose a side puts the other defender in front of a hit. */
export function showdownContactOffset(from: Mark, to: Mark, paired = false) {
    const dx = to[0] - from[0], dz = to[2] - from[2];
    if (paired && insidePairCrossing(from, to)) return [-4.85, 5.04, 5] as const;
    // A diagonal rush from the far side starts facing the player's row.
    // Cutting across to the other flank would take the lens through the
    // attacker. Stay on the same side of the action line from the first
    // stride to impact, looking past the defender's partner.
    if (paired && dz > 0 && Math.abs(dx) > 2) {
        // Through the centre slot there is no second fighter on the
        // inside of the diagonal. Step farther to the side so the
        // defender's rear feet stay in shot as the lens comes down.
        if (from[0] === 0 || to[0] === 0) return [-Math.sign(dx) * 6.6, 4.1, 4.1] as const;
        return [-Math.sign(dx) * 5.35, 4.1, 5.45] as const;
    }
    const length = Math.hypot(dx, dz) || 1;
    const ux = dx / length, uz = dz / length;
    const flank = Math.sign(to[0]) || -Math.sign(from[0]) || 1;
    const side = uz > 0 ? -flank : flank;
    return [-uz * 8.1 * side + ux * .64, 3.8, ux * 8.1 * side + uz * .64] as const;
}

/** Both the runner and the lens use the eased travel distance. A second
 * time filter would leave the camera behind a wing on the hit frame, then
 * orbit into the intended view after both pets had stopped. */
export function showdownRushCamera(from: Mark, to: Mark, runner: Mark, aspect: number, drive: number, nearHeight = 0) {
    // Use the open side for every crossing lane, including the outer
    // slots of a three-pet team. A duel along the centre is unchanged.
    const wide = showdownExchangeCamera(from, to, aspect, 0, true);
    const [dx, height, dz] = showdownContactOffset(from, to, true);
    const remaining = 1 - clamp01(drive);
    // Set up on the same side as the impact. Follow the shoulders on a
    // detour as well as a straight charge. The raised view at launch clears
    // the second pair. Ease down to the open flank as the gap closes.
    const x = (runner[0] + to[0]) * .5;
    const z = (runner[2] + to[2]) * .5;
    const span = Math.hypot(to[0] - runner[0], to[2] - runner[2]);
    const turn = remaining * .54;
    const dolly = 1 - remaining * .25;
    const rise = insidePairCrossing(from, to)
        ? Math.max(0, span - 4.6) * .82
        : Math.max(0, span - 3.8) * .9;
    const lift = rise * (1 - remaining);
    // A diagonal from the enemy's rear mark ends alongside our near
    // partner. Its shell or wings can eclipse the smaller runner. Start
    // the entire shot on the defender's open flank, high over the rear
    // row, and descend broadside while still looking from our half.
    const rearDiagonal = from[2] < -4.6 && to[2] > 4.6 && from[0] * to[0] < 0;
    const crest = clamp01((nearHeight - 2.65) / 1.75) * (1 - remaining);
    return {
        position: rearDiagonal ? [
            x + Math.sign(to[0]) * (7.6 + 1.4 * remaining - 1.6 * crest),
            5.4 + 6.95 * remaining + .33 * lift + 4.4 * crest,
            1.3 + 3.1 * remaining + 1.25 * crest,
        ] as const : [
            x + dx * dolly + (wide.position[0] - wide.look[0]) * turn,
            height + (wide.position[1] - height) * remaining + lift,
            z + dz * dolly + (wide.position[2] - wide.look[2]) * turn,
        ] as const,
        look: [x, 1.47 - remaining * .12, z] as const,
        horiz: Math.min(6.4, span * .5 + 2),
    };
}

/** See the attacker and the protector on opposite sides of the frame.
 * Looking along the outside of the bisector puts their ally upstage. A
 * short charge can pass close to that ally, so carry the real three marks
 * through to the same silhouette fit as a two-animal contact. */
export function showdownCoverCamera(actor: Mark, target: Mark, guard: Mark, aspect: number) {
    const ax = actor[0] - target[0], az = actor[2] - target[2];
    const gx = guard[0] - target[0], gz = guard[2] - target[2];
    const attack = Math.max(.01, Math.hypot(ax, az));
    const span = Math.max(.01, Math.hypot(gx, gz));
    const x = ax / attack + gx / span, z = az / attack + gz / span;
    const unit = Math.hypot(x, z);
    const distance = 6.1 + .44 * attack + .19 * span + 2.8 * (1 - clamp01(aspect));
    const mx = target[0] + ax * .38 + gx * .32, mz = target[2] + az * .38 + gz * .32;
    const side = unit < .05 ? az / attack : x / unit;
    const end = unit < .05 ? -ax / attack : z / unit;
    return {
        position: [mx + side * distance, 4.18 + .40 * attack + .18 * span, mz + end * distance] as const,
        look: [mx, 1.26, mz] as const,
    };
}

type Point3 = Readonly<{ x: number; y: number; z: number }>;
type RushFrame = { zoom: number; offsetX: number };

/** Lowest vertical lens shift that still sees the painted wall at the top
 * of the screen. A low angle on a tall phone can otherwise see over the
 * whole stadium. The furthest point of the rim along the camera's heading
 * bounds every ray across the top edge, including off-centre rush shots. */
export function showdownSkyInset(eye: Point3, focus: Point3, fov: number, zoom: number, ceiling = 16.4): number {
    const x = focus.x - eye.x, z = focus.z - eye.z;
    const flat = Math.hypot(x, z);
    const rise = ceiling - .1 - eye.y;
    if (!flat || rise <= 0) return -Infinity;
    const run = 19 - (eye.x * x + eye.z * z) / flat;
    const pitch = Math.atan2(focus.y - eye.y, flat);
    const room = Math.atan2(rise, run) - pitch;
    if (room >= Math.PI / 2) return -Infinity;
    return .5 * (1 - Math.tan(room) * zoom / Math.tan(fov * Math.PI / 360));
}

/** Once the lens reaches the arena wall, open it only as far as the two
 * silhouettes require. A rear feather can sit much closer to the lens
 * than either animal's centre. The offset keeps that extra space on the
 * correct side of the frame. */
export function showdownRushFrame(
    eye: Point3, focus: Point3, actor: Mark, defender: Mark,
    actorId: string, defenderId: string, aspect: number, fov: number,
    guard?: { at: Mark; id: string }, drive = 0,
): RushFrame {
    const rx = eye.x - focus.x, ry = eye.y - focus.y, rz = eye.z - focus.z;
    const flat = Math.hypot(rx, rz) || 1;
    const distance = Math.hypot(flat, ry);
    const ax = defender[0] - actor[0], az = defender[2] - actor[2];
    const half = Math.tan(horizontalFov(fov, aspect) * .5);
    const vertical = Math.tan(fov * Math.PI / 360);
    let verticalEdge = 0;

    function edge(at: Mark, id: string, facing: number) {
        const outline = PET_RUSH_OUTLINE[id];
        if (!outline) return 0;
        const [, , , , height, radius] = outline;
        const x = at[0] - eye.x, z = at[2] - eye.z;
        // Use the top of the silhouette. Some of the most distant tips
        // are raised back plates and crests, well above the shoulders.
        // A diving bird can be two units taller in flight. Its landing
        // frame should fit the extended talons and folded-down wings.
        const lift = facing > 0 ? clamp01(Math.sin(drive * Math.PI) * 1.48) : 0;
        const y = at[1] + height - (PET_RUSH_LIFT[id] ?? 0) * (1 - lift) - eye.y;
        const depth = Math.max(1, -(rx * x + ry * y + rz * z) / distance);
        // Looking down, the far rim projects highest. Once the crest
        // rises above the camera, the near rim can cross the top edge.
        const range = -(x * rx + z * rz) / flat;
        const rim = range + (y > 0 ? -radius : radius);
        const crest = (y * flat + rim * ry) / Math.max(distance, rim * flat - y * ry);
        // The near hind foot can leave a high diagonal shot even while
        // every crest is in frame. Use the low outline, as in the order view.
        const near = range - outline[6], floor = eye.y - at[1];
        const foot = (floor * flat - near * ry) / Math.max(distance, near * flat + floor * ry);
        verticalEdge = Math.max(verticalEdge, crest, foot);
        const width = (x * rz - z * rx) / flat;
        const side = Math.sign(width);
        // The edge plane passes through the camera. Project the measured
        // outline onto its normal, then refine the slope for the new edge.
        let slope = half;
        for (let i = 0; i < 2; i++) {
            const nx = side * rz / flat + slope * rx / distance;
            const nz = -side * rx / flat + slope * rz / distance;
            const across = Math.abs(nx * az - nz * ax);
            const back = -facing * (nx * ax + nz * az);
            const angle = Math.min(3, Math.atan2(across, back) * 6 / Math.PI);
            const index = Math.min(2, Math.floor(angle));
            const reach = outline[index] + (outline[index + 1] - outline[index]) * (angle - index);
            slope = (Math.abs(width) + reach * Math.hypot(nx, nz)) / depth;
        }
        return side * slope / half;
    }

    const a = edge(actor, actorId, 1), b = edge(defender, defenderId, -1);
    const c = guard ? edge(guard.at, guard.id, -1) : 0;
    const left = Math.max(.8, -a, -b, -c), right = Math.max(.8, a, b, c);
    const zoom = Math.min(1, 1.9 / Math.max(left + right, 2 * verticalEdge / vertical));
    // Three's offset is in fractions of the full width. Keep the optical
    // centre still whenever the existing view has enough space.
    const offsetX = Math.max(right * zoom - .95, Math.min(0, .95 - left * zoom)) * .5;
    return { zoom, offsetX };
}

export const SHOWDOWN_PORTRAIT_FRAMING = Object.freeze({
    position: [0, 15.5, 9] as const,
    opticalShift: 0.24,
});

/**
 * Distance at which `horiz` fits across the frame AND `vert` fits up it.
 *
 * Both are half-extents measured from the point the lens is aimed at. On a
 * landscape monitor height is usually the binding constraint; on a phone held
 * upright width is, by a wide margin — which is the whole reason this takes the
 * aspect rather than a tuned constant.
 */
export function fitDistance(horiz: number, vert: number, verticalFovDeg: number, aspect: number): number {
    const v = (Math.max(1, verticalFovDeg) * Math.PI) / 180;
    const h = horizontalFov(verticalFovDeg, aspect);
    const byWidth = horiz > 0 ? horiz / Math.max(1e-3, Math.sin(h / 2)) : 0;
    const byHeight = vert > 0 ? vert / Math.max(1e-3, Math.sin(v / 2)) : 0;
    return Math.max(byWidth, byHeight);
}

/**
 * How much room each kind of beat needs around the point being shot, in world
 * units. Sourced from the effect layer rather than guessed: `ShockRing` opens to
 * `0.7 + 4.6` ≈ 5.3 across the ground, a super cast shell sits at 2.6, and the
 * element particle beds throw 1.4–2.4 wide and rise as high as 3.8
 * (PetShowdownVfx3d). Heights are half-extents about the look point, which sits
 * near chest height, so they cover a tall pet plus its rising element work.
 */
export const SHOT_EXTENT = Object.freeze({
    /** Signature: shock ring at full extent plus the cast column above it. */
    super: { horiz: 5.9, vert: 3.4 },
    /** A landed heavy or a KO — ring, element bed and the recoil throw. */
    heavy: { horiz: 4.6, vert: 2.8 },
    /** A thrown attack: the bolt has to be readable in flight, not just landing. */
    ranged: { horiz: 4.2, vert: 2.6 },
    /** An ordinary contact hit: element bed and impact flash only. */
    normal: { horiz: 3.4, vert: 2.4 },
    /** Anticipation — nothing has spawned yet, so only the body matters. */
    windup: { horiz: 2.6, vert: 2.2 },
    /** Non-combat beats include a switch and the closing shot. */
    quiet: { horiz: 2.2, vert: 2.0 },
});

export type ShotWeight = keyof typeof SHOT_EXTENT;

/** Which extent budget a beat draws on. */
export function shotWeight(opts: {
    superMove: boolean;
    heavy: boolean;
    ranged: boolean;
    windup: boolean;
}): ShotWeight {
    if (opts.superMove) return "super";
    if (opts.windup) return "windup";
    if (opts.heavy) return "heavy";
    if (opts.ranged) return "ranged";
    return "normal";
}

/**
 * The half-extents that have to be visible around `centre`: this beat's effect
 * budget, widened so no body in the shot is cropped. `points` are the bodies
 * involved — on a lunge the caster ends up beside its victim, and letting the
 * lens sit tight enough to slice it in half is the same defect in miniature.
 *
 * A body's contribution is capped. Fighters can start twelve units apart,
 * and literally fitting both would demand a distance the arena shell cannot
 * contain, so the far one is allowed to sit at the frame edge rather than
 * dragging the lens into orbit.
 */
export function framedExtent(
    centre: readonly [number, number, number],
    points: readonly (readonly [number, number, number])[],
    weight: ShotWeight,
    maxBodySpread = 3.2,
): { horiz: number; vert: number } {
    const base = SHOT_EXTENT[weight];
    let spread = 0;
    for (const p of points) {
        spread = Math.max(spread, Math.hypot(p[0] - centre[0], p[2] - centre[2]));
    }
    return {
        horiz: Math.max(base.horiz, Math.min(spread, maxBodySpread) + 1.2),
        vert: base.vert,
    };
}
