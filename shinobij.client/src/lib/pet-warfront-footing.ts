import type { Object3D } from "three";

// Enough for the crab as well as the six-legged rigs. The outline is
// another copy of the skeleton, so admit only the first joint of each name.
export const WARFRONT_MAX_FEET = 8;

export const isPetFoot = (name: string) => /_(paw|foot)[LR]$/.test(name);

export function collectWarfrontFeet(body: Object3D) {
    const feet = new Map<string, Object3D>();
    body.traverse(joint => {
        const { name } = joint;
        if (feet.size < WARFRONT_MAX_FEET && !feet.has(name)
            && isPetFoot(name) && "isBone" in joint && joint.isBone) feet.set(name, joint);
    });
    return [...feet.values()];
}

/** Paw joints sit a little above the pads. Narrow the contact as a foot
 * lifts, fading it out well before the apex. Wings and hands never create
 * a mark at head height. */
export function warfrontFootContact(y: number, height: number) {
    if (!(height > 0) || !Number.isFinite(y)) return 0;
    const t = Math.max(0, Math.min(1, (y / height - .073) / .082));
    return 1 - t * t * (3 - 2 * t);
}
