import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/basalt-steps/';

export const basaltSteps: DistrictPainting = {
    sector: 68,
    rect: [-8, -3, 23, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=1973f433',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'step-garrison.avif?v=76b56ebc', x: 3.045, y: 7.86, width: 2.875, height: 2.5972,
            anchorX: 0.5664, anchorY: 0.9354, groundShadow: true, posts: [0.3838, 0.749]},
        {source: land + 'column-crown.avif?v=ed73214d', x: 8.915, y: 7.72, width: 3.2778, height: 1.9861,
            anchorX: 0.2961, anchorY: 0.7192, groundShadow: true, posts: [0.1481, 0.4441]},
        {source: land + 'ember-ledge.avif?v=54356697', x: 0.54, y: 8.78, width: 4.4306, height: 3.1667,
            anchorX: 0.4698, anchorY: 0.106, groundShadow: true},
    ],
    borders: [
        {neighbor: 67, neighborOffset: [12, 28],
            slices: [
                {source: land + 'from-67.avif?v=64185c97', rect: [2, 7, 23, 7], gutter: 4},
                {source: land + 'toward-67.avif?v=7a646d6d', rect: [2, 14, 23, 18], gutter: 4},
            ],
        },
    ],
};
