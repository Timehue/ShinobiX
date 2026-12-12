import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/moongrotto/';

export const moongrotto: DistrictPainting = {
    sector: 23,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=d86e90a2',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'moonwell-dormant.avif?v=fd7246b0', x: 2.78, y: 8.89, width: 2.5837, height: 2.4689,
            anchorX: 0.5149, anchorY: 0.9322, workState: {base: 'moonwell-dormant-shrine-v1', active: 'moonwell-supported-shrine-v1',
                activeSource: land + 'moonwell-supported.avif?v=bd5285d0', variants: {'moonwell-radiant-shrine-v1': land + 'moonwell-radiant.avif?v=f11946a3'}},
            groundShadow: true},
        {source: land + 'grotto-watch.avif?v=9fb22ec4', x: 8.72, y: 8.89, width: 2.6411, height: 2.6411,
            anchorX: 0.5027, anchorY: 0.9584, groundShadow: true},
        {source: land + 'half-sunk-leviathan.avif?v=8548cebe', x: 8.05, y: 3.4, width: 1.2632, height: 1.378,
            anchorX: 0.6002, anchorY: 0.9049, groundShadow: true},
        {source: land + 'grotto-thorn.avif?v=9dcd8338', x: 3.9, y: 3.85, width: 4.1483, height: 3.8469,
            anchorX: 0.6702, anchorY: 0.9523, groundShadow: true},
        {source: land + 'south-grotto-maple.avif?v=d7f073e1', x: 11.56, y: 11.51, width: 4.177, height: 4.6077,
            anchorX: 0.4342, anchorY: 0.9466, groundShadow: true},
        {source: land + 'shrine-bank-maple.avif?v=43853aa0', x: 0.4, y: 8.63, width: 3.5742, height: 3,
            anchorX: 0.7023, anchorY: 0.891, groundShadow: true},
    ],
    borders: [
        {neighbor: 64, neighborOffset: [-52, 20],
            slices: [
                {source: land + 'from-64-1.avif?v=e1f7e58c', rect: [-43, 19, 14, 13], gutter: 4},
                {source: land + 'from-64-2.avif?v=13ce55b8', rect: [-29, 19, 19, 13], gutter: 4},
                {source: land + 'toward-64-1.avif?v=b1cf0e3f', rect: [-7, -1, 13, 16], gutter: 4},
                {source: land + 'toward-64-2.avif?v=84a6f1a1', rect: [-10, 15, 16, 17], gutter: 4},
            ],
        },
        {neighbor: 25, neighborOffset: [-8, 48],
            slices: [
                {source: land + 'from-25.avif?v=f7428055', rect: [-1, 13, 13, 21], gutter: 4},
                {source: land + 'toward-25.avif?v=6aa0d87c', rect: [-8, 34, 20, 20], gutter: 4},
            ],
        },
    ],
};
