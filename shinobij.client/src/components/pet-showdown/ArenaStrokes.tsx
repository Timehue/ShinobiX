import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { MathUtils, Vector3, type Color } from "three";
import type { VfxBeat, VfxPositions } from "../PetShowdownVfx";
import { createArenaStrokes, type ArenaStrokeFrame } from "../../lib/arena-strokes";
import { petPigment } from "../../lib/pet-painted-surface";
import { followsCaster } from "../../lib/arena-direction";
import { createPetMouthTracker } from "../../lib/pet-mouth-anchor";
import { showdownActionTargetId, showdownContactEffectKind, showdownProjectilePath } from "../../lib/showdown-contact-vfx";
import { showdownAttackRhythm, showdownCastGather, showdownCastRelease, showdownCoverPhase } from "../../lib/pet-showdown-choreography";
import { showdownBeatProgress } from "../../lib/showdown-playback";

/** The same camera, pose, contact clock and quality budget as the ultimate
 * effects. Read the posed socket after the mixer, including on a fresh mount. */
export function ArenaStrokes({ beatRef, posRef, radii, layers, castLight }: {
    beatRef: React.MutableRefObject<VfxBeat>;
    posRef: React.MutableRefObject<VfxPositions>;
    radii: ReadonlyMap<string, number>;
    layers: number;
    castLight?: (intensity: number, focus?: Vector3, edge?: Color, hot?: Color) => void;
}) {
    const art = useMemo(() => createArenaStrokes(layers, petPigment()), [layers]);
    const track = useMemo(() => createPetMouthTracker(), []);
    const pinion = useMemo(() => createPetMouthTracker(), []);
    const fallback = useMemo(() => new Vector3(), []);
    useEffect(() => art.dispose, [art]);
    useFrame(({ camera, scene }) => {
        art.clear();
        const beat = beatRef.current, event = beat.event, direction = beat.presentation?.arena;
        if (!direction || event?.t !== "action") return;
        const { paint, helper, assisted, protector, mending } = direction;
        if (paint) castLight?.(0);
        const melee = event.delivery === "melee";
        if (!paint && !helper && !assisted && !protector && !melee) return;
        const id = event.actorId;
        const target = assisted ?? showdownActionTargetId(event);
        const pos = posRef.current;
        const caster = pos.get(id), aim = target && pos.get(target);
        if (!caster || !aim) return;
        const rhythm = showdownAttackRhythm({ weight: event.weight, superMove: event.super, delivery: event.delivery, moveKind: event.moveKind });
        const progress = showdownBeatProgress(beat, performance.now());
        const start = showdownCastGather(rhythm);
        const release = paint === "tentacle" ? rhythm.dashStart : showdownCastRelease(rhythm);
        const { contact } = rhythm;
        const after = (progress - contact) / .24;
        if (progress < start || after >= 1) return;
        const travel = MathUtils.clamp((progress - release) / (contact - release), 0, 1);
        const gather = MathUtils.smoothstep(progress, start, release);
        const detached = !!paint && !followsCaster(paint) && progress >= release;
        const origin = track(scene, id, beat.startedAt, aim[0] - caster[0], aim[2] - caster[2], event, detached)
            ?? fallback.set(caster[0], caster[1] + 1.1, caster[2]);
        const wing = paint === "feathers"
            ? pinion(scene, id, beat.startedAt, aim[0] - caster[0], aim[2] - caster[2], { ...event, feather: true }, detached)
            : undefined;
        const primary = event.targets.find(t => t.id === target && !t.splash);
        const kind = showdownContactEffectKind(event.moveKind, primary);
        const landed = !!primary && kind !== null && kind !== "protect" && primary.damage > 0;
        const link: ArenaStrokeFrame["link"] = protector && travel > .13 ? "block"
            : mending ? "heal" : assisted && event.moveKind === "cover" ? "cover" : helper ? "bond" : undefined;
        let ally = link === "block" ? pos.get(protector!) : link === "bond" ? pos.get(helper!)
            : link === "heal" || link === "cover" ? [origin.x, origin.y - .91, origin.z] : undefined;
        if (link === "block" && ally && direction.intercept) {
            const step = showdownCoverPhase(progress, rhythm).distance;
            ally = [ally[0] + direction.intercept.x * step, ally[1], ally[2] + direction.intercept.z * step];
        }
        const path = paint && !assisted && !melee ? showdownProjectilePath(caster[0], caster[2], aim[0], aim[2],
            radii.get(id) ?? .82, radii.get(target!) ?? .82) : null;
        art.draw({
            direction, origin, wing, caster, aim: path ? [path.toX, aim[1], path.toZ] : aim, element: event.element,
            eye: camera.position, gather, travel, after, landed, ally, link,
            dash: melee ? MathUtils.clamp((progress - rhythm.dashStart) / (contact - rhythm.dashStart), 0, 1) : undefined,
        });
        if (paint && castLight && art.mesh.visible && after < .43) {
            const ink = art.mesh.material.uniforms;
            const run = MathUtils.smoothstep(travel, 0, .23);
            const strike = landed ? MathUtils.smoothstep(travel, .8, 1) : 0;
            const intensity = (.94 * gather + 2.7 * run + 5.2 * strike)
                * (1 - MathUtils.smoothstep(after, 0, landed ? .43 : .09));
            castLight(intensity, art.focus, ink.edge.value, ink.hot.value);
        }
    });
    return <primitive object={art.mesh} dispose={null} />;
}
