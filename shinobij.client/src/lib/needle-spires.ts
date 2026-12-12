import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/needle-spires/';

export const needleSpires: DistrictPainting = {
    sector: 28,
    rect: [-6, -6, 24, 24],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=a8c3efc4',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'needle-spine.avif?v=08530797', x: 7.626, y: 4.66, width: 6.3732, height: 7.6938,
            anchorX: 0.4511, anchorY: 0.9956, groundShadow: true, posts: [0.141, 0.2932, 0.4172, 0.64, 0.7639]},
        {source: land + 'stove-shelter.avif?v=f28dee81', x: 5.5, y: 3.93, width: 1.7368, height: 2.0096,
            anchorX: 0.5634, anchorY: 0.9342, groundShadow: true, posts: [0.3043, 0.8225]},
        {source: land + 'lower-watch.avif?v=3db4fb49', x: 8.05, y: 9.81, width: 2.7129, height: 3.1148,
            anchorX: 0.5017, anchorY: 0.9513, groundShadow: true, posts: [0.181, 0.8224]},
        {source: land + 'shoe-ice.avif?v=7da15d93', x: 11.67, y: 10.77, width: 1.7656, height: 1.5789,
            anchorX: 0.4228, anchorY: 0.9392, groundShadow: true},
        {source: land + 'west-teeth.avif?v=111877c4', x: 0.54, y: 5.37, width: 2.3541, height: 2.7129,
            anchorX: 0.577, anchorY: 0.9635, groundShadow: true},
    ],
    borders: [
        {neighbor: 30, neighborOffset: [16, 24],
            slices: [
                {source: land + 'from-30.avif?v=9ca35a8a', rect: [2, 6, 17, 14], gutter: 4},
                {source: land + 'toward-30.avif?v=13d4f047', rect: [19, 6, 9, 14], gutter: 4},
            ],
        },
    ],
};
