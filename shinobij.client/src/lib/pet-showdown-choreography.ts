import { PET_CONTACT_DEPTH } from "../generated/pet-windup-bounds";
import type { PetCombatModelProfile } from "./pet-3d-models";
import { petDuelAttackRhythm } from "./pet-duel-presentation";
import { strideProgress } from "./pet-attack-stride";
import { petTechniqueStyle, petTechniqueTake, type PetTechniqueStyle } from "./pet-technique-pose";

export type ShowdownPerformanceVariant = 0 | 1 | 2;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const smoothstep = (value: number): number => {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
};

const PROFILE_RADIUS: Readonly<Record<PetCombatModelProfile, number>> = {
    quadruped: 0.46,
    biped: 0.36,
    // A reaching talon extends in front of the chest. Allow the leading
    // wing to pass beside the defender instead of folding into its face.
    avian: 0.53,
    serpentine: 0.52,
    heavy: 0.5,
};

/** Conservative ground-plane half-depth for contact choreography. It is
 * intentionally derived from the certified presentation height rather than
 * mesh bounds: bounds change while wings, tails, and attack clips articulate,
 * whereas the contact lane must stay deterministic across replay and capture. */
export function showdownBodyRadius({
    targetHeight = 2.1,
    profile = "quadruped",
    rarity = "common",
    presentationScale = 1,
}: {
    targetHeight?: number;
    profile?: PetCombatModelProfile;
    rarity?: string;
    presentationScale?: number;
}): number {
    return clamp(targetHeight * PROFILE_RADIUS[profile] * showdownRarityScale(rarity) * presentationScale, 0.62, 1.58);
}

/** The production renderer's visual rarity scale, shared with its footprint and
 * audit data so the contact solver cannot use a smaller body than the player sees. */
export function showdownRarityScale(rarity: string): number {
    return rarity === "mythic" ? 1.13 : rarity === "legendary" ? 1.07 : rarity === "rare" ? 1.02 : 1;
}

/** The attacker reaches beyond its resting silhouette during the strike pose. */
export function showdownStrikeReach(attackerRadius: number, strikeDrive = 1): number {
    return clamp(attackerRadius * 0.42 * clamp(strikeDrive, 0.82, 1.48), 0.3, 0.82);
}

// Extension belongs to the striking pose. Enlarging the resting radius
// instead would also widen every bystander's collision corridor.
const COILED_STRIKERS = new Set(["standard-11", "rare-6", "rare-11", "legendary-7",
    "legendary-18", "mythic-11", "starter-water-l"]);

export function showdownCoiledStriker(visualId: string | undefined): boolean {
    return !!visualId && COILED_STRIKERS.has(visualId);
}

export function showdownStrikeExtension(visualId: string | undefined, radius: number, talons: boolean): number {
    if (showdownCoiledStriker(visualId)) return Math.min(.89, radius * .65);
    return talons ? Math.min(.24, radius * .16) : 0;
}

/** Resting body + authored strike reach meets the defender's surface. A thin
 * seam avoids z-fighting without making a tackle stop visibly in empty air.
 * Never cap the sum: a maximum gap can put the largest bodies inside each other. */
export function showdownContactGap(attackerRadius: number, defenderRadius: number, strikeDrive = 1, extension = 0): number {
    return attackerRadius + showdownStrikeReach(attackerRadius, strikeDrive) + extension + defenderRadius + 0.06;
}

type ContactDepth = Readonly<{ attack: number; guard: number }>;

/** Long animals can reach well past their standing radius. Use the actual
 * contact poses for the two active pets. Bystanders still use their standing
 * footprint for path finding, even if a charged strike extends a talon. */
