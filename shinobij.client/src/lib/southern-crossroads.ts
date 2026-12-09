import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/southern-crossroads/';

export const southernCrossroads: DistrictPainting = {
    sector: 45,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=4611ddb8',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'roadside-inn.avif?v=20af5aa0', x: 8.51, y: 5.77, width: 3.8612, height: 3.1435,
            anchorX: 0.4716, anchorY: 0.9771, groundShadow: true, posts: [0.1375, 0.8057]},
        {source: land + 'covered-well.avif?v=9800bffd', x: 6.49, y: 9.83, width: 1.2488, height: 1.7799,
            anchorX: 0.4728, anchorY: 0.926, groundShadow: true},
    ],
    borders: [
        {neighbor: 42, neighborOffset: [-4, -36],
            slices: [
                {source: land + 'from-42.avif?v=969788d5', rect: [-5, -31, 17, 21], gutter: 4},
                {source: land + 'toward-42.avif?v=96cc152a', rect: [-5, -10, 17, 17], gutter: 4},
            ],
        },
    ],
};
