import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/eastern-stilts/';

export const easternStilts: DistrictPainting = {
    sector: 6,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=9567c132',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'saltworker-house.avif?v=a0935792', x: 2.25, y: 7.97, width: 2.3541, height: 3.201,
            anchorX: 0.4497, anchorY: 0.9249, groundShadow: true, posts: [0.1014, 0.798]},
        {source: land + 'harbour-stilt-post.avif?v=c3c9029c', x: 4.99, y: 7.95, width: 2.1675, height: 3.3589,
            anchorX: 0.5208, anchorY: 0.9823, groundShadow: true, posts: [0.1009, 0.9406]},
        {source: land + 'fish-drying-rack.avif?v=14b91e3a', x: 9.14, y: 1.28, width: 2.067, height: 1.8947,
            anchorX: 0.4775, anchorY: 0.9559, groundShadow: true, posts: [0.1485, 0.8064]},
        {source: land + 'plank-lamp.avif?v=5900eb4f', x: 1.05, y: 7.95, width: 0.7177, height: 1.6507,
            anchorX: 0.603, anchorY: 0.9378, groundShadow: true},
    ],
    borders: [
        {neighbor: 8, neighborOffset: [-28, 4],
            slices: [
                {source: land + 'from-8.avif?v=935bab98', rect: [-23, -1, 13, 17], gutter: 4},
                {source: land + 'toward-8.avif?v=55129683', rect: [-10, -1, 17, 17], gutter: 4},
            ],
        },
    ],
};