export function showdownContactDepth(actor: string | undefined, target: string | undefined, limb: boolean,
    move?: { moveName: string; moveKind: string }, take?: PetTechniqueStyle): ContactDepth | undefined {
    if (!actor || !target || !Object.hasOwn(PET_CONTACT_DEPTH, actor) || !Object.hasOwn(PET_CONTACT_DEPTH, target)) return;
    const reaches = PET_CONTACT_DEPTH[actor];
    const guard = PET_CONTACT_DEPTH[target][0];
    if (!move) return { attack: reaches[limb ? 2 : 1], guard };
    // Use the same take as the mixer. A forward bite and a sideways
    // rake can differ by a quarter of an arena unit on the same animal.
    const clip = petTechniqueTake(take ?? petTechniqueStyle(move.moveName, false, move.moveKind));
    const slot = clip === "bite" ? 4 : clip === "swipe" ? 5 : clip === "slam" ? 6 : 3;
    return { attack: (limb ? reaches[slot + 4] : undefined) ?? reaches[slot], guard };
}

export function showdownMeleeContact(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    attackerRadius: number,
    defenderRadius: number,
    strikeDrive = 1,
    reach: number | ContactDepth = 0,
): Readonly<{ x: number; z: number; impactX: number; impactZ: number; travel: number; gap: number }> {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const distance = Math.hypot(dx, dz);
    const gap = typeof reach === "number"
        ? showdownContactGap(attackerRadius, defenderRadius, strikeDrive, reach)
        : reach.attack + reach.guard;
    if (distance < 0.001) return { x: fromX, z: fromZ, impactX: fromX, impactZ: fromZ, travel: 0, gap };
    const travel = Math.max(0, distance - gap);
    const x = fromX + dx / distance * travel;
    const z = fromZ + dz / distance * travel;
    // Anchor the spark to the target's facing surface, including close starts
    // where the root has no room to travel. It must never overshoot the target.
    const impactAdvance = typeof reach === "number"
        ? distance - Math.min(defenderRadius + .03, distance * .5)
        : distance - (distance < gap ? Math.min(reach.guard, distance * .5) : reach.guard);
    return {
        x,
        z,
        impactX: fromX + dx / distance * impactAdvance,
        impactZ: fromZ + dz / distance * impactAdvance,
        travel,
        gap,
    };
}

export interface ShowdownPathPoint { x: number; z: number }
export interface ShowdownTravelRoute {
    points: readonly ShowdownPathPoint[];
    length: number;
}

/** Presentation anchor for a Beast Seal handoff. The reserve is released into
 *  the outgoing companion's exact field slot instead of travelling from the
 *  offstage bench to a newly chosen position. */
export interface ShowdownSwitchCue {
    position: [number, number, number];
    role: "seal" | "release";
}
export interface ShowdownMeleeRoute extends ShowdownTravelRoute {
    impactX: number;
    impactZ: number;
    detoured: boolean;
}

type ShowdownObstacle = ShowdownPathPoint & { radius: number };

function clearRoute(points: readonly ShowdownPathPoint[], radius: number, obstacles: readonly ShowdownObstacle[]): boolean {
    return points.slice(1).every((b, i) => obstacles.every(obstacle =>
        showdownSegmentClearance(points[i], b, obstacle) >= radius + obstacle.radius + 0.08 - 1e-9));
}

/** Round a corner only when every resulting swept segment remains clear. */
function travelRoute(points: readonly ShowdownPathPoint[], radius: number, obstacles: readonly ShowdownObstacle[]): ShowdownTravelRoute {
    const distinct = points.filter((point, i) => !i || Math.hypot(point.x - points[i - 1].x, point.z - points[i - 1].z) > 1e-6);
    let rounded = distinct;
    for (const trim of [1.1, 0.55, 0.275]) {
        const candidate = [distinct[0]];
        for (let i = 1; i < distinct.length - 1; i++) {
            const a = distinct[i - 1], corner = distinct[i], b = distinct[i + 1];
            const incoming = Math.hypot(corner.x - a.x, corner.z - a.z);
            const outgoing = Math.hypot(b.x - corner.x, b.z - corner.z);
            const cut = Math.min(trim, incoming * 0.45, outgoing * 0.45);
            const entry = { x: corner.x + (a.x - corner.x) * cut / incoming, z: corner.z + (a.z - corner.z) * cut / incoming };
            const exit = { x: corner.x + (b.x - corner.x) * cut / outgoing, z: corner.z + (b.z - corner.z) * cut / outgoing };
            candidate.push(entry);
            for (let sample = 1; sample <= 16; sample++) {
                const t = sample / 16, s = 1 - t;
                candidate.push({ x: s * s * entry.x + 2 * s * t * corner.x + t * t * exit.x, z: s * s * entry.z + 2 * s * t * corner.z + t * t * exit.z });
            }
        }
        if (distinct.length > 1) candidate.push(distinct[distinct.length - 1]);
        if (clearRoute(candidate, radius, obstacles)) { rounded = candidate; break; }
    }
    return { points: rounded, length: rounded.slice(1).reduce((sum, b, i) => sum + Math.hypot(b.x - rounded[i].x, b.z - rounded[i].z), 0) };
}

