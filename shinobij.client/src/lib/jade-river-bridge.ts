import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/jade-river-bridge/';

export const jadeRiverBridge: DistrictPainting = {
    sector: 18,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=7f32712f',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'bridge-watch.avif?v=d652782f', x: 8.0333, y: 7.95, width: 2.5407, height: 2.6124,
            anchorX: 0.5122, anchorY: 0.9552, groundShadow: true},
        {source: land + 'upper-bank-rowan.avif?v=e3f15ad0', x: 6.65, y: 0.7767, width: 2.0957, height: 2.8565,
            anchorX: 0.5088, anchorY: 0.9654, groundShadow: true},
        {source: land + 'high-shale-broadleaf.avif?v=947e10c9', x: 9.3433, y: 0.62, width: 2.4545, height: 2.9426,
            anchorX: 0.5317, anchorY: 0.957, groundShadow: true},
        {source: land + 'east-bank-ash.avif?v=495653ab', x: 11.6867, y: 1.7467, width: 2.6268, height: 3.5742,
            anchorX: 0.531, anchorY: 0.9666, groundShadow: true},
        {source: land + 'south-bank-rowan.avif?v=0002b79c', x: 0.2867, y: 11.4533, width: 2.555, height: 2.8708,
            anchorX: 0.4942, anchorY: 0.9396, groundShadow: true},
        {source: land + 'downriver-ash.avif?v=08ac68b8', x: 11.8, y: 11.1467, width: 2.4689, height: 2.799,
            anchorX: 0.5062, anchorY: 0.9515, groundShadow: true},
    ],
    borders: [
        {neighbor: 23, neighborOffset: [12, 44],
            slices: [
                {source: land + 'from-23.avif?v=98ceceef', rect: [-1, 13, 13, 21], gutter: 4},
                {source: land + 'toward-23.avif?v=b2cf041b', rect: [-1, 34, 25, 16], gutter: 4},
            ],
        },
        {neighbor: 43, neighborOffset: [-32, -20],
            slices: [
                {source: land + 'from-43-1.avif?v=dfc972a2', rect: [-26, -21, 16, 26], gutter: 4},
                {source: land + 'from-43-2.avif?v=737b95df', rect: [-10, -1, 9, 6], gutter: 4},
                {source: land + 'toward-43-1.avif?v=214d39cc', rect: [-26, 5, 16, 7], gutter: 4},
                {source: land + 'toward-43-2.avif?v=79608517', rect: [-10, 5, 9, 7], gutter: 4},
            ],
        },
    ],
};
