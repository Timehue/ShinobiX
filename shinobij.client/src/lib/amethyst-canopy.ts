import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/amethyst-canopy/';

export const amethystCanopy: DistrictPainting = {
    sector: 20,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=8e686a94',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'rootbound-guardian-tree.avif?v=48cbd535', x: 2.25, y: 4.86, width: 6.9187, height: 5.5694,
            anchorX: 0.4082, anchorY: 0.9525, groundShadow: true},
        {source: land + 'shuttered-boathouse.avif?v=8d368b4e', x: 7.33, y: 4.14, width: 1.7943, height: 1.8517,
            anchorX: 0.3813, anchorY: 0.8327, groundShadow: true},
        {source: land + 'amethyst-watch.avif?v=bfb6a78c', x: 7.88, y: 9.58, width: 2.9426, height: 3.2153,
            anchorX: 0.5072, anchorY: 0.9438, groundShadow: true},
        {source: land + 'fallen-giant.avif?v=9b463855', x: 4.1, y: 11.1, width: 5.9426, height: 3,
            anchorX: 0.9677, anchorY: 0.9249, groundShadow: true},
    ],
    borders: [
        {neighbor: 19, neighborOffset: [-28, 0],
            slices: [
                {source: land + 'from-19.avif?v=e0bf8488', rect: [-15, -1, 7, 13], gutter: 4},
                {source: land + 'toward-19.avif?v=a91e0e6d', rect: [-8, -1, 7, 13], gutter: 4},
            ],
        },
        {neighbor: 21, neighborOffset: [16, 16],
            slices: [
                {source: land + 'from-21.avif?v=62b12846', rect: [6, -1, 13, 16], gutter: 4},
                {source: land + 'toward-21.avif?v=0b5a2a35', rect: [6, 15, 15, 13], gutter: 4},
            ],
        },
    ],
};
