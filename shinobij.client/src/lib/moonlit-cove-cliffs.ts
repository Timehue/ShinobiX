import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/moonlit-cove-cliffs/';

export const moonlitCoveCliffs: DistrictPainting = {
    sector: 22,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=f8abfe66',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'windward-cherry.avif?v=0346dab4', x: 0.66, y: 1.23, width: 6.3445, height: 3.7751,
            anchorX: 0.3846, anchorY: 0.9304, groundShadow: true},
        {source: land + 'cove-watch.avif?v=6fb9a097', x: 9.3, y: 7.91, width: 2.6411, height: 2.8995,
            anchorX: 0.5266, anchorY: 0.9409, groundShadow: true},
        {source: land + 'cove-rail.avif?v=7eff1067', x: 3.72, y: 6.24, width: 2.1244, height: 0.8038,
            anchorX: 0.3389, anchorY: 0.995, groundShadow: true, arrivalMargin: 1},
    ],
    borders: [
        {neighbor: 21, neighborOffset: [0, -48],
            slices: [
                {source: land + 'from-21.avif?v=19e0da12', rect: [-1, -38, 13, 20], gutter: 4},
                {source: land + 'toward-21.avif?v=fd558bdb', rect: [-1, -18, 13, 18], gutter: 4},
            ],
        },
        {neighbor: 24, neighborOffset: [-18, -16],
            slices: [
                {source: land + 'from-24.avif?v=ccc8b49f', rect: [-11, -17, 17, 12], gutter: 4},
                {source: land + 'toward-24.avif?v=227f6192', rect: [-10, -5, 16, 17], gutter: 4},
            ],
        },
    ],
};
