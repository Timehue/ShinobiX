import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/shrinefall-shelf/';

export const shrinefallShelf: DistrictPainting = {
    sector: 31,
    rect: [-3, -9, 18, 24],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=66efd5e5',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'rescue-shrine.avif?v=b4c4fe6e', x: 2.95, y: 8.8, width: 2.8134, height: 2.799,
            anchorX: 0.5281, anchorY: 0.9439, groundShadow: true, posts: [0.2864, 0.7698],
            workState: {
                base: 'frostveil-dormant-shrine-supply-v2',
                active: 'frostveil-supported-shrine-supply-v2',
                activeSource: land + 'rescue-shrine-supported.avif?v=9de72363',
                variants: {'frostveil-radiant-shrine-supply-v2': land + 'rescue-shrine-radiant.avif?v=f51983e2'},
            }},
        {source: land + 'rescue-lodge.avif?v=59f94a68', x: 9.1049, y: 8.82, width: 2.2333, height: 2.7833,
            anchorX: 0.5246, anchorY: 0.9533, groundShadow: true, posts: [0.191, 0.8581]},
        {source: land + 'supply-windbreak.avif?v=9ef38a7c', x: 6.42, y: 7.94, width: 0.8756, height: 0.89,
            anchorX: 0.4633, anchorY: 0.7928, groundShadow: true, posts: [0.0293, 0.8973]},
        {source: land + 'high-cedar-grove.avif?v=7bea366d', x: 8.0733, y: 2.89, width: 7.4785, height: 3.0431,
            anchorX: 0.4807, anchorY: 0.9403, groundShadow: true, posts: [0.2556, 0.5364, 0.6501]},
        {source: land + 'west-wind-cedar.avif?v=3ca18e59', x: 5.32, y: 3.86, width: 3.5455, height: 2.3397,
            anchorX: 0.6787, anchorY: 0.8952, groundShadow: true},
        {source: land + 'shelf-cedar.avif?v=ea9b6092', x: 7.5, y: 4.32, width: 2.3971, height: 2.799,
            anchorX: 0.518, anchorY: 0.9536, groundShadow: true},
        {source: land + 'lee-cedar.avif?v=d47537d4', x: 9.72, y: 4.34, width: 2.9856, height: 2.8708,
            anchorX: 0.4287, anchorY: 0.9618, groundShadow: true},
    ],
    borders: [
        {neighbor: 26, neighborOffset: [-36, -2],
            slices: [
                {source: land + 'from-26.avif?v=1a3eac3e', rect: [-20, -3, 9, 13], gutter: 4},
                {source: land + 'toward-26.avif?v=b01464f6', rect: [-11, -3, 13, 15], gutter: 4},
            ],
        },
    ],
};
