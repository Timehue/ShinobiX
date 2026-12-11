import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/magma-cistern/';

export const magmaCistern: DistrictPainting = {
    sector: 70,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=197ff715',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'sluice-ward.avif?v=43d44b16', x: 8.015, y: 3.87, width: 3.9167, height: 2.9861,
            anchorX: 0.4329, anchorY: 0.9658, groundShadow: true, posts: [0.3142, 0.5516]},
        {source: land + 'cistern-front.avif?v=10612676', x: 5.5, y: 9.81, width: 3.2361, height: 1.1389,
            anchorX: 0.4721, anchorY: 0.7112, groundShadow: true, posts: [0.1445, 0.7997]},
        {source: land + 'magma-vein.avif?v=ad80597e', x: 0.52, y: 1.86, width: 3.1528, height: 1.1944,
            anchorX: 0.5526, anchorY: 0.534, groundShadow: true},
    ],
    borders: [

    ],
};
