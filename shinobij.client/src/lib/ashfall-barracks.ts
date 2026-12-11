import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/ashfall-barracks/';

export const ashfallBarracks: DistrictPainting = {
    sector: 71,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=c48ef98b',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'ashfall-barracks.avif?v=6b236aa4', x: 9.03, y: 3.83, width: 3.6806, height: 4.2778,
            anchorX: 0.4082, anchorY: 0.931, groundShadow: true, posts: [0.2642, 0.5522]},
        {source: land + 'old-squad-bay.avif?v=29224ecd', x: 2.475, y: 8.74, width: 3.375, height: 1.9167,
            anchorX: 0.577, anchorY: 0.8643, groundShadow: true, posts: [0.3118, 0.8421]},
        {source: land + 'ember-shelf.avif?v=d8a16976', x: 2.98, y: 4.73, width: 5.0556, height: 1.7639,
            anchorX: 0.6362, anchorY: 0.7682, groundShadow: true, posts: [0.5412, 0.7311]},
    ],
    borders: [
        {neighbor: 70, neighborOffset: [-24, 0],
            slices: [
                {source: land + 'from-70.avif?v=6dda65e2', rect: [-17, -1, 11, 13], gutter: 4},
                {source: land + 'toward-70.avif?v=8055a56a', rect: [-6, -1, 11, 13], gutter: 4},
            ],
        },
    ],
};
