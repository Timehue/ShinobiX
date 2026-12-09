import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/eastwind-cirque/';

export const eastwindCirque: DistrictPainting = {
    sector: 65,
    rect: [-6, -6, 24, 24],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=ec877332',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'wind-cut-slate.avif?v=0ca3ef89', x: 4.84, y: 6.65, width: 0.8929, height: 0.625,
            anchorX: 0.5408, anchorY: 1.04, groundShadow: true},
        {source: land + 'shelter-larches.avif?v=e9ad71dc', x: 2.61, y: 6.6, width: 6.1866, height: 2.2823,
            anchorX: 0.6516, anchorY: 0.8981, groundShadow: true, posts: [0.5029, 0.8003]},
        {source: land + 'north-larches.avif?v=42bb4670', x: 4.315, y: 2.88, width: 4.866, height: 1.6364,
            anchorX: 0.7039, anchorY: 0.8916, groundShadow: true, posts: [0.5405, 0.8672]},
        {source: land + 'southern-lip.avif?v=d72bb604', x: 4.6575, y: 11.47, width: 8.0813, height: 2.1818,
            anchorX: 0.4751, anchorY: 0.5137, groundShadow: true, posts: [0.0844, 0.3232, 0.6239, 0.8689]},
    ],
    borders: [
        {neighbor: 27, neighborOffset: [4, -64],
            slices: [
                {source: land + 'from-27-1.avif?v=3c858161', rect: [3, -48, 13, 7], gutter: 4},
                {source: land + 'from-27-2.avif?v=602888c9', rect: [6, -41, 10, 17], gutter: 4},
                {source: land + 'toward-27-1.avif?v=4faa9688', rect: [6, -24, 10, 16], gutter: 4},
                {source: land + 'toward-27-2.avif?v=8e9813b3', rect: [6, -8, 10, 4], gutter: 4},
            ],
        },
        {neighbor: 31, neighborOffset: [-28, -52],
            slices: [
                {source: land + 'from-31-1.avif?v=58f80bed', rect: [-29, -46, 19, 12], gutter: 4},
                {source: land + 'from-31-2.avif?v=0e3010eb', rect: [-10, -46, 18, 12], gutter: 4},
                {source: land + 'toward-31-1.avif?v=a5b19024', rect: [-26, -34, 16, 1], gutter: 4},
                {source: land + 'toward-31-2.avif?v=e5b1bcea', rect: [-10, -34, 18, 30], gutter: 4},
            ],
        },
    ],
};
