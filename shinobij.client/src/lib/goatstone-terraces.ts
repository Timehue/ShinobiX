import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/goatstone-terraces/';

export const goatstoneTerraces: DistrictPainting = {
    sector: 40,
    // The spring gully was painted beneath this existing stone span.
    roadFurniture: [{kind: 'overpass', x: 12.5, y: 4.5}],
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=a8bf1c0a',
    shadows: land + 'shadows.webp?v=a1b31a21',
    scenery: [
        {source: '/sector-map/blossom-grove/keepers-hut-v1.webp?v=2c9fbeb9', x: 3.5, y: 4.86, width: 2.65, height: 2.05,
            anchorX: 0.5, anchorY: 0.925, posts: [0.13, 0.86]},
        {source: land + 'split-fin.avif?v=883d757a', x: 8.42, y: 6.91, width: 1.283, height: 2.04,
            anchorX: 0.52, anchorY: 0.94},
        {source: land + 'weathered-tooth.avif?v=87c32f39', x: 6.48, y: 7.92, width: 1.183, height: 0.95,
            anchorX: 0.51, anchorY: 0.93},
        {source: land + 'spring-trough.avif?v=781cbd6b', x: 8.16, y: 9.92, width: 1.294, height: 1.13,
            anchorX: 0.51, anchorY: 0.9, posts: [0.13, 0.83]},
    ],
    borders: [
        {neighbor: 39, neighborOffset: [32, -16],
            slices: [
                {source: land + 'from-39.avif?v=85bdd5aa', rect: [5, -17, 9, 29], gutter: 4},
                {source: land + 'toward-39.avif?v=129d24b2', rect: [14, -17, 25, 29], gutter: 4},
                {source: land + 'spring-gully.webp?v=55ef6950', rect: [10, -1, 8, 13]},
            ],
        },
        {neighbor: 61, neighborOffset: [-48, -20],
            slices: [
                {source: land + 'from-61.avif?v=1167737b', rect: [-43, -21, 35, 33], gutter: 4},
                {source: land + 'toward-61.avif?v=59e24fbe', rect: [-8, -21, 15, 33], gutter: 4},
            ],
        },
    ],
};