/** Reserves use the clear space behind their team instead of cutting through
 * the other field slots. The exchange is staged so incoming/outgoing paths
 * are never occupied at the same time. */
export function showdownReserveRoute(from: ShowdownPathPoint, to: ShowdownPathPoint, radius: number, obstacles: readonly ShowdownObstacle[], side: "player" | "enemy"): ShowdownTravelRoute {
    if (clearRoute([from, to], radius, obstacles)) return travelRoute([from, to], radius, obstacles);
    const sign = side === "player" ? 1 : -1;
    const back = sign * Math.max(sign * from.z, sign * to.z, ...obstacles.map(o => sign * o.z + radius + o.radius + 0.3));
    const corridor = [from, { x: from.x, z: back }, { x: to.x, z: back }, to];
    return travelRoute(clearRoute(corridor, radius, obstacles) ? corridor : [from], radius, obstacles);
}

/** A short acceleration/deceleration ramp leaves a steady gallop between. */
export function showdownTravelProgress(progress: number): number {
    const p = clamp(progress, 0, 1), ramp = 0.16, rate = 1 / (1 - ramp);
    if (p < ramp) return rate * p * p / (2 * ramp);
    if (p > 1 - ramp) return 1 - rate * (1 - p) * (1 - p) / (2 * ramp);
    return rate * (p - ramp / 2);
}

export const SHOWDOWN_SWITCH_TIMING = Object.freeze({ exitEnd: 0.44, entryStart: 0.5, entryEnd: 0.92, reinforcementStart: 0.14 });

/** Swept-disc clearance, not just endpoint spacing: diagonal attacks can
 * otherwise pass through a large team-mate while stopping short of the foe. */
export function showdownSegmentClearance(a: ShowdownPathPoint, b: ShowdownPathPoint, obstacle: ShowdownPathPoint): number {
    const dx = b.x - a.x, dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq ? clamp(((obstacle.x - a.x) * dx + (obstacle.z - a.z) * dz) / lengthSq, 0, 1) : 0;
    return Math.hypot(obstacle.x - a.x - dx * t, obstacle.z - a.z - dz * t);
}

/** Short recoil and dodge offsets stop at the first neighbour's footprint. */
export function showdownReactionPosition(
    from: ShowdownPathPoint,
    to: ShowdownPathPoint,
    radius: number,
    obstacles: readonly (ShowdownPathPoint & { radius: number })[],
): ShowdownPathPoint {
    const dx = to.x - from.x, dz = to.z - from.z;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq < 1e-10) return from;
    let limit = 1;
    for (const obstacle of obstacles) {
        const ox = from.x - obstacle.x, oz = from.z - obstacle.z;
        const clearance = radius + obstacle.radius + 0.08;
        const c = ox * ox + oz * oz - clearance * clearance;
        const b = ox * dx + oz * dz;
        if (b >= 0) continue; // Moving away from this neighbour.
        if (c <= 0) { limit = 0; continue; }
        const discriminant = b * b - lengthSq * c;
        if (discriminant < 0) continue;
        limit = Math.min(limit, Math.max(0, (-b - Math.sqrt(discriminant)) / lengthSq));
    }
    return { x: from.x + dx * limit, z: from.z + dz * limit };
}

