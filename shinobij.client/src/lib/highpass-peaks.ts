import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/highpass-peaks/';

export const highpassPeaks: DistrictPainting = {
    sector: 29,
    rect: [-6, -6, 24, 24],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=ec7a6305',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'pressure-ice.avif?v=98e4f8e2', x: 4.5298, y: 1.67, width: 3.6667, height: 2.2667,
            anchorX: 0.5172, anchorY: 0.9574, groundShadow: true, posts: [0.2117, 0.5636, 0.7763]},
        {source: land + 'signal-lookout.avif?v=dbb6a4aa', x: 8.025, y: 2.85, width: 3.6833, height: 4,
            anchorX: 0.2602, anchorY: 0.8708, groundShadow: true, posts: [0.0389, 0.4814]},
        {source: land + 'east-saddle.avif?v=2a8c844a', x: 7.9433, y: 5.61, width: 2.311, height: 2.2823,
            anchorX: 0.5179, anchorY: 0.5964, groundShadow: true, posts: [0.1703, 0.5035, 0.88]},
        {source: land + 'far-shoulder.avif?v=9496a477', x: 9.35, y: 10.27, width: 2.1675, height: 2.3684,
            anchorX: 0.89, anchorY: 0.9483, groundShadow: true},
    ],
    borders: [
        {neighbor: 28, neighborOffset: [-32, -4],
            slices: [
                {source: land + 'from-28.avif?v=f1f507f1', rect: [-16, -5, 8, 13], gutter: 4},
                {source: land + 'toward-28.avif?v=802f381c', rect: [-8, -5, 4, 16], gutter: 4},
            ],
        },
        {neighbor: 30, neighborOffset: [-16, 20],
            slices: [
                {source: land + 'from-30.avif?v=12c01716', rect: [-18, 4, 18, 16], gutter: 4},
                {source: land + 'toward-30.avif?v=8f3372e4', rect: [0, 16, 9, 3], gutter: 4},
            ],
        },
    ],
};
