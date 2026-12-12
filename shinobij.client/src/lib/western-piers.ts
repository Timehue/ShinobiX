import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/western-piers/';

export const westernPiers: DistrictPainting = {
    sector: 7,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=2668439b',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'fortified-net-loft.avif?v=1e404e92', x: 3.97, y: 4.85, width: 2.8278, height: 3.3301,
            anchorX: 0.4192, anchorY: 0.9607, groundShadow: true, posts: [0.0938, 0.7445]},
        {source: land + 'pier-hand-crane.avif?v=0445efae', x: 6.7, y: 11.48, width: 3.5311, height: 2.8134,
            anchorX: 0.7348, anchorY: 0.9427, groundShadow: true},
    ],
    borders: [
        {neighbor: 1, neighborOffset: [36, 30],
            slices: [
                {source: land + 'from-1.avif?v=bdfb3faf', rect: [5, -1, 38, 10], gutter: 4},
                {source: land + 'toward-1.avif?v=2052e797', rect: [5, 9, 38, 33], gutter: 4},
            ],
        },
        {neighbor: 8, neighborOffset: [32, -16],
            slices: [
                {source: land + 'from-8.avif?v=06bc5fd4', rect: [5, -18, 9, 29], gutter: 4},
                {source: land + 'toward-8.avif?v=82bb8996', rect: [14, -18, 25, 29], gutter: 4},
                {source: land + 'quay-heath.avif?v=0c2fcbbc', rect: [4, -1.5, 22, 15]},
            ],
        },
    ],
};
