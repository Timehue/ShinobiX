import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/cinderhold-gates/';

export const cinderholdGates: DistrictPainting = {
    sector: 67,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=9713dd95',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'forge-roofs.avif?v=82bd5ccd', x: 6, y: 5.84, width: 6.2083, height: 4.4306,
            anchorX: 0.5548, anchorY: 0.7821, groundShadow: true, posts: [0.4743, 0.6353]},
        {source: land + 'foundry-gate.avif?v=0c99f6dd', x: 6.495, y: 8.48, width: 5.4444, height: 2.2639,
            anchorX: 0.6368, anchorY: 0.8869, groundShadow: true, posts: [0.4596, 0.8141]},
        {source: land + 'ember-vein.avif?v=37594117', x: 2.52, y: 0.83, width: 1.8611, height: 0.6667,
            anchorX: 0.563, anchorY: 0.9742, groundShadow: true},
    ],
    borders: [
        {neighbor: 58, neighborOffset: [18, -6],
            slices: [
                {source: land + 'from-58.avif?v=3ec8bb30', rect: [7, -7, 17, 12], gutter: 4},
                {source: land + 'toward-58.avif?v=4f397658', rect: [8, 5, 16, 7], gutter: 4},
            ],
        },
    ],
};
