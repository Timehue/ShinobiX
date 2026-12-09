import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/grand-esplanade/';

export const grandEsplanade: DistrictPainting = {
    sector: 50,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=f983eb8a',
    shadows: land + 'shadows.webp?v=c4eb663e',
    scenery: [
        {source: land + 'memorial.avif?v=45f3d947', x: 8.55, y: 2.78, width: 1.6938, height: 1.9952,
            anchorX: 0.4801, anchorY: 0.9545, groundShadow: true},
        {source: land + 'record-house-ruin.avif?v=bd9e70a4', x: 2.66, y: 8.62, width: 2.48, height: 2.37,
            anchorX: 0.5, anchorY: 0.985,
            restoration: {id: 'esplanade-record-house', restored: land + 'record-house-restored.avif?v=b289436a', weathered: land + 'record-house-weathered.avif?v=d41b5aab'}},
        {source: land + 'repair-yard-ruin.avif?v=1e5998a2', x: 9.37, y: 6.78, width: 2.43, height: 1.45,
            anchorX: 0.5, anchorY: 0.985,
            restoration: {id: 'esplanade-work-yard', restored: land + 'repair-yard-restored.avif?v=73a7afe3', weathered: land + 'repair-yard-weathered.avif?v=815961bb'}},
    ],
    borders: [
        {neighbor: 42, neighborOffset: [-28, 24],
            slices: [
                {source: land + 'from-42.avif?v=8e0a2591', rect: [-23, -1, 30, 26], gutter: 4},
                {source: land + 'toward-42.avif?v=ec56c0c2', rect: [-23, 25, 30, 11], gutter: 4},
            ],
        },
        {neighbor: 48, neighborOffset: [-4, -36],
            slices: [
                {source: land + 'from-48.avif?v=022c8bb9', rect: [-5, -31, 17, 21], gutter: 4},
                {source: land + 'toward-48.avif?v=df018ed8', rect: [-5, -10, 17, 17], gutter: 4},
            ],
        },
    ],
};
