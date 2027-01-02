import { AnimationClip, QuaternionKeyframeTrack } from "three";
import { PET_PAINT_REVISION } from "../generated/pet-travel";

// Keep rig identity and texture/geometry revisions independent. Both the
// loader and preloader must use the same key, even for the smaller battle rig.
export function paintedPetUrl(url: string) {
    return url.startsWith("/pet-models/") ? url + (url.includes("?") ? "&" : "?") + "paint=" + PET_PAINT_REVISION : url;
}

// Preserve the entire recorded bank, including each technique. The travel
// cycles are supplementary takes fitted to the new contact points. Give the
// selected cycles their usual names without touching the loader's shared list.
export function companionAnimations(bank: readonly AnimationClip[]): AnimationClip[] {
    const trails = new Map(bank.filter(clip => clip.name.startsWith("trail_"))
        .map(clip => [clip.name.slice(6), clip]));
    // The standing coil is part of the pose, not the bind mesh. The
    // recorded actions animate the parent sockets, leaving the nine new
    // vertebrae straight. Carry the resting curve under those actions.
    const idle = trails.get("idle");
    const coil = idle?.tracks.some(t => t.name === "tail_flex_9.quaternion")
        ? idle.tracks.filter(t => /^tail_(?:flex_)?\d+\.quaternion$/.test(t.name))
            .map(t => new QuaternionKeyframeTrack(t.name, [0], t.values.slice(0, 4))) : [];
    return bank.filter(clip => !clip.name.startsWith("trail_")).map(clip => {
        const next = trails.get(clip.name);
        if (next) return new AnimationClip(clip.name, next.duration, next.tracks, next.blendMode);
        if (!coil.length || !clip.tracks.some(t => t.name.startsWith("bank_"))) return clip;
        const missing = coil.filter(t => !clip.tracks.some(key => key.name === t.name));
        return missing.length ? new AnimationClip(clip.name, clip.duration, [...clip.tracks, ...missing], clip.blendMode) : clip;
    });
}
