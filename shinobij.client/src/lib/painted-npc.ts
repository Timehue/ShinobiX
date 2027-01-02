import versions from "../data/painted-npcs.json" with { type: "json" };
import { cinderholdBattleModels } from "./cinderhold-battle-models";
import type { PlayerModel } from "./player-model";
import type { SectorModel } from "./sector-model-manifest";
import type { SpriteClip } from "./sector-pose-delivery";
import { prefersStandardSectorSprites } from "./sector-model-tier";
import { playerGaitTilesPerSecond, sectorGaitTilesPerSecond } from "../../../shared/sector-gait-rates";

export type PaintedNpc = keyof typeof versions;

/** A reserved resident may appear in presence with their own saved model.
 * Keep a player's equipment, including a different model on the same account. */
export function paintedNpcKind(kind: string, equipped?: PlayerModel): PaintedNpc | undefined {
    if (!Object.hasOwn(versions, kind)) return;
    if (equipped && "cinderhold-" + cinderholdBattleModels[equipped.assetId + equipped.version] !== kind) return;
    return kind as PaintedNpc;
}

export const npcRevision = (kind: PaintedNpc) => versions[kind];

function page(kind: PaintedNpc, sheet: string) {
    return "/world-figures/painted/" + sheet + "/" + kind + ".webp?v=" + npcRevision(kind);
}

export const npcIdleUrl = (kind: PaintedNpc) => page(kind, "idle");
// Leave room between gestures. A blink is much shorter than a breath.
const rests: Partial<Record<PaintedNpc, { period: number; times: number[] }>> = {
    "bell-wraith": { period: 1.8, times: [0, .45, .9, 1.35] },
    "ember-fox": { period: 3.7, times: [0, 1.8, 2.08, 2.22] },
    "hollow-hound": { period: 3.4, times: [0, 1.1, 1.52, 2.07] },
    "raiju-storm-hound": { period: 3.65, times: [0, 1.35, 1.78, 2.3] },
    riftspawn: { period: 3.9, times: [0, 1.38, 1.92, 2.5] },
};
const idleCount = (kind: PaintedNpc) => rests[kind]?.times.length ?? 1;
// The idle paintings stand about 132 px tall inside the 144 px cell.
// Fit the body to the map's name anchor, leaving out the transparent headroom.
export const npcStage = { cell: 144, body: 132, feet: 139, mapWidth: 1620 } as const;
/** Crown to sole of a standing person, in 1080-map pixels. */
export const PAINTED_NPC_HEIGHT = npcStage.body * 1080 / npcStage.mapWidth;
export const npcIdleBytes = (kind: PaintedNpc) => 5 * idleCount(kind) * npcStage.cell ** 2 * 4;

export const facingFor = (dx: number, dy: number) => (Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) + 8) % 8;

/** The still and animated renderers address the same painted view. */
export function npcIdleFrame(kind: PaintedNpc, view: number) {
    const count = idleCount(kind);
    return { firstCell: Math.min(view, 8 - view) * count, cols: count === 1 ? 5 : count, count };
}

/** Five camera angles from south to north. Western views turn the corresponding
 * eastern painting over and exchange the leading foot halfway through the loop. */
export function npcCell(first: number, phase: number, count: number, reflected: boolean) {
    return first + (reflected && count === 8 ? (phase + 4) % 8 : phase);
}

export function paintedNpcModel(kind: PaintedNpc, playerGaits = false, standard = prefersStandardSectorSprites()): SectorModel {
    const { cell, feet, mapWidth } = npcStage;
    const idle = npcIdleUrl(kind);
    const count = idleCount(kind);
    const motion = page(kind, standard ? "motion-1x" : "motion");
    // Both resolutions use the 144 px stage, including the shared idle page.
    // The travel clock measures in 1080-map pixels, just like the road paths.
    const rates = playerGaits ? playerGaitTilesPerSecond : sectorGaitTilesPerSecond;
    const loop = (firstCell: number, gait: "walk" | "run", distance: number): SpriteClip => ({
        url: motion, firstCell, cols: 8, count: 8, cell: [cell, cell],
        origins: Array.from({ length: 8 }, () => [-cell / 2, -feet]),
        speed: rates[gait] * 135, period: distance / (rates[gait] * 90),
    });
    const banks = Array.from({ length: 8 }, (_, view) => {
        const row = Math.min(view, 8 - view);
        return {
            idle: { url: idle, ...npcIdleFrame(kind, view), cell: [cell, cell],
                origins: Array.from({ length: count }, () => [-cell / 2, -feet]), period: 4.2, ...rests[kind] },
            walk: loop(row * 16, "walk", playerGaits ? 120 : 32.6),
            run: loop(row * 16 + 8, "run", playerGaits ? 180 : 72),
        };
    });
    return { placement: "continuous", mapWidth, standingMapWidth: 1260, banks };
}
