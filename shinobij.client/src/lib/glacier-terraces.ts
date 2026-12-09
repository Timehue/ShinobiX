import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/glacier-terraces/';

export const glacierTerraces: DistrictPainting = {
    sector: 30,
    rect: [-6, -6, 24, 24],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=65dc70fc',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'terrace-casemate.avif?v=8ba890ed', x: 8.0251, y: 3.93, width: 2.1167, height: 2.45,
            anchorX: 0.5001, anchorY: 0.9238, groundShadow: true, posts: [0.0914, 0.9088]},
        {source: land + 'snow-larch.avif?v=7473bb88', x: 3.24, y: 2.07, width: 2.2392, height: 1.7799,
            anchorX: 0.4533, anchorY: 0.9856, groundShadow: true},
        {source: land + 'lee-fir.avif?v=fe130fc8', x: 8.56, y: 6.73, width: 2.067, height: 1.6364,
            anchorX: 0.5163, anchorY: 0.9637, groundShadow: true},
        {source: land + 'young-fir.avif?v=0d2517c1', x: 9.83, y: 6.96, width: 1.177, height: 1.1483,
            anchorX: 0.4369, anchorY: 0.911, groundShadow: true},
        {source: land + 'rime-outcrop.avif?v=7cbb9fbf', x: 5.25, y: 6.72, width: 2.3397, height: 1.2775,
            anchorX: 0.3972, anchorY: 0.7097, groundShadow: true, posts: [0.1878, 0.6067]},
        {source: land + 'hollow-vein.avif?v=724abc5c', x: 0.56, y: 10.64, width: 1.7799, height: 1.2488,
            anchorX: 0.4759, anchorY: 0.7385, groundShadow: true},
    ],
    borders: [],
};
