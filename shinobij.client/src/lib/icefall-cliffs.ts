import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/icefall-cliffs/';

export const icefallCliffs: DistrictPainting = {
    sector: 34,
    rect: [-3, -3, 22, 18],
    shadowRect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=c33db9b5',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'icefall-face.avif?v=07aec650', x: 5.5933, y: 2.92, width: 8.067, height: 5.9282,
            anchorX: 0.5955, anchorY: 0.8824, groundShadow: true, posts: [0.4748, 0.5864, 0.7252]},
        {source: land + 'watch-ruin.avif?v=46c06190', x: 8.465, y: 7.49, width: 3.6746, height: 1.6794,
            anchorX: 0.5732, anchorY: 0.8787, groundShadow: true, posts: [0.3105, 0.8358]},
        {source: land + 'windward-pine.avif?v=5c8e5be2', x: 9.04, y: 5.72, width: 2.0239, height: 3.1292,
            anchorX: 0.4949, anchorY: 0.9656, groundShadow: true},
        {source: land + 'ledge-pine.avif?v=a9ce224c', x: 10.78, y: 6.86, width: 2.7129, height: 2.9569,
            anchorX: 0.4762, anchorY: 0.9559, groundShadow: true},
        {source: land + 'lower-pine.avif?v=782bd812', x: 0.33, y: 11.14, width: 2.9426, height: 3.6459,
            anchorX: 0.478, anchorY: 0.9767, groundShadow: true},
    ],
    borders: [
        {neighbor: 44, neighborOffset: [-28, 16],
            slices: [
                {source: land + 'from-44-1.avif?v=2506d0a6', rect: [-23, -2, 16, 22], gutter: 4},
                {source: land + 'from-44-2.avif?v=eaf45d29', rect: [-7, -2, 14, 22], gutter: 4},
                {source: land + 'toward-44-1.avif?v=3330ee41', rect: [-15, 20, 8, 8], gutter: 4},
                {source: land + 'toward-44-2.avif?v=55b99a98', rect: [-7, 20, 14, 8], gutter: 4},
                {source: land + 'icefall-thaw.avif?v=b204aa16', rect: [-13, 4, 22, 15]},
            ],
        },
    ],
};
