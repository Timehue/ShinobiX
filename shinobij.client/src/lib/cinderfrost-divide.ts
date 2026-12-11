import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/cinderfrost-divide/';

export const cinderfrostDivide: DistrictPainting = {
    sector: 33,
    rect: [-6, -6, 24, 24],
    opaqueInset: 3,
    shadowRect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=c888a2cc',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'divide-watch.avif?v=c070c501', x: 9.005, y: 2.86, width: 2.9856, height: 3.1148,
            anchorX: 0.5546, anchorY: 0.9228, groundShadow: true, posts: [0.2782, 0.8309]},
        {source: land + 'cinder-teeth.avif?v=e26f90e3', x: 3.44, y: 1.89, width: 3.2727, height: 2.7129,
            anchorX: 0.5248, anchorY: 0.9348, groundShadow: true, posts: [0.2712, 0.7784]},
        {source: land + 'slumped-basalt.avif?v=04ebd87f', x: 4.425, y: 2.71, width: 2.4833, height: 1.5072,
            anchorX: 0.5681, anchorY: 0.8552, groundShadow: true, posts: [0.3244, 0.8117]},
        {source: land + 'seam-rock.avif?v=7df1f918', x: 11.52, y: 7.73, width: 1.3493, height: 1.5502,
            anchorX: 0.5698, anchorY: 0.8474, groundShadow: true},
        {source: land + 'steam-cleft.avif?v=37d2f4d2', x: 7.62, y: 8.81, width: 2.9426, height: 2.9856,
            anchorX: 0.4969, anchorY: 0.8354, groundShadow: true, posts: [0.2114, 0.7823]},
    ],
    borders: [
        {neighbor: 26, neighborOffset: [36, 30],
            slices: [
                {source: land + 'from-26-1.avif?v=86b9e019', rect: [16, -1, 8, 10], gutter: 4},
                {source: land + 'from-26-2.avif?v=717eeb21', rect: [24, -1, 18, 10], gutter: 4},
                {source: land + 'toward-26-1.avif?v=a1390c75', rect: [16, 9, 8, 3], gutter: 4},
                {source: land + 'toward-26-2.avif?v=0cd7e8a0', rect: [24, 9, 18, 30], gutter: 4},
            ],
        },
        {neighbor: 35, neighborOffset: [-4, 48],
            slices: [
                {source: land + 'from-35.avif?v=1ddfa874', rect: [-1, 16, 13, 8], gutter: 4},
                {source: land + 'toward-35.avif?v=93f8010f', rect: [-3, 24, 16, 16], gutter: 4},
                {source: land + 'crossing-35-3.avif?v=7409733e', rect: [-1, 40, 13, 11], gutter: 4},
            ],
        },
        {neighbor: 60, neighborOffset: [-28, -16],
            slices: [
                {source: land + 'from-60-1.avif?v=62201495', rect: [-15, -17, 7, 7], gutter: 4},
                {source: land + 'from-60-2.avif?v=6d2c9ec2', rect: [-8, -17, 14, 7], gutter: 4},
                {source: land + 'toward-60-1.avif?v=45da6011', rect: [-15, -10, 7, 6], gutter: 4},
                {source: land + 'toward-60-2.avif?v=e3c6b82f', rect: [-8, -10, 14, 20], gutter: 4},
            ],
        },
    ],
};
