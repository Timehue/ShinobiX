import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/falls-overlook/';

export const fallsOverlook: DistrictPainting = {
    sector: 39,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=7c8899c8',
    shadows: land + 'shadows.webp?v=e8fbf9da',
    scenery: [
        {source: land + 'lookout-deck.avif?v=864577a1', x: 8.92, y: 7.74, width: 2.09, height: 1.43,
            anchorX: 0.359, anchorY: 0.973},
    ],
    borders: [
        {neighbor: 38, neighborOffset: [-12, -40],
            slices: [
                {source: land + 'from-38.avif?v=54e6a722', rect: [-13, -35, 25, 27], gutter: 4},
                {source: land + 'toward-38.avif?v=6291145f', rect: [-13, -8, 25, 15], gutter: 4},
            ],
        },
    ],
};
