import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/harbor-gates/';

export const harborGates: DistrictPainting = {
    sector: 1,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=7fac6a4a',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'stormveil-rear-wall.avif?v=1eafac22', x: 6.5635, y: 5.2958, width: 5.8362, height: 2.3838,
            anchorX: 0.5211, anchorY: 0.4943, groundShadow: true},
        {source: land + 'stormveil-beacon.avif?v=43318f6a', x: 6.6731, y: 5.8986, width: 0.7809, height: 2.0139,
            anchorX: 0.4737, anchorY: 0.9728, groundShadow: true},
        {source: land + 'stormveil-quayside.avif?v=ffc5fcec', x: 4.9195, y: 6.5425, width: 2.2194, height: 1.2604,
            anchorX: 0.3272, anchorY: 0.9674, groundShadow: true},
        {source: land + 'stormveil-sail-loft.avif?v=368481a7', x: 8.0157, y: 6.337, width: 2.0824, height: 1.6851,
            anchorX: 0.6316, anchorY: 0.6504, groundShadow: true},
        {source: land + 'stormveil-seawall-west.avif?v=63468f4e', x: 5.0976, y: 7.7755, width: 2.7674, height: 2.2468,
            anchorX: 0.7228, anchorY: 0.9329, groundShadow: true},
        {source: land + 'stormveil-seawall-east.avif?v=2f3abac3', x: 7.6321, y: 7.8029, width: 2.3564, height: 2.4386,
            anchorX: 0.2733, anchorY: 0.9382, groundShadow: true},
        {source: land + 'stormveil-gatehouse.avif?v=d4661f13', x: 6.495, y: 7.9125, width: 2.6578, height: 1.6714,
            anchorX: 0.5309, anchorY: 0.9344, groundShadow: true, posts: [0.3247, 0.732]},
        {source: land + 'stormveil-founder.avif?v=919bfb5e', x: 5.262, y: 8.6523, width: 0.6576, height: 1.6166,
            anchorX: 0.625, anchorY: 0.9237, groundShadow: true},
        {source: land + 'harbor-bell.avif?v=0e334676', x: 2.94, y: 3.165, width: 2.4976, height: 2.6411,
            anchorX: 0.4932, anchorY: 0.7853, groundShadow: true, posts: [0.1419, 0.8446]},
    ],
    borders: [
        {neighbor: 8, neighborOffset: [-4, -46],
            slices: [
                {source: land + 'from-8.avif?v=490aebc7', rect: [-5, -41, 17, 22], gutter: 4},
                {source: land + 'toward-8.avif?v=c462ae21', rect: [-5, -19, 17, 26], gutter: 4},
                {source: land + 'harbor-heath.avif?v=417d71e0', rect: [-8, -8, 28, 28]},
            ],
        },
    ],
};
