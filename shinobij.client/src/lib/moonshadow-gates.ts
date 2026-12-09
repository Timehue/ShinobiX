import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/moonshadow-gates/';

export const moonshadowGates: DistrictPainting = {
    sector: 17,
    rect: [-3, -3, 18, 18],
    opaqueInset: 2.75,
    ground: land + 'ground.avif?v=5ecd830f',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'crescent-watch.avif?v=68b89c59', x: 6.2312, y: 4.548, width: 0.89, height: 1.4785,
            anchorX: 0.4695, anchorY: 0.9597, groundShadow: true},
        {source: land + 'upper-roofs.avif?v=bedeb4eb', x: 5.3996, y: 5.2585, width: 3.3445, height: 1.1053,
            anchorX: 0.2282, anchorY: 0.9395, groundShadow: true},
        {source: land + 'mid-court.avif?v=ff5271dd', x: 5.3468, y: 5.94, width: 3.8038, height: 1.134,
            anchorX: 0.2245, anchorY: 0.8965, groundShadow: true},
        {source: land + 'court-houses.avif?v=f65c4ac8', x: 5.4524, y: 6.81, width: 4.2919, height: 1.2488,
            anchorX: 0.2303, anchorY: 0.936, groundShadow: true},
        {source: land + 'viewing-deck.avif?v=5f305aa4', x: 3.8816, y: 6.955, width: 1.5359, height: 1.8086,
            anchorX: 0.5179, anchorY: 0.7185, groundShadow: true},
        {source: land + 'crescent-wall.avif?v=f34d3782', x: 6.6404, y: 7.6075, width: 6.2153, height: 2.9139,
            anchorX: 0.5788, anchorY: 0.9704, groundShadow: true, posts: [0.4068, 0.7508]},
        {source: land + 'moonshadow-gate.avif?v=a53d2d17', x: 6.68, y: 7.68, width: 2.8565, height: 2.2536,
            anchorX: 0.4843, anchorY: 0.9429, groundShadow: true, posts: [0.1864, 0.7903]},
        {source: land + 'moon-basin.avif?v=2db49966', x: 3.55, y: 7.68, width: 0.933, height: 0.6316,
            anchorX: 0.5279, anchorY: 0.7509, groundShadow: true},
        {source: land + 'lantern-west.avif?v=824e3e40', x: 5.17, y: 8.87, width: 0.6459, height: 1.4928,
            anchorX: 0.4928, anchorY: 0.9995, groundShadow: true},
        {source: land + 'lantern-east.avif?v=0cff6ab9', x: 8.34, y: 8.87, width: 0.6316, height: 1.4928,
            anchorX: 0.5005, anchorY: 0.9995, groundShadow: true},
    ],
    borders: [
        {neighbor: 23, neighborOffset: [-28, -28],
            slices: [
                {source: land + 'from-23-1.avif?v=5358a00f', rect: [-22, -29, 13, 28], gutter: 4},
                {source: land + 'toward-23-1.avif?v=16493c35', rect: [-22, -1, 14, 13], gutter: 4},
                {source: land + 'toward-23-2.avif?v=8fa77f13', rect: [-8, -1, 7, 13], gutter: 4},
            ],
        },
        {neighbor: 24, neighborOffset: [14, -44],
            slices: [
                {source: land + 'from-24.avif?v=f0505863', rect: [-1, -38, 26, 15], gutter: 4},
                {source: land + 'toward-24-1.avif?v=6fe2a61c', rect: [-1, -23, 13, 15], gutter: 4},
                {source: land + 'toward-24-2.avif?v=601ae42f', rect: [-1, -8, 13, 7], gutter: 4},
            ],
        },
        {neighbor: 25, neighborOffset: [-36, 20],
            slices: [
                {source: land + 'from-25-1.avif?v=282ed3e5', rect: [-7, -1, 5, 15], gutter: 4},
                {source: land + 'from-25-2.avif?v=b60adbda', rect: [-25, 14, 23, 17], gutter: 4},
                {source: land + 'toward-25-1.avif?v=defd16b7', rect: [-2, -1, 8, 15], gutter: 4},
                {source: land + 'toward-25-2.avif?v=f23954c8', rect: [-2, 14, 8, 17], gutter: 4},
            ],
        },
    ],
};
