/** During a rematch the three depots share this painting. The event owns their open window. */
export const COAST_REMATCH_DEPOT_ART = 'markers/rematch-depot-v1.webp';

/** Reserved open-ground tiles, in depot order, for each contestable sector. */
export const COAST_REMATCH_DEPOT_TILES: Readonly<Partial<Record<number, readonly [number, number, number]>>> = {
    102: [25, 91, 111],
    103: [17, 104, 111],
    106: [15, 104, 100],
    108: [30, 104, 111],
    109: [26, 78, 127],
    146: [15, 91, 111],
};
