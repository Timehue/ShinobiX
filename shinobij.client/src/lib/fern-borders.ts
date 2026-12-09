import { woodlandPlant as plant } from './deepwood-scenery';

const art = '/sector-map/fern-terraces/';

export const fernBorders = [{
    neighbor: 14,
    neighborOffset: [24, -32],
    scenery: [
        plant('dome-cedar', 8.70, -6.90, 2.79),
        plant('lean-cedar', 1.86, -12.80, 3.42),
        plant('pillar-cedar', 8.64, -14.68, 2.93),
        plant('grove-cedar', 1.29, -19.21, 2.99),
        plant('cedar-sapling', 11.27, -23.08, 1.71),
        plant('storm-cedar', 15.57, -15.26, 3.10),
        plant('cedar', 19.12, -22.72, 3.52),
    ],
    // The west and east cuts meet at the travel handoff, world x98.
    slices: [
        { source: art + 'fern-road.avif?v=26e58f5f', rect: [-1,-14,14,10], gutter: 4 },
        { source: art + 'spring-bend.avif?v=9af35af7', rect: [-1,-26,9,12], gutter: 4 },
        { source: art + 'ridge-pass.avif?v=7cffd676', rect: [8,-26,26,12], gutter: 4 },
    ],
}] as const;
