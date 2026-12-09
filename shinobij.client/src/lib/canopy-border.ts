import { canopyRoadWoodland } from './canopy-road-woodland';

const grove = '/sector-map/canopy-heights/';

// The eastern turn outside Blossom and the road under Canopy are the two ends
// of a single painting. Their shared gutter is centered on travel's x=66 cut.
export const canopyBorders = [{
    neighbor: 11,
    neighborOffset: [-32, 12],
    scenery: canopyRoadWoodland,
    slices: [
        { source: grove + 'blossom-turn.avif?v=dc353799', rect: [-26, -1, 10, 21], gutter: 4 },
        { source: grove + 'canopy-road.avif?v=5395bd7a', rect: [-16, -1, 12, 21], gutter: 4 },
    ],
}] as const;
