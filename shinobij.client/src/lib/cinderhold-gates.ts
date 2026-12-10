import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/cinderhold-gates/';

export const cinderholdGates: DistrictPainting = {
    sector: 67,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=5c5b72c5',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'forge-roofs.avif?v=9f8cbe15', x: 6.0019, y: 5.8081, width: 6.2719, height: 4.5563,
            anchorX: 0.5561, anchorY: 0.8025, groundShadow: true, posts: [0.3812, 0.7399]},
        {source: land + 'foundry-gate.avif?v=6997ec27', x: 6.48, y: 8.48, width: 5.3438, height: 1.9969,
            anchorX: 0.6316, anchorY: 0.9155, groundShadow: true, posts: [0.4474, 0.8053]},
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
