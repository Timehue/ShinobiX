/*
 * The painted Coast faction art (docs/coast-character-art-brief.md, sections 4
 * and 5): each faction's crest, the Tide Coin and the brokers' specialty goods.
 */
import type { CoastFaction } from "../../../shared/coast-factions";

export const COAST_TIDE_COIN_ART = "/items/coast/tide-coin.webp";
/** The Broken Banner's packed Rally Standard, planted on an expedition party. */
export const COAST_RALLY_STANDARD_ART = "/coast/icons/rally-standard-v1.webp";

/** The faction's painted crest. It must read at 32 px. */
export function coastCrestArt(faction: CoastFaction): string {
    return `/coast/icons/coast-crest-${faction}-v1.webp`;
}

/** Specialty goods painted so far, by the id without the faction prefix. */
const GOODS = new Set(["cartographers-seal", "illuminated-page", "fate-cord", "trait-cord", "tracked-whistle", "blind-stock"]);

/** A broker good's painted icon, from its catalog id (`<faction>:<good>`), or "" when it has none. */
export function coastGoodArt(goodId: string): string {
    const good = goodId.split(":")[1] ?? "";
    return GOODS.has(good) ? `/items/coast/${good}.webp` : "";
}
