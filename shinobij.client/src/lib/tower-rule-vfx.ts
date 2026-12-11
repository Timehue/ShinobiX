import type { CombatVfxAssetSpec } from "./combat-vfx-assets";

// Tower-only painted plates: squad boss strikes and board-rule events
// (painted 2026-12-10 by scripts/gen-squad-strike-vfx.mjs). Kept out of the
// shared combat keys so they never appear as a jutsu skin. Drawn fuller than a hit plate.
export const TOWER_RULE_VFX: Record<string, CombatVfxAssetSpec> = {};
for (const [key, plane] of Object.entries({
    squadSoak: "ground", squadSoakCrush: "ground", squadChannel: "ward", squadChannelBreak: "ward",
    squadChannelRelease: "burst", ruleSwap: "ground", ruleRise: "ground",
} as const)) {
    const file = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    TOWER_RULE_VFX[key] = {
        filename: `${file}.webp`, url: `/combat-vfx/${file}.webp`, discipline: "status", role: "status",
        plane, tags: [], assetScale: 1.8, liftPx: -2, opacity: 1,
    };
}
