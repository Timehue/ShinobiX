export function prefersStandardSectorSprites() {
    const nav = globalThis.navigator as (Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }) | undefined;
    return Boolean(nav?.connection?.saveData || (nav?.deviceMemory !== undefined && nav.deviceMemory <= 4));
}

/** Charge pages against the budget in 1080-map pixels, even in a mixed crowd. */
export function sectorSpriteCost(bytes: number, mapWidth: number) {
    return mapWidth===1620 && !prefersStandardSectorSprites() ? bytes/2.25 : bytes;
}
