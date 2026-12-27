import { peerStandingKind } from "./peer-standing-kind";
import type { PlayerModel } from "./player-model";
import { prefersStandardSectorSprites } from "./sector-model-tier";

// The same first pose is visible while either resolution of the full cycle decodes.
export type TerrainStarter = { folder: string; standing: string; revision: string;
    /** Where the feet meet the ground in the standing picture, as a share of its width and height. */
    foot: readonly [x: number, y: number] };

/** The fighter fills this many map units in a moving frame, and this share of the standing picture. */
export const TERRAIN_STARTER_HEIGHT = 88.7, TERRAIN_STARTER_STILL = .92;

function outfit(folder: string, still: string, standard: string, detailed: string, foot: readonly [number, number]) {
    const standing = folder + still;
    return {
        standard: { folder, standing, foot, revision: standard },
        detailed: { folder, standing, foot, revision: detailed },
    };
}

const one = outfit("/sector-starters/one/",
    "dc6efbfc0f3954a10d6f2db3ed8ffe527df417c4720bc9a5a84e6d58bb8e7dee.webp",
    "f5d40e0fd1ec8047332acebc6b32e2a5d3cb44e7158ac98072b2311e799659d4",
    "b70301245712424b1a07509c57e3cee1fdd4cc0579930f901d3a2a0a5070cba0", [.33, .925]);
const two = outfit("/sector-starters/two/",
    "5b12d95279f4c28946e62678145a3c5920ab047163229e0f4f536d634cb83399.webp",
    "a95a43b5a3adc880088d345de92595a8e0cc0882ea9f443b85262401580f532a",
    "d7b1158fb68d46c569585c0b6f4d3bf0fff3169d256339cdf4e883ed2f33bd04", [.292, .92]);

/** Only the outdoor player markers opt in. Residents sometimes arrive with a
 * starter portrait, but use their own appearance once the roster is loaded. */
export function terrainStarter(kind: string, accountName: string, equipped?: PlayerModel,
    enabled = true): TerrainStarter | undefined {
    if (!enabled || equipped) return;
    const name = peerStandingKind(accountName, kind);
    const art = name === "starter-one" ? one : name === "starter-two" ? two : undefined;
    return prefersStandardSectorSprites() ? art?.standard : art?.detailed;
}
