import type { DuelResult } from "./pet-duel-sim";
import { ATTACK_CONTACT_HOLD_TICKS, BODY_RECOIL_RECOVERY_TICKS, type WarfrontAttackCue } from "./pet-warfront-attack-causality";

/** Leave anticipation before launch, then land exactly on recorded contact. */
export function warfrontReleaseTick(tell: number, contact: number): number {
    return Math.max(0, contact <= tell ? contact - 6 : Math.floor(contact - Math.min(10, (contact - tell) * .6)));
}

export function warfrontDeliveryAt(cues: readonly Pick<WarfrontAttackCue, "tellTick" | "contactTick">[], tick: number) {
    const cue = cues.find(c => tick >= c.tellTick && tick <= c.contactTick + .5);
    if (!cue) return null;
    const release = warfrontReleaseTick(cue.tellTick, cue.contactTick);
    const windup = tick < release;
    return { motion: windup ? "windup" as const : "strike" as const,
        progress: Math.min(1, (tick - (windup ? cue.tellTick : release)) / Math.max(.5,
            windup ? release - cue.tellTick : cue.contactTick - release)) };
}

/** A finishing blow has no recorded recovery snapshots. Retain its
 * release through contact, then play the return before celebrating. */
export function warfrontLastStrike(state: string, tick: number, end: number) {
    if (state !== "strike" || tick < end + ATTACK_CONTACT_HOLD_TICKS) return;
    return Math.min(1, (tick - end - ATTACK_CONTACT_HOLD_TICKS) / BODY_RECOIL_RECOVERY_TICKS);
}

/** Melee contact can be just one replay tick. Finish retracting the
 * claw, beak or fist on the recovery beat, even if a frame skips directly
 * there. Ranged gestures release on the projectile clock instead. */
export function warfrontGestureReach(motion: string, progress: number, ranged: boolean) {
    const ease = (from: number, to: number) => {
        const t = Math.max(0, Math.min(1, (progress - from) / (to - from)));
        return t * t * (3 - 2 * t);
    };
    if (motion === "windup") return ease(ranged ? .49 : .29, 1);
    if (motion === "strike") return ranged ? 1 - ease(.23, 1) : 1;
    if (motion === "recover" && !ranged) return 1 - ease(0, .66);
    return 0;
}

type RigPhase = { state: string; start: number; end: number };
export type WarfrontRigTrack = Array<RigPhase | null>;

/** Index the actual state durations once per replay, using sampleActorInto's
 * half-tick boundary. Fast and slow pets both play the complete anticipation
 * inside their own windup, instead of letting the clip outrun the battle. */
export function warfrontRigTrack(result: DuelResult, actorId: string): WarfrontRigTrack {
    const states = result.snapshots.map(snapshot => snapshot.actors.find(actor => actor.id === actorId)?.state);
    const track: WarfrontRigTrack = new Array(states.length).fill(null);
    for (let start = 0; start < states.length;) {
        let end = start + 1;
        while (end < states.length && states[end] === states[start]) end++;
        const state = states[start];
        if (state === "windup" || state === "strike" || state === "recover" || state === "stagger") {
            track.fill({ state, start: Math.max(0, start - .5), end: end - .5 }, start, end);
        }
        start = end;
    }
    return track;
}

export function warfrontRigPhase(track: WarfrontRigTrack, tick: number, motion: string): number | undefined {
    const phase = track[Math.max(0, Math.min(track.length - 1, Math.ceil(tick - .5)))];
    if (!phase || phase.state !== motion) return undefined;
    return Math.max(0, Math.min(1, (tick - phase.start) / Math.max(.5, phase.end - phase.start)));
}

/** Find the action being performed from the replay clock alone. A seek
 * directly into recovery must select the same technique as continuous play.
 * Only a contiguous strike/recovery belongs to the previous contact. */