/** Prefer a straight approach, then a shallow bend around the nearest
 * shoulder. Root motion and impact effects follow the same route. */
export function showdownMeleeRoute(
    from: ShowdownPathPoint,
    to: ShowdownPathPoint,
    attackerRadius: number,
    defenderRadius: number,
    obstacles: readonly (ShowdownPathPoint & { radius: number })[],
    strikeDrive = 1,
    reach: number | ContactDepth = 0,
    approach = 0,
): ShowdownMeleeRoute {
    const direct = showdownMeleeContact(from.x, from.z, to.x, to.z, attackerRadius, defenderRadius, strikeDrive, reach);
    const clear = (points: readonly ShowdownPathPoint[]) => clearRoute(points, attackerRadius, obstacles);
    const finish = (points: ShowdownPathPoint[], impact: typeof direct, detoured: boolean) => ({
        ...travelRoute(points, attackerRadius, obstacles), detoured,
        impactX: impact.impactX, impactZ: impact.impactZ,
    });
    const straight = [from, { x: direct.x, z: direct.z }];
    // A hunter can take an outside line even on an open floor. Try its
    // preferred shoulder, then mirror it, then yield to the normal corridor
    // search. Test the entire swept body in both directions of travel.
    if (approach && direct.travel > 1.25) {
        const dx = (direct.x - from.x) / direct.travel, dz = (direct.z - from.z) / direct.travel;
        const offset = clamp(approach, -.21 * direct.travel, .21 * direct.travel);
        for (const side of [offset, -offset]) {
            const turn = { x: from.x + dx * direct.travel * .48 - dz * side, z: from.z + dz * direct.travel * .48 + dx * side };
            const strike = showdownMeleeContact(turn.x, turn.z, to.x, to.z, attackerRadius, defenderRadius, strikeDrive, reach);
            const line = [from, turn, { x: strike.x, z: strike.z }];
            if (strike.travel > .3 && clear(line)) return finish(line, strike, true);
        }
    }
    if (clear(straight)) return finish(straight, direct, false);

    // Stay close to the diagonal. Moving the midpoint past a teammate's
    // shoulder lets even a long animal turn into contact in one smooth arc.
    // The final leg determines both the facing and the point of impact.
    if (direct.travel > .01) {
        const dx = (direct.x - from.x) / direct.travel;
        const dz = (direct.z - from.z) / direct.travel;
        for (const offset of [.2, -.2, .35, -.35, .5, -.5, .75, -.75]) {
            const bend = {
                x: (from.x + direct.x) * .5 - dz * offset,
                z: (from.z + direct.z) * .5 + dx * offset,
            };
            const strike = showdownMeleeContact(bend.x, bend.z, to.x, to.z, attackerRadius, defenderRadius, strikeDrive, reach);
            const via = [from, bend, { x: strike.x, z: strike.z }];
            if (clear(via)) return finish(via, strike, true);
        }
    }

    // If both shoulders are blocked, cross the centre aisle only when
    // there is room for a forward step after the last turn.
    const frontal = showdownMeleeContact(to.x, from.z, to.x, to.z, attackerRadius, defenderRadius, strikeDrive, reach);
    const sign = Math.sign(from.z - to.z);
    const middleZ = (from.z + to.z) * .5 + sign * .4;
    const aisle = [from, { x: from.x, z: middleZ }, { x: to.x, z: middleZ }, { x: frontal.x, z: frontal.z }];
    if ((middleZ - frontal.z) * sign > .01 && clear(aisle)) return finish(aisle, frontal, true);

    // No corridor in a custom formation. Hold position and play the attack.
    return finish([from], direct, true);
}

/** Arc-length sampling makes different corridors take the same attack beat.
 * Tangents are supplied so a detour turns its body along the actual dash. */
export function showdownRoutePoint(route: ShowdownTravelRoute, progress: number): ShowdownPathPoint & { dx: number; dz: number } {
    let remaining = route.length * clamp(progress, 0, 1);
    let tangent = { dx: 0, dz: 1 };
    for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1], b = route.points[i];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 0.00001) continue;
        tangent = { dx: (b.x - a.x) / length, dz: (b.z - a.z) / length };
        if (remaining <= length || i === route.points.length - 1) {
            const t = Math.min(1, remaining / length);
            return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length };
        }
        remaining -= length;
    }
    return { ...route.points[route.points.length - 1], ...tangent };
}

