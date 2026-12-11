import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/knife-edge-summit/';

export const knifeEdgeSummit: DistrictPainting = {
    sector: 32,
    rect: [-6, -6, 24, 24],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=5f231918',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'crest-redoubt.avif?v=1970bdf7', x: 8.025, y: 5.84, width: 2.3, height: 2.8833,
            anchorX: 0.5326, anchorY: 0.9329, groundShadow: true, posts: [0.1652, 0.9]},
        {source: land + 'schist-arch.avif?v=6048a49a', x: 8.2733, y: 8.79, width: 2.75, height: 1.9333,
            anchorX: 0.4812, anchorY: 0.9172, groundShadow: true, posts: [0.1454, 0.5382, 0.76]},
        {source: land + 'rime-seam.avif?v=51c53362', x: 4.92, y: 4.75, width: 2.6699, height: 2.9856,
            anchorX: 0.5847, anchorY: 0.8602, groundShadow: true, posts: [0.3225, 0.8469]},
        {source: land + 'summit-east-lip.avif?v=11121586', x: 11.46, y: 8.66, width: 2.0383, height: 4.7512,
            anchorX: 0.1154, anchorY: 0.8801, groundShadow: true},
    ],
    borders: [
        {neighbor: 27, neighborOffset: [16, 36],
            slices: [
                {source: land + 'from-27.avif?v=be7189e7', rect: [-1, 16, 28, 16], gutter: 4},
                {source: land + 'toward-27.avif?v=7eb6e1f3', rect: [-1, 32, 29, 10], gutter: 4},
            ],
        },
        {neighbor: 29, neighborOffset: [-16, -28],
            slices: [
                {source: land + 'from-29-1.avif?v=2cc0bc8b', rect: [-15, -22, 20, 14], gutter: 4},
                {source: land + 'from-29-2.avif?v=3cff75bb', rect: [-1, -8, 6, 4], gutter: 4},
                {source: land + 'toward-29-1.avif?v=ecf0bef5', rect: [5, -22, 7, 14], gutter: 4},
                {source: land + 'toward-29-2.avif?v=5212a3c3', rect: [5, -8, 7, 4], gutter: 4},
            ],
        },
        {neighbor: 30, neighborOffset: [-32, -8],
            slices: [
                {source: land + 'from-30.avif?v=592308e6', rect: [-16, -9, 10, 17], gutter: 4},
                {source: land + 'toward-30.avif?v=43901b6c', rect: [-6, -9, 11, 19], gutter: 4},
            ],
        },
    ],
};
