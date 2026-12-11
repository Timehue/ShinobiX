import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/fallswood/';

export const fallswood: DistrictPainting = {
    sector: 25,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=24b8d526',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'western-violet-canopy.avif?v=b86af373', x: 2.22, y: 2.55, width: 6.6459, height: 4.8086,
            anchorX: 0.5263, anchorY: 0.9781, groundShadow: true, posts: [0.3984, 0.6542]},
        {source: land + 'eastern-violet-canopy.avif?v=1ae58abb', x: 11.52, y: 2.53, width: 4.8086, height: 4.0766,
            anchorX: 0.327, anchorY: 0.934, groundShadow: true},
        {source: land + 'fallswood-bank-tree.avif?v=e5ecc8f3', x: 9.38, y: 9.72, width: 4.7081, height: 3.3732,
            anchorX: 0.4862, anchorY: 0.89, groundShadow: true},
        {source: land + 'fallen-giant.avif?v=6b1a91e4', x: 6.32, y: 9.76, width: 3.6029, height: 1.2775,
            anchorX: 0.0928, anchorY: 0.8983, groundShadow: true},
    ],
    borders: [
        {neighbor: 57, neighborOffset: [-36, -84],
            slices: [
                {source: land + 'from-57-1.avif?v=ad330c7e', rect: [-38, -74, 13, 15], gutter: 4},
                {source: land + 'from-57-2.avif?v=764f5e91', rect: [-38, -59, 13, 21], gutter: 4},
                {source: land + 'from-57-3.avif?v=205fb325', rect: [-38, -38, 13, 20], gutter: 4},
                {source: land + 'toward-57-1.avif?v=af5f78ae', rect: [-38, -18, 24, 24], gutter: 4},
                {source: land + 'toward-57-2.avif?v=79ce76de', rect: [-14, -7, 25, 13], gutter: 4},
            ],
        },
        {neighbor: 52, neighborOffset: [-76, 24],
            slices: [
                {source: land + 'from-52-1.avif?v=a1544a90', rect: [-70, -1, 26, 18], gutter: 4},
                {source: land + 'from-52-2.avif?v=01e0323b', rect: [-70, 17, 13, 19], gutter: 4},
                {source: land + 'toward-52-1.avif?v=5ca2e8c1', rect: [-44, -1, 26, 13], gutter: 4},
                {source: land + 'toward-52-2.avif?v=66145e65', rect: [-18, -1, 17, 13], gutter: 4},
            ],
        },
        {neighbor: 63, neighborOffset: [-36, 40],
            slices: [
                {source: land + 'from-63-1.avif?v=83c7eb2d', rect: [-1, 13, 2, 13], gutter: 4},
                {source: land + 'from-63-2.avif?v=ce0dac0f', rect: [-36, 26, 37, 20], gutter: 4},
                {source: land + 'toward-63-1.avif?v=6eb5b437', rect: [1, 13, 11, 13], gutter: 4},
                {source: land + 'toward-63-2.avif?v=d3b1d911', rect: [1, 26, 11, 20], gutter: 4},
            ],
        },
    ],
};
