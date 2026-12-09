import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/western-eaves/';

export const westernEaves: DistrictPainting = {
    sector: 19,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=cfe7f340',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'leaning-violet-eave.avif?v=976a43af', x: 4.0333, y: 6.6667, width: 6.9761, height: 5.4402,
            anchorX: 0.428, anchorY: 0.9035, groundShadow: true},
        {source: land + 'eaves-watch.avif?v=2fd22348', x: 7.9667, y: 8.7667, width: 3.0718, height: 3,
            anchorX: 0.5561, anchorY: 0.9653, groundShadow: true},
        {source: land + 'roadside-timber.avif?v=2071237c', x: 5.3667, y: 7.6667, width: 0.7751, height: 0.8612,
            anchorX: 0.6088, anchorY: 1.0519, groundShadow: true},
        {source: land + 'woodcutters-lantern.avif?v=afb7edfc', x: 5.3667, y: 6.9333, width: 0.4019, height: 1.3206,
            anchorX: 0.1385, anchorY: 0.9894, groundShadow: true},
        {source: land + 'south-meadow-tree.avif?v=4f6ff35d', x: 0.5, y: 11.5, width: 3.488, height: 3.8469,
            anchorX: 0.596, anchorY: 0.9447, groundShadow: true},
        {source: land + 'eastern-broadleaf.avif?v=8293e6c6', x: 11.3333, y: 10.7667, width: 3.3014, height: 2.8565,
            anchorX: 0.5111, anchorY: 0.9351, groundShadow: true},
    ],
    borders: [
        {neighbor: 18, neighborOffset: [-28, 20],
            slices: [
                {source: land + 'from-18-1.avif?v=42a192f5', rect: [-15, 19, 7, 4], gutter: 4},
                {source: land + 'from-18-2.avif?v=d115b81c', rect: [-8, -1, 14, 24], gutter: 4},
                {source: land + 'toward-18-1.avif?v=7ca667aa', rect: [-15, 23, 7, 9], gutter: 4},
                {source: land + 'toward-18-2.avif?v=b6a1a757', rect: [-8, 23, 14, 9], gutter: 4},
            ],
        },
    ],
};
