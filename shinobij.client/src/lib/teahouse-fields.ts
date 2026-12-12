import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/teahouse-fields/';

export const teahouseFields: DistrictPainting = {
    sector: 42,
    workPainting: 'midlands-herb-tea-stop-v2',
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=2433a26d',
    shadows: land + 'shadows.webp?v=cef12aba',
    scenery: [
        {source: land + 'fieldside-house.avif?v=46468cde', x: 2.15, y: 7.92, width: 3.35, height: 2.62,
            anchorX: 0.5, anchorY: 0.96},
    ],
    borders: [
        {neighbor: 41, neighborOffset: [-28, -28],
            slices: [
                {source: land + 'from-41.avif?v=a0b4b24f', rect: [-23, -29, 30, 13], gutter: 4},
                {source: land + 'toward-41.avif?v=3dfe2b0a', rect: [-23, -16, 30, 28], gutter: 4},
            ],
        },
    ],
};