export function warfrontGestureAt<T extends Pick<WarfrontAttackCue, "tellTick" | "contactTick">>(
    cues: readonly T[], track: WarfrontRigTrack, tick: number, motion: string,
): T | undefined {
    const direct = cues.find(c => tick >= c.tellTick && tick <= c.contactTick + .5);
    if (direct) return direct;
    const phase = track[Math.ceil(tick - .5)];
    if (!phase || phase.state !== motion) return undefined;
    if (motion === "windup") {
        // Snapshot poses change half a tick before the matching event.
        return cues.find(c => c.tellTick >= phase.start && c.tellTick <= tick + .5 && c.contactTick >= tick);
    }
    const strike = motion === "recover" ? track[Math.floor(phase.start)] : phase;
    if (strike?.state !== "strike") return undefined;
    return cues.find(c => c.contactTick >= strike.start && c.contactTick < strike.end);
}

/** Travel follows the path even with a live target. Casts and reactions plant
 * the feet and retain combat facing; this never changes simulation state. */
export function warfrontTravelFacing(moving: boolean, speed: number, state: string): boolean {
    return moving && speed > .05 && state !== "windup" && state !== "strike"
        && state !== "recover" && state !== "dodge" && state !== "stagger" && state !== "dead";
}

export const createWarfrontWeight = () => ({ vx: 0, vz: 0, pitch: 0, roll: 0 });

/** Bounded centre-of-mass lean, never a root translation. The replay clock
 * owns acceleration and settling, so pause/reduced motion cannot drift. */
export function stepWarfrontWeight(weight: ReturnType<typeof createWarfrontWeight>, vx: number, vz: number,
    dt: number, moving: boolean, reset = false): void {
    if (reset) { Object.assign(weight, { vx, vz, pitch: 0, roll: 0 }); return; }
    if (dt <= 0) return;
    const gain = 1 - Math.exp(-10 * Math.min(dt, .1));
    const x = moving ? (vx - weight.vx) / dt * .004 : 0;
    const z = moving ? (vz - weight.vz) / dt * .004 : 0;
    const limit = Math.min(1, .085 / Math.max(.001, Math.hypot(x, z)));
    weight.pitch += (z * limit - weight.pitch) * gain;
    weight.roll += (-x * limit - weight.roll) * gain;
    weight.vx = vx; weight.vz = vz;
}

type Crossing = {
    x: number; z: number; dx: number; dz: number; length: number; steps: number;
    path: number; launch: number; flight: number; landing: number; retreat: boolean;
};

const shortAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** A retreat is a backwards bound. Keep the face towards the fight. A
 * flanking pet turns in the air and lands already watching its target. */
function headings(path: number, start: number, finish: number, steps: number, length: number) {
    const delta = shortAngle(finish - start);
    const midpoint = start + delta / 2;
    const retreat = Math.cos(path - midpoint) < 0;
    const along = path + (retreat ? Math.PI : 0);
    const bias = Math.max(-.72, Math.min(.72, shortAngle(along - midpoint)));
    // A hit can cut the crossing down to a fraction of a cell. Avoid a
    // turn out and back inside a single frame. Reserve the largest turns
    // for the change of opponent, rather than also banking into the path.
    const bank = steps > 1 ? .86 : .42 * Math.min(1, length / 3.2) * (1 - Math.abs(delta) / Math.PI);
    const flight = midpoint + bias * bank;
    return { path, launch: start, flight, landing: start + delta, retreat };
}

function airborneTurn(phase: number) {
    const t = Math.max(0, Math.min(1, (phase - .11) / .78));
    // Ease at toe-off and touchdown, with a steady turn between them.
    const edge = Math.min(t, 1 - t), ramp = .13;
    const turn = (edge < ramp ? edge * edge / (2 * ramp) : edge - ramp / 2) / (1 - ramp);
    return t <= .5 ? turn : 1 - turn;
}

/** A dash can last longer than its state, for example when the pet is hit
 * mid-stride. Index the actual straight runs between turns and stops once.
 * Snapshot Y is ground depth. The rig uses Y for height and Z for depth. */
