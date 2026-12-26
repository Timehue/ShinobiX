// The generator uses this same rule for versioned, first-party item art.
// Keeping filenames in sync avoids bundling a second catalog in the client.
const itemArt = /^\/items\/(?:shop-|item-(?:consum|collar|pvp|pve)-|beast-seal-|schematic-|tool-|starter-|village-transfer-|profession-change-)[a-z0-9-]+\.webp$/;

/** Supply a single shelf candidate, keeping src as the original detail art.
 * Custom images and vector icons keep their own URLs. */
export function shopThumbnail(original: string): string | undefined {
    return itemArt.test(original) ? "/ui/stock-v1/" + original.slice("/items/".length) : undefined;
}

/** The browser reselects the original src when its sole candidate is removed.
 * A second failure leaves the painted item glyph underneath. */
export function restoreShopImage(image: HTMLImageElement) {
    if (image.hasAttribute("srcset")) image.removeAttribute("srcset");
    else image.style.display = "none";
}
