import { cliffsideRoadWoodland } from './cliffside-road-woodland';

const coast = '/sector-map/cliffside-deepwood/';

// The road turns toward Blossom before crossing world y=77. Both pieces
// include the same four pixels of painted ground beyond the ownership cut.
export const cliffsideBorders = [{
    neighbor: 11,
    neighborOffset: [28, -28],
    scenery: cliffsideRoadWoodland,
    slices: [
        { source: coast + 'coast-road.avif?v=d48ff10e', rect: [16,-1,18,13], gutter: 4 },
        { source: coast + 'blossom-west.avif?v=106e8f92', rect: [21,-26,13,25], gutter: 4 },
    ],
}] as const;
