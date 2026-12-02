import type { FrontIdleDetail } from "../../components/SectorModelFigure";
import { prefersStandardSectorSprites } from "../../lib/sector-model-tier";

// Visible bounds of the original south-facing idle inside its packed cell, in percent.
// Each close-up is registered to that exact model revision.
const poses: Record<string, (Omit<FrontIdleDetail, "src"> & { standardBounds?: FrontIdleDetail["bounds"] }) | undefined> = {
    "tracker": { revision: "e9f7dcec0d5e990a94d958a5bfa22465c8bf247e14f92fae6640eab457fe1ad8", bounds: [0, 1.724, 97.727, 98.276], standardBounds: [3.333, 1.282, 90, 96.154] },
    "starter-one": { revision: "254aae38bf8e9848a324c439702bc4d0124640ef51cbccb5c21694df73210346", bounds: [6.25, 2.5, 87.5, 95] },
    "starter-two": { revision: "b159f9414e3d69d964d6686a498c01d0799eb09f9dafb0fabf0586b68963d71a", bounds: [7.143, 3.704, 89.286, 92.593] },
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