export interface ShowdownAttackRhythm {
    /** First authored anticipation frame; earlier time remains the living idle. */
    windupStart: number;
    /** Melee root travel begins here. Ranged attacks keep charging instead. */
    dashStart: number;
    /** Authoritative contact/release point shared by playback and VFX. */
    contact: number;
    /** End of the held contact pose. */
    contactEnd: number;
    /** End of visible recovery; the remaining beat is a settle breath. */
    recoverEnd: number;
    /** Skeletal animation pace for this presentation weight. */
    attackPace: number;
}

/**
 * One attack clock for the production Showdown renderer. It deliberately
 * consumes both anticipationShare and contactShare from the duel presentation
 * policy: body travel, cast release, impact side effects, and painted VFX must
 * not each invent a different strike frame.
 */
export function showdownAttackRhythm({
    weight,
    superMove,
    delivery,
    moveKind,
}: {
    weight: "light" | "normal" | "heavy";
    superMove: boolean;
    delivery: "melee" | "ranged" | "self";
    moveKind?: string;
}): Readonly<ShowdownAttackRhythm> {
    const damageProxy = superMove ? 1 : weight === "heavy" ? 0.7 : weight === "light" ? 0.08 : 0.36;
    const authored = petDuelAttackRhythm(damageProxy, superMove, moveKind === "crush");
    const contact = clamp(
        (delivery === "ranged" ? 0.4 : 0.35) + authored.anticipationShare * (delivery === "ranged" ? 0.55 : 0.72),
        0.48,
        0.6,
    );
    // Start gathering earlier to make room for the footfalls. The hit
    // and the hold keep their recorded positions on the battle clock.
    const melee = delivery === "melee";
    const dashStart = melee ? contact - (weight === "light" ? .245 : .26) : contact;
    const windupStart = melee ? Math.max(.105, dashStart - authored.anticipationShare * .65)
        : clamp(contact - authored.anticipationShare - (delivery === "ranged" && !superMove ? .081 : 0), 0.16, 0.38);
    const contactEnd = clamp(contact + authored.contactShare * 0.45, contact + 0.07, 0.76);
    const recoveryShare = melee ? .32 : superMove ? 0.16 : weight === "heavy" ? 0.19 : weight === "light" ? 0.24 : 0.22;
    return Object.freeze({
        windupStart,
        dashStart,
        contact,
        contactEnd,
        recoverEnd: clamp(contactEnd + recoveryShare, contactEnd + 0.12, 0.94),
        attackPace: superMove ? 0.55 : weight === "heavy" ? 0.75 : weight === "light" ? 1.3 : 1,
    });
}

/** Move the root along the same distance curve as the supporting limbs. */
export function showdownMeleeDrive(progress: number, rhythm?: Pick<ShowdownAttackRhythm, "dashStart" | "contact" | "contactEnd" | "recoverEnd">): number {
    const dashStart = rhythm?.dashStart ?? 0.32;
    const contact = rhythm?.contact ?? 0.5;
    const contactEnd = rhythm?.contactEnd ?? 0.68;
    const recoverEnd = rhythm?.recoverEnd ?? 0.92;
    if (progress < dashStart) return 0;
    if (progress < contact) return strideProgress((progress - dashStart) / Math.max(0.001, contact - dashStart), false);
    if (progress < contactEnd) return 1;
    if (progress < recoverEnd) return 1 - strideProgress((progress - contactEnd) / Math.max(0.001, recoverEnd - contactEnd), true);
    return 0;
}

/** Phase sampling follows the beat, including its contact freeze. This lets a
 * full anticipation/recovery take fit both normal and fast playback. */
