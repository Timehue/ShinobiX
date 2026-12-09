import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/windmill-fields/';

export const windmillFields: DistrictPainting = {
    sector: 43,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=8c03afc6',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'grain-windmill.avif?v=558bf878', x: 8.26, y: 7.94, width: 3.5311, height: 5.0526,
            anchorX: 0.5262, anchorY: 0.9663, groundShadow: true, posts: [0.35, 0.67]},
        {source: land + 'farmhouse.avif?v=47a85691', x: 1.925, y: 8.39, width: 2.1388, height: 1.8517,
            anchorX: 0.5376, anchorY: 0.9961, groundShadow: true, posts: [0.1426, 0.9327]},
    ],
    borders: [
        {neighbor: 49, neighborOffset: [-40, -4],
            slices: [
                {source: land + 'from-49.avif?v=05fb52e0', rect: [-35, -5, 19, 17], gutter: 4},
                {source: land + 'toward-49.avif?v=4e13e2b0', rect: [-16, -5, 23, 17], gutter: 4},
            ],
        },
        {neighbor: 51, neighborOffset: [-24, -36],
            slices: [
                {source: land + 'from-51.avif?v=d8b887fa', rect: [-25, -31, 7, 38], gutter: 4},
                {source: land + 'toward-51.avif?v=10b2d9cc', rect: [-18, -31, 30, 38], gutter: 4},
            ],
        },
    ],
};
