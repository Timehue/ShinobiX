import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/milestone-vale/';

export const milestoneVale: DistrictPainting = {
    sector: 41,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=b3193580',
    shadows: land + 'shadows.webp?v=b1d6c016',
    scenery: [
        {source: land + 'distance-stone.avif?v=853caa82', x: 5.12, y: 5.45, width: 0.68, height: 2.08,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'roofed-well.avif?v=0b57670a', x: 7.33, y: 2.47, width: 2.04, height: 2.12,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'hay-stooks.avif?v=fde92c2e', x: 9.48, y: 9.6, width: 1.88, height: 1.92,
            anchorX: 0.5, anchorY: 0.96},
    ],
    borders: [
        {neighbor: 40, neighborOffset: [-32, -32],
            slices: [
                {source: land + 'from-40.avif?v=660752d6', rect: [-19, -34, 25, 5], gutter: 4},
                {source: land + 'toward-40.avif?v=e9635577', rect: [-19, -29, 26, 16], gutter: 4},
                {source: land + 'crossing-40-3.avif?v=f6c0f7c4', rect: [-8, -13, 15, 24], gutter: 4},
            ],
        },
    ],
};