export function showdownAttackPhase(progress: number, rhythm: ShowdownAttackRhythm, melee: boolean, signatureElement?: string): number {
    const strike = melee ? rhythm.contact : showdownCastRelease(rhythm);
    const gather = melee ? rhythm.windupStart : showdownCastGather(rhythm);
    if (melee && progress >= rhythm.dashStart && progress < strike) {
        return clamp((progress - rhythm.dashStart) / (strike - rhythm.dashStart), 0, 1);
    }
    const start = progress < strike ? gather : progress < rhythm.contactEnd ? strike : rhythm.contactEnd;
    const end = progress < strike ? (melee ? rhythm.dashStart : strike) : progress < rhythm.contactEnd ? rhythm.contactEnd : rhythm.recoverEnd;
    const phase = clamp((progress - start) / Math.max(0.001, end - start), 0, 1);
    if (!signatureElement || melee || progress >= rhythm.contactEnd) return phase;

    // Signatures last 6.4 seconds. Settle into the brace, then accelerate
    // through the last part of the throw. The same bones reach the same
    // release, contact and recovery windows at every playback speed.
    const force = signatureElement === "Lightning" ? 3.2 : signatureElement === "Earth" ? 2.8
        : signatureElement === "Fire" ? 2.4 : signatureElement === "Wind" ? 2 : 1.4;
    return phase + force * phase * (1 - phase) * (progress < strike ? .54 - phase : .16);
}

/** Begin the weight shift before the visible charge. The release and
 * damage frames keep their original timing. */
export function showdownCastGather(rhythm: ShowdownAttackRhythm): number {
    return rhythm.windupStart * .32;
}

export function showdownCastRelease(rhythm: ShowdownAttackRhythm): number {
    return rhythm.windupStart + (rhythm.contact - rhythm.windupStart) * 0.46;
}

/** Throw from the shoulder late in the windup. The hand is already
 * drawing back by the time the projectile connects across the ring. */
export function showdownFistExtension(progress: number, rhythm: ShowdownAttackRhythm): number {
    const release = showdownCastRelease(rhythm);
    const swing = (release - showdownCastGather(rhythm)) * .36;
    const back = release + (rhythm.contact - release) * .27;
    return smoothstep((progress - release + swing) / swing)
        * (1 - smoothstep((progress - back) / (rhythm.contactEnd - back)));
}

/** Open the beak as the charge builds.
 * Hold through the release, then relax during the authored recovery. */
export function showdownCastExtension(progress: number, rhythm: ShowdownAttackRhythm): number {
    const start = rhythm.windupStart;
    return smoothstep((progress - start) / Math.max(.001, showdownCastRelease(rhythm) - start))
        * (1 - smoothstep((progress - rhythm.contactEnd) / Math.max(.001, rhythm.recoverEnd - rhythm.contactEnd)));
}

/** Lift both feet while gathering a ranged talon technique. The leading
 * foot holds its pose through launch so the projectile clears the toes. */
export function showdownTalonCastReach(progress: number, rhythm: ShowdownAttackRhythm): number {
    const release = showdownCastRelease(rhythm);
    const extend = smoothstep((progress - rhythm.windupStart) / Math.max(.001, release - rhythm.windupStart));
    const fold = smoothstep((progress - rhythm.contact) / Math.max(.001, rhythm.recoverEnd - rhythm.contact));
    return .87 * extend * (1 - fold);
}

/** Channel builds before release and collapses as the projectile leaves. */
export function showdownChargeEnvelope(progress: number, rhythm: ShowdownAttackRhythm, melee = false): number {
    // A physical strike carries a glint up to contact. At that instant
    // the contact spark takes over, even through hit-stop.
    if (melee) {
        const start = rhythm.windupStart;
        return smoothstep((progress - start) / Math.max(.01, rhythm.dashStart - start))
            * (1 - smoothstep((progress - rhythm.contact) / .025));
    }
    const release = showdownCastRelease(rhythm);
    return smoothstep((progress - (rhythm.windupStart - 0.08)) / Math.max(0.01, release - rhythm.windupStart + 0.08))
        * (1 - smoothstep((progress - release) / 0.055));
}

