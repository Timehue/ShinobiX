import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/reedmarsh-boardwalk/';

export const reedmarshBoardwalk: DistrictPainting = {
    sector: 5,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=576ea160',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'reed-lookout.avif?v=83c1d87c', x: 2.01, y: 2.92, width: 2.9569, height: 3.9617,
            anchorX: 0.5244, anchorY: 0.9871, groundShadow: true, posts: [0.2031, 0.8457]},
        {source: land + 'landing-cairn.avif?v=bee62c9c', x: 3.52, y: 9.88, width: 0.9904, height: 0.9474,
            anchorX: 0.5685, anchorY: 0.5653, groundShadow: true},
    ],
    borders: [
        {neighbor: 6, neighborOffset: [-28, 4],
            slices: [
                {source: land + 'from-6.avif?v=c12b978b', rect: [-23, -1, 13, 17], gutter: 4},
                {source: land + 'toward-6.avif?v=98c74bb4', rect: [-10, -1, 17, 17], gutter: 4},
            ],
        },
    ],
};
