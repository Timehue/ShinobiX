import type { DistrictPainting } from './painted-districts';
import { woodlandPlant } from './deepwood-scenery';

const land = '/sector-map/westfurrow-fields/';

export const westfurrowFields: DistrictPainting = {
    sector: 61,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=ec3f2804',
    shadows: land + 'shadows.webp?v=f045a777',
    scenery: [
        {source: '/sector-map/blossom-grove/keepers-hut-v1.webp?v=2c9fbeb9', x: 2.98, y: 8.78, width: 2.68, height: 2.06,
            anchorX: 0.5, anchorY: 0.925, posts: [0.15, 0.87]},
        {source: land + 'threshing-barn.avif?v=ddcc5b93', x: -0.15, y: 9.97, width: 1.84, height: 2.58,
            anchorX: 0.5, anchorY: 0.927, posts: [0.1, 0.88]},
        {source: land + 'scarecrow.avif?v=fcb0ad93', x: 9.52, y: 2.7, width: 0.77, height: 1.08,
            anchorX: 0.52, anchorY: 0.958},
    ],
    borders: [
        {neighbor: 16, neighborOffset: [32, -48],
            slices: [
                {source: land + 'from-16.avif?v=f40db173', rect: [-1, -43, 45, 41], gutter: 4},
                {source: land + 'toward-16.avif?v=4b35adce', rect: [-1, -2, 45, 9], gutter: 4},
            ],
            scenery: [
                woodlandPlant('grove-cedar', 33.25, -24.55, 3.95),
                woodlandPlant('storm-cedar', 40.72, -20.65, 3.65),
                woodlandPlant('cedar', 34.18, -18.35, 3.54),
                woodlandPlant('pillar-cedar', 41.42, -14.85, 3.89),
                woodlandPlant('dome-cedar', 33.43, -13.61, 3.2),
                woodlandPlant('lean-cedar', 40.58, -10.23, 3.52),
                woodlandPlant('storm-cedar', 33.92, -8.64, 3.1),
                woodlandPlant('grove-cedar', 41.34, -5.72, 3.61),
                woodlandPlant('cedar', 33.17, -3.67, 3.21),
                woodlandPlant('dome-cedar', 42.24, -0.08, 3.36),
                woodlandPlant('pillar-cedar', 31.78, 2.58, 2.96),
                woodlandPlant('lean-cedar', 25.66, -3.33, 2.65),
                woodlandPlant('lean-cedar', 34.28, -4.56, 3.35),
                woodlandPlant('storm-cedar', 40.54, -2.32, 3.32),
            ],
        },
    ],
};
