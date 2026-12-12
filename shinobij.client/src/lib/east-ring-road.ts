import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/east-ring-road/';

export const eastRingRoad: DistrictPainting = {
    sector: 51,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=7feeb809',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'ring-watchtower.avif?v=af89eac7', x: 9.74, y: 0.65, width: 3.0574, height: 3.689,
            anchorX: 0.4862, anchorY: 0.9894, groundShadow: true, posts: [0.1526, 0.8198]},
        {source: land + 'carters-stable.avif?v=ebb2fb4b', x: 2.47, y: 9.83, width: 3.244, height: 2.6555,
            anchorX: 0.4782, anchorY: 0.9504, groundShadow: true, posts: [0.0744, 0.882]},
    ],
    borders: [
        {neighbor: 44, neighborOffset: [20, 4],
            slices: [
                {source: land + 'crossing-44-1.avif?v=5d9964b7', rect: [9, -3, 16, 16], gutter: 4},
            ],
        },
        {neighbor: 46, neighborOffset: [-36, -36],
            slices: [
                {source: land + 'from-46.avif?v=68e06f0c', rect: [-31, -37, 38, 13], gutter: 4},
                {source: land + 'toward-46.avif?v=dc7122c4', rect: [-31, -24, 38, 36], gutter: 4},
            ],
        },
        {neighbor: 49, neighborOffset: [-16, 32],
            slices: [
                {source: land + 'from-49.avif?v=03f140b0', rect: [-18, 5, 29, 9], gutter: 4},
                {source: land + 'toward-49.avif?v=5b81e4ac', rect: [-18, 14, 29, 25], gutter: 4},
            ],
        },
    ],
};