/** A retreat is a single backward bound with a planted landing. Heavy bodies
 * stay low; birds and light paws clear the floor. No displacement at contact. */
export function showdownRecoveryLift(progress: number, profile: PetCombatModelProfile, travel: number): number {
    const p = clamp(progress, 0, 1);
    const height = profile === "heavy" ? 0.18 : profile === "avian" ? 0.48 : profile === "serpentine" ? 0.12 : 0.32;
    return Math.sin(Math.PI * p) ** 2 * height * Math.min(1, Math.max(0, travel) / 2);
}

const PROFILE_RECOIL: Readonly<Record<PetCombatModelProfile, number>> = {
    quadruped: 0.92,
    biped: 1,
    avian: 1.16,
    serpentine: 0.82,
    heavy: 0.58,
};

/** Root displacement behind the skeletal stagger. Larger and lighter bodies
 * travel differently while remaining close enough to their assigned lane. */
export function showdownReactionRecoil(
    impactPower: number,
    profile: PetCombatModelProfile,
    ageMs: number,
): number {
    const power = clamp((impactPower - 0.4) / 0.85, 0, 1);
    const attack = smoothstep(clamp(ageMs / 95, 0, 1));
    const release = 1 - smoothstep(clamp((ageMs - 130) / 390, 0, 1));
    return power * PROFILE_RECOIL[profile] * 0.78 * attack * release;
}

const dodgeDuration = (profile: PetCombatModelProfile) => profile === "heavy" ? 520 : profile === "avian" ? 400 : 450;

export function showdownDodgePhase(ageMs: number, profile: PetCombatModelProfile = "quadruped"): number {
    return clamp(ageMs / dodgeDuration(profile), 0, 1);
}

export function showdownDodgeOffset(ageMs: number, profile: PetCombatModelProfile = "quadruped", variant: ShowdownPerformanceVariant = 0): number {
    const arc = Math.sin(Math.PI * showdownDodgePhase(ageMs, profile));
    const range = profile === "heavy" ? 0.72 : profile === "serpentine" ? 1.04 : profile === "avian" ? 1.28 : 0.96;
    return arc * range * (variant === 1 ? -1 : 1);
}

/** Choose the landing mark once. Clamping every frame would leave the
 * feet moving against a neighbour while the body was already at rest. */
export function showdownDodgeLanding(from: ShowdownPathPoint, faceX: number, faceZ: number,
    radius: number, obstacles: readonly ShowdownObstacle[], profile: PetCombatModelProfile,
    variant: ShowdownPerformanceVariant, agility: number) {
    const range = showdownDodgeOffset(dodgeDuration(profile) / 2, profile, variant) * clamp(agility, .86, 1.18);
    function side(amount: number) {
        const point = showdownReactionPosition(from, { x: from.x - faceZ * amount, z: from.z + faceX * amount }, radius, obstacles);
        const x = point.x - from.x, z = point.z - from.z;
        return { x, z, faceX, faceZ, distance: Math.hypot(x, z), angle: -Math.sign(amount) * Math.PI / 2 };
    }
    const first = side(range);
    if (first.distance >= Math.abs(range) * .8) return first;
    const other = side(-range);
    return first.distance >= other.distance ? first : other;
}

function laneSide(a: ShowdownPathPoint, b: ShowdownPathPoint, p: ShowdownPathPoint): number {
    return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
}

/** The defender steps into the lane and hands the remaining distance to
 * the ward. Leave enough room for the protected animal and the entire
 * incoming charge, even when the two arrive on the same frame. */
