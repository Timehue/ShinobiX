import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/lantern-approach/';

export const lanternApproach: DistrictPainting = {
    sector: 56,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=692804f7',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'hollow-gate-shrine.avif?v=c55322f4', workState: {base: 'hollowgate-dormant-shrine-v1', active: 'hollowgate-supported-shrine-v1',
            activeSource: land + 'hollow-gate-shrine-supported.webp', variants: {'hollowgate-radiant-shrine-v1': land + 'hollow-gate-shrine-radiant.webp'}}, x: 2.965, y: 2.9, width: 2.5407, height: 2.4402,
            anchorX: 0.506, anchorY: 0.9061, groundShadow: true, posts: [0.1577, 0.8543]},
        {source: land + 'keepers-hut.avif?v=e5426ade', x: 3.59, y: 9.47, width: 2.3684, height: 2.067,
            anchorX: 0.6612, anchorY: 0.9496, groundShadow: true, posts: [0.4543, 0.8681]},
        {source: land + 'offering-stand.avif?v=2f6e587c', x: 2.7, y: 4.53, width: 0.9761, height: 0.89,
            anchorX: 0.5603, anchorY: 0.8321, groundShadow: true},
        {source: land + 'north-lantern-west.avif?v=d823b10f', x: 3.94, y: 0.63, width: 0.8182, height: 1.4498,
            anchorX: 0.1138, anchorY: 0.9692, groundShadow: true},
        {source: land + 'north-lantern-east.avif?v=00640138', x: 7.45, y: 0.66, width: 0.7895, height: 1.5359,
            anchorX: 0.5276, anchorY: 0.9531, groundShadow: true},
        {source: land + 'offering-lantern.avif?v=61a41b85', x: 3.87, y: 4.76, width: 0.7177, height: 1.4211,
            anchorX: 0.4322, anchorY: 0.9456, groundShadow: true},
        {source: land + 'bank-lantern.avif?v=ff02543e', x: 4.5, y: 5.7, width: 0.7608, height: 1.2201,
            anchorX: 0.5377, anchorY: 0.8835, groundShadow: true},
        {source: land + 'avenue-lantern.avif?v=a567db6e', x: 4.36, y: 7.43, width: 0.8182, height: 1.2344,
            anchorX: 0.5745, anchorY: 0.9142, groundShadow: true},
        {source: land + 'keepers-lantern.avif?v=46de5d29', x: 4.55, y: 8.83, width: 0.7321, height: 1.2919,
            anchorX: 0.5291, anchorY: 0.9462, groundShadow: true},
        {source: land + 'southern-lantern.avif?v=db28a056', x: 4.68, y: 10.71, width: 0.7033, height: 1.5646,
            anchorX: 0.5927, anchorY: 0.9645, groundShadow: true},
    ],
    borders: [
        {neighbor: 57, neighborOffset: [40, -44],
            slices: [
                {source: land + 'from-57.avif?v=6525f237', rect: [-1, -38, 11, 37], gutter: 4},
                {source: land + 'toward-57.avif?v=27f420cf', rect: [10, -38, 42, 37], gutter: 4},
            ],
        },
    ],
};
