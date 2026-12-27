// These badges appear on both the wayfinder and the council's small village tags.
const VILLAGE_RETURN_ART: Record<string, string> = {
    "Stormveil Village": "/ui/menu-v1/return-stormveil.webp",
    "Ashen Leaf Village": "/ui/menu-v1/return-ashenleaf.webp",
    "Frostfang Village": "/ui/menu-v1/return-frostfang.webp",
    "Moonshadow Village": "/ui/menu-v1/return-moonshadow.webp",
};

export function villageReturnArt(village: string) {
    return VILLAGE_RETURN_ART[village] ?? "/ui/menu-v1/return-village.webp";
}
