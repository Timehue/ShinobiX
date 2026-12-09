import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/frostfang-gates/';

export const frostfangGates: DistrictPainting = {
    sector: 26,
    rect: [-7, -7, 26, 26],
    opaqueInset: 3.25,
    shadowRect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=41f3aea8',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'upper-houses.avif?v=8eac9cd3', x: 5.485, y: 4.45, width: 3.933, height: 1.9809,
            anchorX: 0.453, anchorY: 0.8552, groundShadow: true, posts: [0.2737, 0.6323]},
        {source: land + 'signal-tower.avif?v=25d9c080', x: 7.2169, y: 4.2964, width: 1.7799, height: 2.7129,
            anchorX: 0.1272, anchorY: 0.9646, groundShadow: true},
        {source: land + 'inner-court.avif?v=e43196d9', x: 6.5233, y: 5.67, width: 3.933, height: 2.2249,
            anchorX: 0.6951, anchorY: 0.9485, groundShadow: true, posts: [0.3942, 0.7578, 0.9333]},
        {source: land + 'windbreak.avif?v=70bb92b0', x: 5.895, y: 7.55, width: 5.8421, height: 4.4211,
            anchorX: 0.5103, anchorY: 1.0584, groundShadow: true, posts: [0.0456, 0.975]},
        {source: land + 'sled-shed.avif?v=c0ffbf71', x: 4.3124, y: 7.3904, width: 1.622, height: 1.1627,
            anchorX: 0.3578, anchorY: 0.8008, groundShadow: true},
        {source: land + 'frostfang-gate.avif?v=cef12633', x: 6.4562, y: 7.7157, width: 3.3014, height: 2.2967,
            anchorX: 0.5469, anchorY: 0.9158, groundShadow: true, posts: [0.307, 0.7868]},
        {source: land + 'bank-brazier.avif?v=c7906336', x: 4.5138, y: 7.5383, width: 0.689, height: 0.5455,
            anchorX: 0.4888, anchorY: 0.6096, groundShadow: true},
        {source: land + 'court-brazier.avif?v=26afd17a', x: 5.0756, y: 8.3036, width: 0.7033, height: 0.8038,
            anchorX: 0.502, anchorY: 0.6515, groundShadow: true},
    ],
    borders: [
        {neighbor: 35, neighborOffset: [-40, 18],
            slices: [
                {source: land + 'from-35-1.avif?v=2be187a0', rect: [-34, -2, 11, 16], gutter: 4},
                {source: land + 'from-35-2.avif?v=c7bbe3ac', rect: [-27, 14, 4, 15], gutter: 4},
                {source: land + 'toward-35-1.avif?v=00fd8aad', rect: [-23, -2, 19, 16], gutter: 4},
                {source: land + 'toward-35-2.avif?v=922b2293', rect: [-23, 14, 2, 12], gutter: 4},
            ],
        },
    ],
};
