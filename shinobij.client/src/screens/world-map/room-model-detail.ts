import type { FrontIdleDetail } from "../../components/SectorModelFigure";
import { prefersStandardSectorSprites } from "../../lib/sector-model-tier";

// Visible bounds of the original south-facing idle inside its packed cell, in percent.
// Each close-up is registered to that exact model revision.
const poses: Record<string, (Omit<FrontIdleDetail, "src"> & { standardBounds?: FrontIdleDetail["bounds"] }) | undefined> = {
    "tracker": { revision: "e9f7dcec0d5e990a94d958a5bfa22465c8bf247e14f92fae6640eab457fe1ad8", bounds: [0, 1.724, 97.727, 98.276], standardBounds: [3.333, 1.282, 90, 96.154] },
    "starter-one": { revision: "5619eb4d57577afa0fee1340fde368432c93dd3f669f7e330c8333b5ed8c8a21", bounds: [8.333, 2.5, 85.417, 94.167], standardBounds: [6.25, 2.5, 87.5, 93.75] },
    "starter-two": { revision: "ac729fa2cf32ca77f1a522428951dc9acd66aa279ad1f9bc4ee05bf37ed42800", bounds: [9.524, 3.252, 85.714, 91.87], standardBounds: [7.143, 3.704, 85.714, 92.593] },
    "merchant": { revision: "51cb26da5920f7175f68939f30ffbe1f00c3cf05af98758a9e51919e7f3b0edf", bounds: [3.704, 1.709, 92.593, 96.581], standardBounds: [0, 1.282, 97.222, 97.436] },
};

export function roomModelDetail(kind: string): FrontIdleDetail | undefined {
    const pose = poses[kind];
    return pose && { revision: pose.revision, bounds: pose.standardBounds && prefersStandardSectorSprites() ? pose.standardBounds : pose.bounds,
        src: "/coast-map/residents/" + kind + "-room-v1.webp" };
}

export function restoreLandscapePose(image: HTMLImageElement, detail: FrontIdleDetail | undefined, fallback?: string) {
    if (detail && fallback && image.getAttribute("src") === detail.src) image.src = fallback;
}
