import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/greycliff-landing/';

export const greycliffLanding: DistrictPainting = {
    sector: 62,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=a5561ec6',
    shadows: land + 'shadows.webp?v=a2774510',
    scenery: [
        {source: land + 'relay-ruin.avif?v=57e03bdc', x: 3.4, y: 7.89, width: 3.15, height: 2.07,
            anchorX: 0.5, anchorY: 0.94,
            restoration: {id: 'grey-landing-relay', restored: land + 'relay-restored.avif?v=c0f81461', weathered: land + 'relay-weathered.avif?v=d881bf67'}},
        {source: land + 'memorial-ruin.avif?v=56d4d305', x: 7.55, y: 8.73, width: 2.2, height: 2.14,
            anchorX: 0.5, anchorY: 0.94,
            restoration: {id: 'grey-landing-memorial', restored: land + 'memorial-restored.avif?v=4b8b4c6c', weathered: land + 'memorial-weathered.avif?v=9e743297'}},
    ],
    borders: [
        {neighbor: 61, neighborOffset: [24, -28],
            slices: [
                {source: land + 'from-61.avif?v=204d8639', rect: [8, -8, 8, 14], gutter: 4},
                {source: land + 'toward-61.avif?v=49e4aa5f', rect: [16, -15, 16, 22], gutter: 4},
                {source: land + 'crossing-61-3.avif?v=79e5574a', rect: [32, -16, 4, 21], gutter: 4},
            ],
        },
    ],
};
