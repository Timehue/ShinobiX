import { PET_CAST_SOCKETS } from '../../generated/pet-cast-sockets';
import { PET_FIELD_STRIKES } from '../../generated/pet-field-strikes';
import { fieldPetContact, petDirection } from '../../lib/field-pet-motion';
import { petCastVertex, type PetCastAction } from '../../lib/pet-cast-sockets';
import { strideProgress } from '../../lib/pet-attack-stride';
import { showdownCastRelease, type ShowdownAttackRhythm } from '../../lib/pet-showdown-choreography';

export interface RoadActor {
    id: string;
    home: number;
    x: number;
    feet: number;
    size: number;
}

const turn = Math.PI / 4;
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const fraction = (time: number, start: number, end: number) => clamp((time - start) / (end - start));

function alignment(actor: RoadActor, direction: number) {
    const pivot = fieldPetContact(actor.id, direction * turn);
    const start = fieldPetContact(actor.id, actor.home * turn);
    // Idle frames already centre the tile on the lane. Keep that same
    // support point as the painted silhouette turns under the camera.
    const edge = PET_FIELD_STRIKES[actor.id]?.[1 + 7 * 8 + direction];
    return { x: start.x - pivot.x, y: .97 - (edge ? edge / 1000 : pivot.y) };
}

export function roadSocket(actor: RoadActor, direction: number, action?: PetCastAction) {
    const skin = PET_CAST_SOCKETS[actor.id]?.[0];
    const surface = skin && action ? skin.indexOf(petCastVertex(skin, action), 1) : 0;
    const uv = PET_FIELD_STRIKES[actor.id]?.[1 + 8 * surface + direction];
    const delta = alignment(actor, direction);
    return uv ? {
        x: actor.x + ((uv & 255) / 255 - .5 + delta.x) * actor.size,
        y: actor.feet + ((uv >>> 8) / 255 - .97 + delta.y) * actor.size,
    } : { x: actor.x, y: actor.feet - actor.size * .45 };
}

export function roadApproach(actor: RoadActor, target: RoadActor) {
    const x = target.x - actor.x;
    const y = target.feet - actor.feet;
    // Compensate for the short depth of the painted stage.
    const direction = petDirection(Math.atan2(x, y * 1.7));
    const distance = Math.hypot(x, y * 1.7);
    const scale = clamp(target.size / actor.size, .74, 1.35);
    const gap = (actor.size * scale + target.size) * .24;
    const reach = distance ? clamp(1 - gap / distance) : 0;
    // In a head-on lane the near fighter can cover the entire defender.
    // Aim for the shoulder, then turn through the strike. Limit the offset
    // on a shallow stage so it stays within the painted heading.
    const side = Math.sign(x) || (actor.home === 4 ? 1 : -1);
    const faceOn = direction === 0 || direction === 4;
    const shoulder = faceOn ? Math.min(.58 * gap, .27 * distance * reach + Math.abs(x)) : 0;
    const advance = side * Math.min(Math.abs(x) * reach, Math.abs(x) - shoulder);
    const tiles = Math.hypot(advance, y * reach * 1.7) / (actor.size * (1 + scale) * .5);
    // Coils, flukes and wings do not have a planted walking stride.
    const length = (PET_FIELD_STRIKES[actor.id]?.[0] || 860) / 1000;
    const cycles = clamp(Math.round(tiles / clamp(length, .35, 1.3)), 1, 6);
    return { x: advance, y: y * reach, scale, cycles, direction, turnSide: y < 0 ? -side : side };
}

type Approach = ReturnType<typeof roadApproach>;

function turnPose(from: number, to: number, t: number, side: number) {
    const distance = (to - from + 8) % 8;
    const arc = distance === 4 ? 4 * side : distance > 4 ? distance - 8 : distance;
    const direction = (from + Math.round(arc * t) + 8) % 8;
    const moving = arc !== 0 && t > 0 && t < 1;
    return { direction, track: moving ? 1 : 0, column: moving ? Math.floor(t * 8) : 0 };
}

// Only take over the idle cycle for an actual gesture. A long spell can
// spend several seconds gathering power before the caster needs to turn.
export function roadGesture(rhythm: ShowdownAttackRhythm, melee: boolean, turning: boolean) {
    const { windupStart, dashStart, contactEnd, recoverEnd } = rhythm;
    const release = showdownCastRelease(rhythm);
    if (!melee) return {
        start: release - (turning ? .125 : .06), ready: release - .055,
        relax: release + .018, end: release + (turning ? .10 : .025),
    };
    return { start: turning ? windupStart : dashStart - .025, ready: dashStart, relax: contactEnd, end: recoverEnd };
}

/** The dash is on the Showdown contact clock. Columns advance with
 * ground distance. Turn before setting off on the homeward leg. */
export function roadStrikePose(actor: RoadActor, path: Approach, rhythm: ShowdownAttackRhythm, t: number, melee: boolean) {
    const { dashStart, contact, contactEnd, recoverEnd } = rhythm;
    const { home } = actor;
    const { direction, cycles } = path;
    const side = path.turnSide;
    const back = (direction + 4) % 8;
    const leave = contactEnd + (recoverEnd - contactEnd) * .1;
    const settle = recoverEnd - (recoverEnd - contactEnd) * .15;
    const turnAt = contact + (contactEnd - contact) * .45;
    const gesture = roadGesture(rhythm, melee, home !== direction);
    let pose = turnPose(home, direction, fraction(t, gesture.start, gesture.ready), side);
    let position = 0;
    if (!melee) {
        if (t >= gesture.relax) pose = turnPose(direction, home, fraction(t, gesture.relax, gesture.end), -side);
    } else if (t >= settle) {
        pose = turnPose(back, home, fraction(t, settle, recoverEnd), -side);
    } else if (t >= contact && t < leave) {
        position = 1;
        pose = t < turnAt
            ? { direction, track: 2, column: 2 + Math.floor(fraction(t, contact, turnAt) * 4) }
            : turnPose(direction, back, fraction(t, turnAt, leave), side);
    } else if (t >= dashStart) {
        const returning = t >= leave;
        const step = strideProgress(returning ? fraction(t, leave, settle) : fraction(t, dashStart, contact), returning);
        position = returning ? 1 - step : step;
        const stride = returning ? back : direction;
        pose = { direction: stride, track: step < 1 ? 2 : 0, column: (Math.floor(step * 8 * cycles) + (returning ? 0 : 2)) % 8 };
    }
    const shift = alignment(actor, pose.direction);
    return {
        ...pose, shift, row: pose.direction * 3 + pose.track,
        x: path.x * position, y: path.y * position, scale: 1 + (path.scale - 1) * position,
    };
}
