export type ShowdownContactOutcome = "hit" | "block" | "miss";

/** Keep the painting inside the contact shot. Its widest frame is a
 * 1.15-unit disc that grows to 1.17 times its initial scale. */
export function showdownImpactPaint(burst: number, melee: boolean, signature: boolean) {
    const limit = signature ? 2.02 : melee ? 1.42 : 1.64;
    const scale = Math.min(limit, burst * (melee ? .56 : .68));
    return { scale, height: Math.max(1, scale * .68 + .04) };
}

interface ContactTarget { damage: number; guarded: boolean; heal?: number; applied?: string; conditionApplied?: boolean }

/** Aim is independent of damage: a dodged primary can leave only splash
 * entries. Older scripts can recover a primary hit, never a splash victim. */
export function showdownActionTargetId(event: { targetId?: string; targets: readonly { id: string; splash?: boolean }[] }): string | undefined {
    return event.targetId ?? event.targets.find(target => !target.splash)?.id;
}

/** The engine omits dodged targets. A present zero-damage target without a
 * rider is a shield absorption, even when the pet was not holding Guard. */
export function showdownContactOutcome(target: ContactTarget | undefined): ShowdownContactOutcome {
    if (!target || target.applied === "failed") return "miss";
    if (target.guarded || target.applied === "protect") return "block";
    return target.damage > 0 || (target.heal ?? 0) > 0 || !!target.applied ? "hit" : "block";
}

/** Impact paint and the mechanic accent must show what actually landed.
 * Protect prevents on-hit riders, so a blocked burn must not paint flames. */
export function showdownContactEffectKind(moveKind: string, target: ContactTarget | undefined): string | null {
    if (!target) return null;
    const outcome = showdownContactOutcome(target);
    if (outcome === "miss") return null;
    // Guard can reduce damage to zero without stopping the condition.
    // Immunity can instead stop the condition while leaving the hit intact.
    if (target.conditionApplied === true) return moveKind;
    if (target.conditionApplied === false) return target.damage > 0 ? "damage" : "protect";
    if (outcome === "block" && target.damage === 0 && !(target.heal ?? 0)) return "protect";
    return moveKind;
}

/** Release/arrival sit outside the silhouettes, instead of inside the models.
 * Compress the offsets for very close endpoints so a shot cannot reverse. */
export function showdownProjectilePath(fromX: number, fromZ: number, toX: number, toZ: number, attackerRadius: number, defenderRadius: number) {
    const dx = toX - fromX, dz = toZ - fromZ;
    const distance = Math.hypot(dx, dz);
    const start = Math.max(0, attackerRadius) + 0.12, end = Math.max(0, defenderRadius) + 0.12;
    const scale = Math.min(1, Math.max(0, distance - 0.1) / (start + end));
    const ux = distance ? dx / distance : 0, uz = distance ? dz / distance : 1;
    return {
        fromX: fromX + ux * start * scale, fromZ: fromZ + uz * start * scale,
        toX: toX - ux * end * scale, toZ: toZ - uz * end * scale,
        dx: ux, dz: uz,
    };
}

/** A breath plume fades before its mesh ends. Put that transparent edge
 * inside the target so the painted tip meets the surface during recoil.
 * Dodges and blocks keep the original aim. Solid projectiles stop at it. */
export function showdownPlumeAim(edge: number, center: number, approach: number): number {
    const t = Math.max(0, Math.min(1, (approach - .65) / .35));
    return edge + (center - edge) * .68 * t * t * (3 - 2 * t);
}

/** Sample the same flight arc at a fixed distance behind its head. Unlike a
 * frame-history trail, its length and curvature survive 30/60/144 Hz playback. */
export function showdownProjectileSample(
    path: { fromX: number; fromY?: number; fromZ: number; toX: number; toZ: number },
    progress: number, arc: number, lag = 0,
    result = { x: 0, y: 0, z: 0, progress: 0 },
) {
    const length = Math.hypot(path.toX - path.fromX, path.toZ - path.fromZ);
    const p = Math.max(0, Math.min(1, progress) - Math.max(0, lag) / Math.max(0.001, length));
    result.x = path.fromX + (path.toX - path.fromX) * p;
    result.y = 1.2 + ((path.fromY ?? 1.2) - 1.2) * (1 - p) + Math.sin(p * Math.PI) * arc;
    result.z = path.fromZ + (path.toZ - path.fromZ) * p;
    result.progress = p;
    return result;
}
