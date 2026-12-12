import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/far-glacier-shelf/';

export const farGlacierShelf: DistrictPainting = {
    sector: 27,
    rect: [-6, -6, 24, 24],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=57c48554',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'winter-blockhouse.avif?v=6145d9af', x: 9.025, y: 4.08, width: 2.9139, height: 3.6459,
            anchorX: 0.5849, anchorY: 0.9773, groundShadow: true, posts: [0.2846, 0.8852]},
        {source: land + 'patrol-desk.avif?v=ddc85160', x: 4.825, y: 3.8, width: 2.0526, height: 2.0096,
            anchorX: 0.5255, anchorY: 0.9552, groundShadow: true, posts: [0.1674, 0.8835]},
        {source: land + 'shelter-fir.avif?v=89902d00', x: 3.3, y: 3.88, width: 1.5215, height: 2.3541,
            anchorX: 0.5179, anchorY: 0.9775, groundShadow: true},
        {source: land + 'titan-remnant.avif?v=c4038433', x: 8.0467, y: 8.81, width: 4.177, height: 3.1148,
            anchorX: 0.5106, anchorY: 0.9943, groundShadow: true, posts: [0.1667, 0.5138, 0.8514]},
        {source: land + 'shelf-firs.avif?v=af96a407', x: 10.53, y: 7.64, width: 1.5215, height: 1.8086,
            anchorX: 0.449, anchorY: 0.9703, groundShadow: true},
        {source: land + 'ice-shards.avif?v=25d593b9', x: 10.53, y: 11.8, width: 2.512, height: 2.2392,
            anchorX: 0.6148, anchorY: 0.8081, groundShadow: true},
        {source: '/sector-map/glacier-terraces/hollow-vein.avif?v=724abc5c', x: 0.53, y: 10.62, width: 1.78, height: 1.25,
            anchorX: 0.4759, anchorY: 0.7385, groundShadow: true},
    ],
    borders: [
        {neighbor: 31, neighborOffset: [-32, 12],
            slices: [
                {source: land + 'from-31.avif?v=d722ef52', rect: [-19, 1, 15, 23], gutter: 4},
                {source: land + 'toward-31.avif?v=4a4e5f3d', rect: [-4, 16, 10, 8], gutter: 4},
            ],
        },
    ],
};
