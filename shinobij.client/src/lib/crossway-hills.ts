import type { DistrictPainting } from './painted-districts';
import { woodlandPlant } from './deepwood-scenery';

const land = '/sector-map/crossway-hills/';

export const crosswayHills: DistrictPainting = {
    sector: 37,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=6819f2f8',
    shadows: land + 'shadows.webp?v=d45fa8cd',
    scenery: [
        {source: '/sector-map/cliffside-deepwood/wayside-cairn-v1.webp?v=3b613f5e', x: 7.17, y: 5.61, width: 0.99, height: 0.82,
            anchorX: 0.5, anchorY: 0.94},
        woodlandPlant('huckleberry', 8.47, 2.52, 0.71),
        {source: land + 'hawthorn.avif?v=5d403416', x: 8.74, y: 4.77, width: 2.24, height: 1.72,
            anchorX: 0.755, anchorY: 0.973},
        {source: land + 'rowan.avif?v=53023912', x: 2.73, y: 0.74, width: 1.61, height: 1.83,
            anchorX: 0.203, anchorY: 0.976},
        {source: land + 'broom.avif?v=bdeae2a1', x: 7.42, y: 8.69, width: 1.45, height: 0.74,
            anchorX: 0.5, anchorY: 0.949},
        {source: land + 'blackthorn.avif?v=a1019862', x: 0.78, y: 11.11, width: 3.28, height: 1.79,
            anchorX: 0.204, anchorY: 0.973},
    ],
    borders: [
        {neighbor: 36, neighborOffset: [-28, -12],
            slices: [
                {source: land + 'from-36.avif?v=77b9fa67', rect: [-23, -13, 9, 25], gutter: 4},
                {source: land + 'toward-36.avif?v=e8683aaa', rect: [-14, -13, 21, 25], gutter: 4},
            ],
        },
    ],
};