export function showdownCoverReach(from: ShowdownPathPoint, ally: ShowdownObstacle, radius: number,
    attacker: ShowdownObstacle, route?: ShowdownMeleeRoute) {
    const dx = ally.x - from.x, dz = ally.z - from.z;
    const ax = attacker.x - ally.x, az = attacker.z - ally.z;
    const cut = 1.2 / Math.max(.1, Math.hypot(ax, az));
    const x = dx + ax * cut, z = dz + az * cut;
    const length = Math.max(.001, Math.hypot(x, z));
    // A full bound can cover half the lane. Keep the protected pet visible beyond the ward.
    const distance = Math.min(2.72, Math.hypot(dx, dz) * .52);
    const path = route?.points;
    for (let span = distance; span >= .14; span -= .08) {
        const end = { x: from.x + x * span / length, z: from.z + z * span / length };
        if (showdownSegmentClearance(from, end, ally) < radius + ally.radius + .15) continue;
        const safe = radius + attacker.radius + .07;
        if (showdownSegmentClearance(from, end, attacker) < safe) continue;
        let clear = true;
        if (path) for (let i = 1; i < path.length; i++) {
            const a = path[i - 1], b = path[i];
            // A hit lane can approach either end or pass through the middle.
            const crosses = laneSide(a, b, from) * laneSide(a, b, end) < 0 && laneSide(from, end, a) * laneSide(from, end, b) < 0;
            if (crosses || showdownSegmentClearance(a, b, from) < safe || showdownSegmentClearance(a, b, end) < safe
                || showdownSegmentClearance(from, end, a) < safe || showdownSegmentClearance(from, end, b) < safe) {
                clear = false;
                break;
            }
        }
        if (clear) return { x: end.x - from.x, z: end.z - from.z, distance: span };
    }
    return undefined;
}

export function showdownCoverPhase(at: number, rhythm: ShowdownAttackRhythm) {
    const back = at > rhythm.contactEnd;
    const start = back ? rhythm.contactEnd : rhythm.windupStart * .53;
    const end = back ? .96 : rhythm.contact - .048;
    const time = strideProgress(clamp((at - start) / (end - start), 0, 1), false);
    return { back, time, distance: back ? 1 - time : time };
}

export function showdownDodgeStep(phase: number, angle: number) {
    const back = phase >= .5;
    const time = strideProgress(phase * 2 - (back ? 1 : 0), false);
    return { time, angle: back ? -angle : angle, amount: back ? 1 - time : time };
}

/** Presentation age pauses while hit-stop owns the contact frame, keeping root
 * recoil synchronized with the frozen skeletal reaction. */
export function showdownReactionAge(now: number, hitAt: number, hitStopUntil: number): number {
    if (hitAt <= 0) return Number.POSITIVE_INFINITY;
    const frozen = Math.max(0, Math.min(now, hitStopUntil) - hitAt);
    return Math.max(0, now - hitAt - frozen);
}

/** Stable three-way take selection. Identity—not wall-clock time—chooses a
 * pet's cadence, so replays and screenshot tests remain deterministic. */
export function showdownPerformanceVariant(identity: string): ShowdownPerformanceVariant {
    let hash = 2166136261;
    for (let i = 0; i < identity.length; i += 1) {
        hash ^= identity.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (Math.abs(hash) % 3) as ShowdownPerformanceVariant;
}

export interface ShowdownCinematicImpulse {
    lensDegrees: number;
    hitStopMs: number;
    slowMotionMs: number;
    slowScale: number;
}

/** Damage-aware cinematography shared by regular, signature, and finishing
 * hits. This affects presentation time only; authoritative combat is untouched. */
export function showdownCinematicImpulse({
    damageFraction,
    superMove,
    killingBlow,
    lightning,
}: {
    damageFraction: number;
    superMove: boolean;
    killingBlow: boolean;
    lightning: boolean;
}): ShowdownCinematicImpulse {
    const weight = clamp(damageFraction * 2.5 + (superMove ? 0.35 : 0) + (killingBlow ? 0.45 : 0), 0, 1);
    const hitStop = (95 + weight * 235) * (lightning ? 1.35 : 1);
    return {
        lensDegrees: weight * (killingBlow ? 7.5 : superMove ? 5.8 : 3.8),
        hitStopMs: killingBlow ? Math.max(640, hitStop) : superMove ? Math.max(260, hitStop) : hitStop,
        slowMotionMs: killingBlow ? 920 : superMove ? 440 : weight > 0.72 ? 260 : 0,
        slowScale: killingBlow ? 0.28 : superMove ? 0.48 : 0.68,
    };
}