export function warfrontCrossings(result: DuelResult, actorId: string) {
    const path = result.snapshots.map(frame => frame.actors.find(p => p.id === actorId));
    const track: (Crossing | undefined)[] = new Array(path.length);
    for (let start = 0; start + 1 < path.length;) {
        const a = path[start], b = path[start + 1];
        if (!a || !b || (a.x === b.x && a.y === b.y)) { start++; continue; }
        const x = b.x - a.x, z = b.y - a.y;
        let end = start + 1;
        while (end + 1 < path.length) {
            const p = path[end]!, q = path[end + 1];
            if (!q) break;
            const u = q.x - p.x, v = q.y - p.y;
            const dot = x * u + z * v;
            // Allow for the quantized diagonal steps in a recorded replay.
            if (dot <= 0 || Math.abs(x * v - z * u) > .08 * dot) break;
            end++;
        }
        const last = path[end]!;
        const dx = last.x - a.x, dz = last.y - a.y;
        const length = Math.hypot(dx, dz);
        // Usually one push per cell. Use a second push on long manoeuvres,
        // with the count independent of haste, playback rate or frame rate.
        const steps = Math.max(1, Math.round(length / 4));
        const pathYaw = Math.atan2(dx, dz);
        const bearing = (p: typeof last) => Math.hypot(p.faceX, p.faceY) > .01 ? Math.atan2(p.faceX, p.faceY) : pathYaw;
        const angles = headings(pathYaw, bearing(a), bearing(last), steps, length);
        track.fill({ x: a.x, z: a.y, dx, dz, length, steps, ...angles }, start, end);
        start = end;
    }
    return track;
}

export const createCrossingPose = () => ({ distance: 0, time: 0, steps: 1, heading: 0, angle: 0, retreat: false });

/** Sample the same interpolated point as the visible root. A paused frame,
 * a seek and a dropped frame all put the feet on the same ground marks. */
export function warfrontStrideInto(track: ReturnType<typeof warfrontCrossings>, tick: number,
    point: { x: number; z: number }, scale: number, out: ReturnType<typeof createCrossingPose>) {
    const path = track[Math.floor(tick)];
    if (!path) return undefined;
    const along = (point.x - path.x) * path.dx + (point.z - path.z) * path.dz;
    out.time = Math.max(0, Math.min(1, along / (path.length * path.length)));
    out.distance = path.length * scale;
    out.steps = path.steps;
    out.retreat = path.retreat;
    const progress = out.time * path.steps;
    const takeoff = airborneTurn(progress);
    const touch = airborneTurn(progress + 1 - path.steps);
    const centre = path.steps === 1 ? 4 * takeoff * (1 - takeoff) : 0;
    out.heading = path.launch + (path.flight - path.launch) * takeoff + (path.landing - path.flight) * touch
        + centre * (path.flight - (path.launch + path.landing) / 2);
    out.angle = shortAngle(path.path - out.heading);
    return out;
}

/** Seconds to toe-off, capped at the longest time a standing turn can
 * take. A one-tick pause between runs is a plant, not a new shuffle. */
export function warfrontTurnWindow(track: ReturnType<typeof warfrontCrossings>, tick: number, rate: number) {
    for (let i = Math.ceil(tick); i < track.length && i - tick <= .21 * rate; i++) {
        if (track[i]) return (i - tick) / rate;
    }
    return Infinity;
}

/** The parent may lean with acceleration only while the paws are clear.
 * Damping the parent through landing would roll the planted prints. */
export function warfrontBankWeight(stride?: ReturnType<typeof createCrossingPose>) {
    if (!stride) return 0;
    const phase = airborneTurn(stride.time * stride.steps % 1);
    return 4 * phase * (1 - phase);
}

/** Four poses from the same skinned crossing as the live rigs. Reverse
 * their order for a backstep. A planted frame bridges successive bounds. */
export function warfrontStrideCell(stride: ReturnType<typeof createCrossingPose>) {
    const t = stride.time * stride.steps % 1;
    const phase = stride.retreat ? 1 - t : t;
    if (phase < .06 || phase >= .94) return 0;
    return phase < .255 ? 4 : phase < .5 ? 5 : phase < .745 ? 6 : 7;
}
