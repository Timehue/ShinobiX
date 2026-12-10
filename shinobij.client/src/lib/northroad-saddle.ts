import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/northroad-saddle/';

export const northroadSaddle: DistrictPainting = {
    sector: 59,
    rect: [-8, -3, 23, 18],
    shadowRect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=7c079ad8',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'drovers-shelter.avif?v=c338b921', x: 3.995, y: 4.94, width: 2.7703, height: 1.9522,
            anchorX: 0.4887, anchorY: 0.957, groundShadow: true, posts: [0.1945, 0.7829]},
        {source: land + 'waystone.avif?v=db7a6750', x: 1.48, y: 4.98, width: 0.5024, height: 0.8756,
            anchorX: 0.4888, anchorY: 0.917, groundShadow: true},
        {source: land + 'north-thorn.avif?v=5a4ab56c', x: 2.6733, y: 3.09, width: 4.5072, height: 3.6459,
            anchorX: 0.5708, anchorY: 0.9814, groundShadow: true, posts: [0.3504, 0.5634, 0.7986]},
        {source: land + 'lee-broom.avif?v=368ae5c6', x: 3.38, y: 7.96, width: 3.9617, height: 2.1962,
            anchorX: 0.6285, anchorY: 0.801, groundShadow: true},
    ],
    borders: [
        {neighbor: 35, neighborOffset: [24, 24],
            slices: [
                {source: land + 'from-35-1.avif?v=410ee1f1', rect: [8, -3, 10, 15], gutter: 4},
                {source: land + 'from-35-2.avif?v=166c56f8', rect: [18, -3, 15, 15], gutter: 4},
                {source: land + 'toward-35-1.avif?v=4095c532', rect: [10, 12, 8, 23], gutter: 4},
                {source: land + 'toward-35-2.avif?v=64a49ed3', rect: [18, 12, 15, 23], gutter: 4},
            ],
        },
        {neighbor: 58, neighborOffset: [-72, -32],
            slices: [
                {source: land + 'from-58-1.avif?v=fdaca4d0', rect: [-62, -33, 22, 17], gutter: 4},
                {source: land + 'from-58-2.avif?v=117e213b', rect: [-42, -33, 29, 17], gutter: 4},
                {source: land + 'toward-58-1.avif?v=2f5c659d', rect: [-15, -33, 22, 23], gutter: 4},
                {source: land + 'toward-58-2.avif?v=7a5956fb', rect: [-11, -12, 18, 24], gutter: 4},
                {source: land + 'cinder-upland.avif?v=dde70f2a', rect: [-71, -40, 22, 15]},
            ],
        },
    ],
};
