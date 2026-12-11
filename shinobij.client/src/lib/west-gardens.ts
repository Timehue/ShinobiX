import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/west-gardens/';

export const westGardens: DistrictPainting = {
    sector: 47,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=dfb78d7c',
    shadows: land + 'shadows.webp?v=35628495',
    scenery: [
        {source: land + 'garden-wall.avif?v=f112b802', x: 0.18, y: 11.13, width: 11.7, height: 2.24,
            anchorX: 0, anchorY: 0.98, posts: [0.03, 0.2225, 0.5169, 0.72, 0.98]},
        {source: land + 'pavilion.avif?v=1619e4b7', x: 7.5, y: 3.92, width: 2.65, height: 2.24,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'orchard-apple.avif?v=0947bc7a', x: 0.65, y: 1.92, width: 1.88, height: 2.4,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'orchard-pear.avif?v=87e471d3', x: 1.72, y: 3.5, width: 1.65, height: 2.28,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'western-return.avif?v=bc13a1f4', x: 0.41, y: 11.21, width: 1.03, height: 5.28,
            anchorX: 0.5049, anchorY: 0.9924},
    ],
    borders: [
        {neighbor: 39, neighborOffset: [-32, 16],
            slices: [
                {source: land + 'from-39.avif?v=23113855', rect: [-27, -1, 9, 29], gutter: 4},
                {source: land + 'toward-39.avif?v=7461d8b3', rect: [-18, -1, 25, 29], gutter: 4},
            ],
            scenery: [
                {source: '/sector-map/crossway-hills/hawthorn.avif?v=5d403416', x: -22.25, y: 9.82, width: 2.17, height: 1.72,
                    anchorX: 0.755, anchorY: 0.973},
                {source: '/sector-map/crossway-hills/rowan.avif?v=53023912', x: -20.19, y: 2.68, width: 1.57, height: 1.81,
                    anchorX: 0.203, anchorY: 0.976},
                {source: land + 'apple-1.avif?v=09807ccd', x: -16.23, y: 8.23, width: 2.032, height: 2.04,
                    anchorX: 0.294, anchorY: 0.964},
                {source: land + 'apple-2.avif?v=2ae033ef', x: -12.98, y: 8.32, width: 2.481, height: 2.15,
                    anchorX: 0.498, anchorY: 0.964},
                {source: land + 'apple-3.avif?v=a992d9cd', x: -9.77, y: 8.19, width: 1.918, height: 2.08,
                    anchorX: 0.416, anchorY: 0.964},
                {source: land + 'apple-4.avif?v=72d01952', x: -6.44, y: 8.27, width: 2.199, height: 2.04,
                    anchorX: 0.39, anchorY: 0.964},
                {source: land + 'pear-1.avif?v=7381625c', x: -16.17, y: 10.42, width: 1.549, height: 2.32,
                    anchorX: 0.448, anchorY: 0.964},
                {source: land + 'pear-2.avif?v=70b09575', x: -12.88, y: 10.53, width: 2.046, height: 2.25,
                    anchorX: 0.336, anchorY: 0.964},
                {source: land + 'pear-3.avif?v=1daf3dde', x: -9.61, y: 10.4, width: 1.246, height: 2.24,
                    anchorX: 0.47, anchorY: 0.964},
                {source: land + 'pear-4.avif?v=bda2cd85', x: -6.42, y: 10.61, width: 2.339, height: 2,
                    anchorX: 0.188, anchorY: 0.964},
            ],
        },
    ],
};
