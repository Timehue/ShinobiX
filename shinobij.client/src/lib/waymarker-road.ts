import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/waymarker-road/';

export const waymarkerRoad: DistrictPainting = {
    sector: 55,
    workPainting: 'hollow-road-gear-v1',
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=c5b822c2',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'fallen-road-guardian.avif?v=bbb5f329', x: 3.04, y: 3.15, width: 2.512, height: 1.134,
            anchorX: 0.4731, anchorY: 0.7019, groundShadow: true, posts: [0.1785, 0.7677]},
        {source: land + 'toll-shelter.avif?v=6b1c7124', x: 1.53, y: 8.6, width: 3.6746, height: 1.2344,
            anchorX: 0.4086, anchorY: 0.9783, groundShadow: true, posts: [0.1119, 0.7052]},
        {source: land + 'road-pack.avif?v=d1ead113', x: 4.12, y: 8.7, width: 0.9904, height: 0.5885,
            anchorX: 0.5366, anchorY: 0.7341, groundShadow: true},
        {source: land + 'road-markers-west.avif?v=65da1c74', x: 1.4, y: 4.34, width: 0.9043, height: 0.9761,
            anchorX: 0.5481, anchorY: 0.9317, groundShadow: true, posts: [0.2938, 0.8025]},
        {source: land + 'road-markers-east.avif?v=dc7e1de4', x: 4.315, y: 4.53, width: 0.89, height: 0.9904,
            anchorX: 0.526, anchorY: 0.9506, groundShadow: true, posts: [0.2619, 0.7901]},
        {source: land + 'toll-bank-pine.avif?v=f07e0b35', x: 4.52, y: 8.41, width: 3.4019, height: 1.9665,
            anchorX: 0.3962, anchorY: 0.9555, groundShadow: true},
    ],
    borders: [
        {neighbor: 50, neighborOffset: [-36, -4],
            slices: [
                {source: land + 'from-50.avif?v=7a7707f3', rect: [-31, -5, 21, 17], gutter: 4},
                {source: land + 'toward-50.avif?v=374798b3', rect: [-10, -5, 17, 17], gutter: 4},
            ],
        },
        {neighbor: 43, neighborOffset: [32, -24],
            slices: [
                {source: land + 'from-43.avif?v=fe9cab08', rect: [23, -26, 16, 20], gutter: 4},
                {source: land + 'toward-43.avif?v=4952682b', rect: [10, -4, 13, 16], gutter: 4},
                {source: land + 'crossing-43-3.avif?v=312360f8', rect: [23, -6, 16, 18], gutter: 4},
            ],
        },
    ],
};
