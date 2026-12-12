import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/frostfang-gates/';

export const frostfangGates: DistrictPainting = {
    sector: 26,
    rect: [-7, -7, 26, 26],
    opaqueInset: 3.25,
    shadowRect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=7eb70638',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'upper-houses.avif?v=7852e08a', x: 5.624, y: 3.7608, width: 3.6352, height: 1.4976,
            anchorX: 0.4824, anchorY: 0.8632, groundShadow: true, posts: [0.2993, 0.6796]},
        {source: land + 'signal-tower.avif?v=9489167d', x: 7.928, y: 3.5048, width: 1.216, height: 1.8048,
            anchorX: 0.5158, anchorY: 0.9574, groundShadow: true},
        {source: land + 'inner-court.avif?v=e55a587e', x: 6.4432, y: 5.3224, width: 4.8512, height: 2.5472,
            anchorX: 0.5066, anchorY: 0.9397, groundShadow: true, posts: [0.2823, 0.6438]},
        {source: land + 'windbreak.avif?v=8fa8aeed', x: 6.3792, y: 7.0504, width: 6.4256, height: 4.8256,
            anchorX: 0.502, anchorY: 0.939, groundShadow: true, posts: [0.1773, 0.7948]},
        {source: land + 'sled-shed.avif?v=a46f412a', x: 4.216, y: 7.4216, width: 1.4592, height: 1.088,
            anchorX: 0.4123, anchorY: 0.8353, groundShadow: true},
        {source: land + 'frostfang-gate.avif?v=10c86de0', x: 6.456, y: 7.716, width: 3.7376, height: 2.5728,
            anchorX: 0.5479, anchorY: 0.9552, groundShadow: true, posts: [0.3425, 0.7192]},
        {source: land + 'bank-brazier.avif?v=25e5a57b', x: 4.5232, y: 7.5496, width: 0.4096, height: 0.448,
            anchorX: 0.5313, anchorY: 0.6286, groundShadow: true},
        {source: land + 'court-brazier.avif?v=ec9a73d0', x: 5.2016, y: 8.0744, width: 0.5888, height: 0.4992,
            anchorX: 0.5217, anchorY: 0.6667, groundShadow: true},
    ],
    borders: [
        {neighbor: 35, neighborOffset: [-40, 18],
            slices: [
                {source: land + 'from-35-1.avif?v=b5d4b690', rect: [-34, -2, 11, 16], gutter: 4},
                {source: land + 'from-35-2.avif?v=84b63a5d', rect: [-27, 14, 4, 15], gutter: 4},
                {source: land + 'toward-35-1.avif?v=7f7f8d31', rect: [-23, -2, 19, 16], gutter: 4},
                {source: land + 'toward-35-2.avif?v=042900f2', rect: [-23, 14, 2, 12], gutter: 4},
            ],
        },
    ],
};
