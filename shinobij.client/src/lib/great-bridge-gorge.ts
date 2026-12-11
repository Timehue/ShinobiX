import type { DistrictPainting } from './painted-districts';
import { woodlandPlant } from './deepwood-scenery';

const land = '/sector-map/great-bridge-gorge/';

export const greatBridgeGorge: DistrictPainting = {
    sector: 38,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=86877954',
    shadows: land + 'shadows.webp?v=62e6183e',
    scenery: [
        {source: land + 'broken-storm-dragon.avif?v=c0761873', x: 3.77, y: 0.9, width: 1.49, height: 1.27,
            anchorX: 0.49, anchorY: 0.92},
        {source: '/sector-map/heartwood/rootbound-ledge.webp?v=5', x: 11.55, y: 4.84, width: 1.53, height: 0.78,
            anchorX: 0.448, anchorY: 0.91},
        {source: land + 'bridge-parapet.avif?v=3427a8ef', x: 2.5, y: 6.02, width: 6.0595, height: 0.8095,
            anchorX: 0.5344, anchorY: 0.5835, groundShadow: true},
        {source: land + 'signal-tower.avif?v=cdad9c01', x: 8.72, y: 3.82, width: 2.16, height: 2.74,
            anchorX: 0.5, anchorY: 0.963,
            restoration: {id: 'gorgewatch', restored: land + 'signal-tower-restored.avif?v=e5f3d18d', weathered: land + 'signal-tower-weathered.avif?v=ec549496'}},
    ],
    borders: [
        {neighbor: 16, neighborOffset: [-36, -12],
            slices: [
                {source: land + 'from-16.avif?v=18486edd', rect: [-31, -13, 13, 25], gutter: 4},
                {source: land + 'toward-16.avif?v=1bc9eb46', rect: [-18, -13, 25, 25], gutter: 4},
            ],
            scenery: [
                woodlandPlant('grove-cedar', -24.75, -0.38, 3.45),
                woodlandPlant('cedar', -26.45, 0.66, 3.24),
                woodlandPlant('storm-cedar', -20.52, 2.34, 2.98),
                woodlandPlant('wood-ferns', -19.48, 2.52, 0.67),
                woodlandPlant('pillar-cedar', -22.43, 8.32, 3.3),
                woodlandPlant('dome-cedar', -18.42, 8.77, 2.9),
                woodlandPlant('huckleberry', -20.11, 8.8, 0.8),
                woodlandPlant('lean-cedar', -15.15, 2.3, 2.76),
                woodlandPlant('cedar-sapling', -12.37, 8.5, 1.43),
            ],
        },
        {neighbor: 36, neighborOffset: [12, -40],
            slices: [
                {source: land + 'from-36.avif?v=2a9ed1c3', rect: [-1, -35, 25, 27], gutter: 4},
                {source: land + 'toward-36.avif?v=623fcac4', rect: [-1, -8, 25, 15], gutter: 4},
            ],
        },
    ],
};
