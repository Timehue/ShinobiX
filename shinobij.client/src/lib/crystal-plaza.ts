import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/crystal-plaza/';

export const crystalPlaza: DistrictPainting = {
    sector: 24,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=fc374cf2',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'standing-amethyst.avif?v=a65f9ce9', x: 4.66, y: 4.77, width: 3.6172, height: 3.1579,
            anchorX: 0.6811, anchorY: 0.9878, groundShadow: true},
        {source: land + 'plaza-watch.avif?v=8fa3d71c', x: 9.45, y: 9.83, width: 2.7416, height: 2.9856,
            anchorX: 0.6825, anchorY: 0.9655, groundShadow: true},
        {source: land + 'west-lantern.avif?v=f5533621', x: 5.3, y: 5.13, width: 0.5885, height: 0.9474,
            anchorX: 0.3715, anchorY: 0.7029, groundShadow: true},
        {source: land + 'south-lantern.avif?v=e69185fc', x: 6.55, y: 7.47, width: 0.4737, height: 0.9043,
            anchorX: 0.5854, anchorY: 1.1017, groundShadow: true},
    ],
    borders: [
        {neighbor: 21, neighborOffset: [18, -32],
            slices: [
                {source: land + 'from-21-1.avif?v=2e9b0d44', rect: [-2, -26, 16, 7], gutter: 4},
                {source: land + 'from-21-2.avif?v=e000fe48', rect: [14, -26, 15, 7], gutter: 4},
                {source: land + 'toward-21-1.avif?v=dcac4000', rect: [-2, -19, 16, 23], gutter: 4},
                {source: land + 'toward-21-2.avif?v=1a429828', rect: [14, -19, 15, 6], gutter: 4},
            ],
        },
    ],
};
