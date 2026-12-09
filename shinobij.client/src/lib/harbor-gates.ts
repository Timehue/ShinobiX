import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/harbor-gates/';

export const harborGates: DistrictPainting = {
    sector: 1,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=be40c909',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'stormveil-rear-wall.avif?v=ec3213b7', x: 6.3837, y: 4.425, width: 5.2967, height: 3.2727,
            anchorX: 0.441, anchorY: 0.4573, groundShadow: true},
        {source: land + 'stormveil-beacon.avif?v=a35a6c48', x: 6.7875, y: 4.8975, width: 0.9474, height: 2.2823,
            anchorX: 0.4525, anchorY: 0.9194, groundShadow: true},
        {source: land + 'stormveil-quayside.avif?v=31afd2e6', x: 5.3266, y: 6.0225, width: 1.7368, height: 1.6651,
            anchorX: 0.3065, anchorY: 0.9359, groundShadow: true},
        {source: land + 'stormveil-sail-loft.avif?v=28932bbd', x: 8.1263, y: 5.865, width: 1.9091, height: 2.2536,
            anchorX: 0.6326, anchorY: 0.6535, groundShadow: true},
        {source: land + 'stormveil-seawall-west.avif?v=065eb709', x: 5.3002, y: 7.7775, width: 1.9234, height: 2.7273,
            anchorX: 0.6735, anchorY: 0.9254, groundShadow: true},
        {source: land + 'stormveil-seawall-east.avif?v=6e173237', x: 7.9462, y: 7.755, width: 2.2105, height: 3.1722,
            anchorX: 0.3544, anchorY: 0.9152, groundShadow: true},
        {source: land + 'stormveil-gatehouse.avif?v=e1a2151e', x: 6.495, y: 7.9125, width: 2.4833, height: 2.3254,
            anchorX: 0.4074, anchorY: 0.9336, groundShadow: true, posts: [0.168, 0.6792]},
        {source: land + 'stormveil-founder.avif?v=244d3664', x: 5.4848, y: 8.745, width: 0.5024, height: 2.0096,
            anchorX: 0.4888, anchorY: 0.9017, groundShadow: true},
        {source: land + 'harbor-bell.avif?v=0e334676', x: 2.94, y: 3.165, width: 2.4976, height: 2.6411,
            anchorX: 0.4932, anchorY: 0.7853, groundShadow: true, posts: [0.1419, 0.8446]},
    ],
    borders: [
        {neighbor: 8, neighborOffset: [-4, -46],
            slices: [
                {source: land + 'from-8.avif?v=da791d82', rect: [-5, -41, 17, 22], gutter: 4},
                {source: land + 'toward-8.avif?v=c06a07e8', rect: [-5, -19, 17, 26], gutter: 4},
            ],
        },
    ],
};
