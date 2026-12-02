// The authored animation moves across twelve tiles on a 1,080 pixel map.
export const sectorGaitTilesPerSecond = {walk:31/90,run:120/90} as const;

/**
 * Clock multipliers for models whose only moving clips are the original
 * resident walk and run. Dedicated player clips play at their native rate.
 */
export const playerGaitPace = {walk:6,run:3.75} as const;
export const playerGaitTilesPerSecond = {
    walk: 186 / 90,
    run: 450 / 90,
} as const;

export function nearestSectorGait(rate: number, player: boolean): 'walk' | 'run' {
    const speeds = player ? playerGaitTilesPerSecond : sectorGaitTilesPerSecond;
    return Math.abs(rate - speeds.walk) <= Math.abs(rate - speeds.run) ? 'walk' : 'run';
}
