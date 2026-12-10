import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/north-gate-plaza/';

export const northGatePlaza: DistrictPainting = {
    sector: 46,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=88ef98c2',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'western-curtain.avif?v=65904a72', x: 1.4282, y: 11.4402, width: 5.9856, height: 2.0813,
            anchorX: 0.7398, anchorY: 0.9862, groundShadow: true, posts: [0.5276, 0.952]},
        {source: land + 'eastern-curtain.avif?v=1457f4dc', x: 9.8828, y: 11.4402, width: 6.9904, height: 2.0957,
            anchorX: 0.268, anchorY: 0.9932, groundShadow: true, posts: [0.037, 0.499]},
        {source: land + 'guard-room.avif?v=75f64412', x: 0.4306, y: 11.4976, width: 3.2297, height: 2.5981,
            anchorX: 0.6444, anchorY: 0.9779, groundShadow: true},
        {source: land + 'north-gate.avif?v=6d8c6276', x: 5.4761, y: 11.5263, width: 6.6316, height: 3.6459,
            anchorX: 0.5032, anchorY: 0.9764, groundShadow: true, posts: [0.1602, 0.8463]},
        {source: land + 'west-celestial-lion.avif?v=6d0691da', x: 2.2105, y: 11.8421, width: 1.8517, height: 2.1675,
            anchorX: 0.5349, anchorY: 0.9669, groundShadow: true},
        {source: land + 'east-celestial-lion.avif?v=09307065', x: 9.0144, y: 11.8421, width: 1.8947, height: 2.1244,
            anchorX: 0.4924, anchorY: 0.9797, groundShadow: true},
    ],
    borders: [
        {neighbor: 47, neighborOffset: [-32, 24],
            slices: [
                {source: land + 'from-47.avif?v=979065ee', rect: [-27, -1, 34, 9], gutter: 4},
                {source: land + 'toward-47.avif?v=1f8a33d1', rect: [-27, 8, 34, 28], gutter: 4},
            ],
        },
    ],
};
