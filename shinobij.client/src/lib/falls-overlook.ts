import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/falls-overlook/';

export const fallsOverlook: DistrictPainting = {
    sector: 39,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=63e8df86',
    shadows: land + 'shadows.webp?v=e8fbf9da',
    scenery: [
        {source: land + 'lookout-deck.avif?v=864577a1', x: 8.92, y: 7.74, width: 2.09, height: 1.43,
            anchorX: 0.359, anchorY: 0.973},
    ],
    borders: [
        {neighbor: 38, neighborOffset: [-12, -40],
            slices: [
                {source: land + 'from-38.avif?v=de21a0c8', rect: [-13, -35, 25, 27], gutter: 4},
                {source: land + 'toward-38.avif?v=47183c4c', rect: [-13, -8, 25, 15], gutter: 4},
            ],
        },
    ],
};
