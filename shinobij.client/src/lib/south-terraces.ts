import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/south-terraces/';

export const southTerraces: DistrictPainting = {
    sector: 49,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=933341a4',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'cistern-house.avif?v=dbc9c114', x: 8.525, y: 9.46, width: 3.6172, height: 2.4258,
            anchorX: 0.5909, anchorY: 0.9056, groundShadow: true, posts: [0.3048, 0.877]},
        {source: land + 'overlook-balustrade.avif?v=67ab07bf', x: 5.15, y: 5.8, width: 5.1244, height: 1.8373,
            anchorX: 1.047, anchorY: 0.438, groundShadow: true, posts: [0.48, 0.89]},
        {source: land + 'cistern-hedge.avif?v=a152a699', x: 8.5, y: 10.92, width: 0.933, height: 0.5598,
            anchorX: 0.4949, anchorY: 0.84, groundShadow: true},
    ],
    borders: [
        {neighbor: 48, neighborOffset: [-32, -12],
            slices: [
                {source: land + 'from-48.avif?v=896238eb', rect: [-27, -13, 11, 25], gutter: 4},
                {source: land + 'toward-48.avif?v=7e1ad8ea', rect: [-16, -13, 23, 25], gutter: 4},
            ],
        },
        {neighbor: 50, neighborOffset: [-28, 24],
            slices: [
                {source: land + 'from-50.avif?v=e789d6bd', rect: [-23, -2, 30, 26], gutter: 4},
                {source: land + 'toward-50.avif?v=40abaa3e', rect: [-23, 24, 30, 11], gutter: 4},
            ],
        },
    ],
};
