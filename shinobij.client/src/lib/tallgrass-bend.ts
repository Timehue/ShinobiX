import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/tallgrass-bend/';

export const tallgrassBend: DistrictPainting = {
    sector: 63,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=6c178493',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'wayside-cairn.avif?v=8fbf1522', x: 8.15, y: 3.91, width: 0.7608, height: 0.7033,
            anchorX: 0.5242, anchorY: 0.9265, groundShadow: true},
    ],
    borders: [
        {neighbor: 52, neighborOffset: [-40, -16],
            slices: [
                {source: land + 'from-52.avif?v=39dd2c91', rect: [-35, -18, 29, 29], gutter: 4},
                {source: land + 'toward-52.avif?v=fca31e90', rect: [-6, -18, 13, 29], gutter: 4},
            ],
        },
    ],
};
