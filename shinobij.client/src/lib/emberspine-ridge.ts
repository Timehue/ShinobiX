import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/emberspine-ridge/';

export const emberspineRidge: DistrictPainting = {
    sector: 66,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=92ee950d',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'broken-basalt-spine.avif?v=1a2ed07b', x: 3.6333, y: 3.78, width: 4.4444, height: 3.9306,
            anchorX: 0.4987, anchorY: 0.9511, groundShadow: true, posts: [0.2325, 0.5025, 0.7613]},
        {source: land + 'magma-heart-outcrop.avif?v=eb053e24', x: 8.2, y: 7.75, width: 3.2222, height: 2.1667,
            anchorX: 0.4198, anchorY: 0.8718, groundShadow: true, posts: [0.2957, 0.544]},
    ],
    borders: [
        {neighbor: 60, neighborOffset: [-24, 16],
            slices: [
                {source: land + 'from-60.avif?v=613cf761', rect: [-11, -2, 17, 20], gutter: 4},
                {source: land + 'toward-60.avif?v=7cc6b935', rect: [-11, 18, 17, 9], gutter: 4},
            ],
        },
        {neighbor: 33, neighborOffset: [4, 32],
            slices: [
                {source: land + 'from-33.avif?v=36728e43', rect: [-1, 8, 17, 12], gutter: 4},
                {source: land + 'toward-33.avif?v=2f5d7a77', rect: [3, 20, 13, 8], gutter: 4},
            ],
        },
    ],
};
