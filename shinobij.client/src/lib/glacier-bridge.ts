import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/glacier-bridge/';

export const glacierBridge: DistrictPainting = {
    sector: 35,
    rect: [-7, -9, 22, 24],
    shadowRect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=b3d0bdb8',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'southern-arch.avif?v=065ff89a', x: 2.5, y: 6.03, width: 3.7464, height: 1.134,
            anchorX: 0.3876, anchorY: 0.3176, groundShadow: true},
        {source: land + 'drift-pine.avif?v=db8a1e2b', x: 8.58, y: 2.13, width: 4.7225, height: 3.0431,
            anchorX: 0.3852, anchorY: 0.9405, groundShadow: true},
        {source: land + 'upper-cairn.avif?v=f46bc46c', x: 7.63, y: 2.86, width: 0.7464, height: 0.6459,
            anchorX: 0.5492, anchorY: 0.7166, groundShadow: true},
        {source: land + 'pass-cairn.avif?v=e6bc1a08', x: 8.52, y: 3.89, width: 1.1053, height: 0.7464,
            anchorX: 0.4618, anchorY: 0.9808, groundShadow: true},
        {source: land + 'drift-cairn.avif?v=ed7e3ec4', x: 9.24, y: 5.48, width: 0.9904, height: 0.6459,
            anchorX: 0.4307, anchorY: 0.8616, groundShadow: true},
        {source: land + 'lower-cairn.avif?v=f9e896ef', x: 9.27, y: 6.61, width: 1.3636, height: 0.9617,
            anchorX: 0.5033, anchorY: 0.9179, groundShadow: true},
        {source: land + 'snow-cairn.avif?v=cc4d6871', x: 8.27, y: 7.65, width: 1.1483, height: 0.9904,
            anchorX: 0.4768, anchorY: 0.7819, groundShadow: true},
    ],
    borders: [
        {neighbor: 34, neighborOffset: [28, 28],
            slices: [
                {source: land + 'from-34-1.avif?v=d257e30b', rect: [6, -1, 13, 28], gutter: 4},
                {source: land + 'toward-34-1.avif?v=acbb72e1', rect: [6, 27, 14, 13], gutter: 4},
                {source: land + 'toward-34-2.avif?v=3c96e147', rect: [20, 27, 7, 13], gutter: 4},
            ],
        },
    ],
};
