import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/smokevent-terraces/';

export const smokeventTerraces: DistrictPainting = {
    sector: 69,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=3bc567ef',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'draft-house.avif?v=f5ae489b', x: 8.015, y: 3.85, width: 3.0278, height: 2.8194,
            anchorX: 0.3903, anchorY: 0.9665, groundShadow: true, posts: [0.2334, 0.5472]},
        {source: land + 'vent-mouths.avif?v=59b9e4e2', x: 3.05, y: 2.85, width: 2.8611, height: 1.8889,
            anchorX: 0.3913, anchorY: 0.7515, groundShadow: true, posts: [0.192, 0.5905]},
        {source: land + 'sulfur-ledge.avif?v=102035fd', x: 8.99, y: 6.73, width: 2.5, height: 1.3472,
            anchorX: 0.796, anchorY: 0.6965, groundShadow: true, posts: [0.6, 0.992]},
    ],
    borders: [
        {neighbor: 68, neighborOffset: [14, 30],
            slices: [
                {source: land + 'from-68.avif?v=6b8c8f17', rect: [-1, 6, 27, 8], gutter: 4},
                {source: land + 'toward-68.avif?v=29db58e7', rect: [0, 14, 26, 20], gutter: 4},
            ],
        },
    ],
};
