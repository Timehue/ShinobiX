import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/north-docks/';

export const northDocks: DistrictPainting = {
    sector: 2,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=bfd14234',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'net-loft.avif?v=188d24a5', x: 4.1, y: 7.64, width: 2.6986, height: 2.4545,
            anchorX: 0.4715, anchorY: 0.9664, groundShadow: true},
        {source: land + 'cargo-stack.avif?v=dbbd43ca', x: 1.68, y: 7.22, width: 1.0909, height: 0.6459,
            anchorX: 0.1453, anchorY: 0.7776, groundShadow: true},
        {source: land + 'inshore-boat.avif?v=f1355aef', x: 1.02, y: 9.62, width: 1.4211, height: 1.7799,
            anchorX: 0.4956, anchorY: 0.7032, groundShadow: true},
        {source: land + 'freight-skiff.avif?v=95a11d94', x: 2.89, y: 11.43, width: 2.0239, height: 0.8469,
            anchorX: 0.5343, anchorY: 0.8185, groundShadow: true},
    ],
    borders: [
        {neighbor: 62, neighborOffset: [4, -56],
            slices: [
                {source: land + 'from-62.avif?v=c2075aef', rect: [-3, -49, 19, 16], gutter: 4},
                {source: land + 'toward-62.avif?v=14633bce', rect: [-3, -33, 16, 16], gutter: 4},
                {source: land + 'crossing-62-3.avif?v=436d2e52', rect: [-3, -17, 16, 16], gutter: 4},
            ],
        },
        {neighbor: 3, neighborOffset: [20, -12],
            slices: [
                {source: land + 'from-3.avif?v=0c80de83', rect: [5, -13, 22, 9], gutter: 4},
                {source: land + 'toward-3.avif?v=c8e991f0', rect: [5, -4, 22, 16], gutter: 4},
            ],
        },
    ],
};
