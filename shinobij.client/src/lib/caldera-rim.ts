import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/caldera-rim/';

export const calderaRim: DistrictPainting = {
    sector: 73,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=c4298a35',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'rim-watch.avif?v=62cbfffd', x: 7.985, y: 7.84, width: 4.2361, height: 2.2778,
            anchorX: 0.3145, anchorY: 0.8017, groundShadow: true, posts: [0.1929, 0.4361]},
        {source: land + 'magma-heart.avif?v=fc1d9442', x: 0.54, y: 9.8, width: 2.375, height: 2.25,
            anchorX: 0.5198, anchorY: 0.584, groundShadow: true},
    ],
    borders: [
        {neighbor: 67, neighborOffset: [4, 58],
            slices: [
                {source: land + 'from-67-1.avif?v=7be0e75d', rect: [-2, 6, 13, 15], gutter: 4},
                {source: land + 'from-67-2.avif?v=8929845b', rect: [-2, 21, 13, 16], gutter: 4},
                {source: land + 'toward-67.avif?v=4c06befb', rect: [-2, 37, 17, 27], gutter: 4},
            ],
        },
        {neighbor: 68, neighborOffset: [-8, 30],
            slices: [
                {source: land + 'from-68.avif?v=19ae52e8', rect: [-9, 6, 23, 18], gutter: 4},
                {source: land + 'toward-68.avif?v=e4e04986', rect: [-7, 24, 19, 12], gutter: 4},
            ],
        },
        {neighbor: 69, neighborOffset: [-22, 0],
            slices: [
                {source: land + 'from-69.avif?v=0fddf0dd', rect: [-15, -1, 10, 13], gutter: 4},
                {source: land + 'toward-69.avif?v=2f3632f6', rect: [-5, -1, 10, 13], gutter: 4},
            ],
        },
        {neighbor: 70, neighborOffset: [68, 0],
            slices: [
                {source: land + 'from-70-1.avif?v=4038c5bf', rect: [7, -1, 16, 13], gutter: 4},
                {source: land + 'from-70-2.avif?v=ce19bc3d', rect: [23, -1, 17, 13], gutter: 4},
                {source: land + 'toward-70-1.avif?v=da056cda', rect: [40, -1, 18, 13], gutter: 4},
                {source: land + 'toward-70-2.avif?v=ab0dc87c', rect: [58, -1, 15, 13], gutter: 4},
            ],
        },
    ],
};
