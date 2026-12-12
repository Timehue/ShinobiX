import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/upper-terraces/';

export const upperTerraces: DistrictPainting = {
    sector: 3,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=fe8455cc',
    shadows: land + 'shadows.webp?v=e327be46',
    scenery: [
        {source: land + 'market-house.avif?v=bd2d6786', x: 8.51, y: 2.83, width: 3.7895, height: 3.3876,
            anchorX: 0.4692, anchorY: 0.9625, groundShadow: true},
        {source: land + 'upper-watch.avif?v=7a4f544c', x: 2, y: 8.87, width: 2.2679, height: 2.9282,
            anchorX: 0.4578, anchorY: 0.9507, groundShadow: true},
        {source: land + 'picker-shelter.avif?v=5aadb382', x: 6.09, y: 9.65, width: 2.2536, height: 2.3397,
            anchorX: 0.5431, anchorY: 0.9465, groundShadow: true},
        {source: land + 'cistern.avif?v=56b7a83c', x: 0.36, y: 3.94, width: 1.3493, height: 1.6077,
            anchorX: 0.6285, anchorY: 0.8436, groundShadow: true},
        {source: '/sector-map/clocktower-hill/harbour-lamp.avif?v=33e37342', x: 10.56, y: 6.32, width: 0.39, height: 0.99,
            anchorX: 0.5, anchorY: 0.965},
    ],
    borders: [
        {neighbor: 4, neighborOffset: [28, -8],
            slices: [
                {source: land + 'from-4.avif?v=a0da1fda', rect: [5, -9, 19, 21], gutter: 4},
                {source: land + 'toward-4.avif?v=c1fc88cb', rect: [24, -9, 11, 21], gutter: 4},
            ],
        },
    ],
};
