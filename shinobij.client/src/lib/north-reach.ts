import type { DistrictPainting } from './painted-districts';
import { woodlandPlant } from './deepwood-scenery';

const land = '/sector-map/north-reach/';

export const northReach: DistrictPainting = {
    sector: 36,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=3828645f',
    shadows: land + 'shadows.webp?v=67c8d3f1',
    scenery: [
        {source: land + 'stone-sheepfold.avif?v=f7eb70ba', x: 7.05, y: 4.72, width: 3, height: 1.27,
            anchorX: 0.5, anchorY: 0.95},
        {source: '/sector-map/heartwood/rootbound-ledge.webp?v=5', x: 9.5, y: 6.86, width: 1.26, height: 0.65,
            anchorX: 0.448, anchorY: 0.91},
        woodlandPlant('lean-cedar', 1.3, 0.65, 2.86),
        woodlandPlant('dome-cedar', 0.58, 9.34, 2.62),
        woodlandPlant('cedar-sapling', 11.67, 11.5, 1.37),
    ],
    borders: [
        {neighbor: 14, neighborOffset: [-24, -4],
            slices: [
                {source: land + 'gorgeview-side.avif?v=a7117f20', rect: [-15, -6, 11, 18], gutter: 4},
                {source: land + 'reach-side.avif?v=97e6da8b', rect: [-4, -6, 8, 18], gutter: 4},
            ],
            scenery: [
                woodlandPlant('grove-cedar', -11.54, -0.69, 3.02),
                woodlandPlant('cedar', -11.82, -2.25, 2.95),
                woodlandPlant('pillar-cedar', -7.48, -2.13, 2.92),
                woodlandPlant('wood-ferns', -7.86, -1.26, 0.62),
                woodlandPlant('storm-cedar', -6.44, 4.62, 2.63),
                woodlandPlant('huckleberry', -5.38, 4.28, 0.82),
                woodlandPlant('lean-cedar', -4.55, -2.1, 2.7),
                woodlandPlant('cedar-sapling', -0.58, 0.21, 1.4),
            ],
        },
    ],
};
