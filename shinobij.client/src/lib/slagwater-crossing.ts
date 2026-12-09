import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/slagwater-crossing/';

export const slagwaterCrossing: DistrictPainting = {
    sector: 74,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=5d288f77',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'toll-redoubt.avif?v=8f335261', x: 4.04, y: 3.85, width: 3.4167, height: 3.1667,
            anchorX: 0.6459, anchorY: 0.9439, groundShadow: true, posts: [0.4907, 0.801]},
        {source: land + 'bridge-parapet.avif?v=939fdbf5', x: 8.52, y: 6.16, width: 2.4444, height: 0.6667,
            anchorX: 0.4286, anchorY: 0.8025, groundShadow: true},
        {source: land + 'ember-seam.avif?v=2cde54e1', x: 2.945, y: 7.82, width: 3.9167, height: 2.8333,
            anchorX: 0.4044, anchorY: 0.5002, groundShadow: true, posts: [0.301, 0.5078]},
    ],
    borders: [
        {neighbor: 71, neighborOffset: [4, -30],
            slices: [
                {source: land + 'from-71.avif?v=0017abc0', rect: [3, -23, 13, 16], gutter: 4},
                {source: land + 'toward-71.avif?v=087fa4bb', rect: [-1, -7, 17, 12], gutter: 4},
            ],
        },
        {neighbor: 66, neighborOffset: [30, -2],
            slices: [
                {source: land + 'from-66.avif?v=b7fa789b', rect: [7, -3, 13, 15], gutter: 4},
                {source: land + 'toward-66.avif?v=92fb669e', rect: [20, -3, 14, 13], gutter: 4},
            ],
        },
    ],
};
