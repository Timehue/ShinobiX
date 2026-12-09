import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/obsidian-drill-yard/';

export const obsidianDrillYard: DistrictPainting = {
    sector: 72,
    rect: [-3, -3, 18, 18],
    shadowRect: [-3, -3, 18, 18],
    opaqueInset: 3,
    ground: land + 'ground.avif?v=62ffa496',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'yard-garrison.avif?v=3f0e87f3', x: 4.985, y: 3.82, width: 3.0417, height: 3.2222,
            anchorX: 0.3512, anchorY: 0.9657, groundShadow: true, posts: [0.1852, 0.5173]},
        {source: land + 'magma-heart.avif?v=5392a975', x: 0.57, y: 7.85, width: 4.1389, height: 2.0694,
            anchorX: 0.4968, anchorY: 0.4242, groundShadow: true},
        {source: land + 'practice-rails.avif?v=2cb7a73b', x: 9.19, y: 7.84, width: 1.5694, height: 0.8472,
            anchorX: 0.4131, anchorY: 0.7948, groundShadow: true, posts: [0.0053, 0.8209]},
        {source: land + 'straw-targets.avif?v=ea67371d', x: 8.98, y: 3.84, width: 1.5694, height: 1.1944,
            anchorX: 0.5713, anchorY: 0.9474, groundShadow: true, posts: [0.2336, 0.909]},
    ],
    borders: [
        {neighbor: 71, neighborOffset: [-18, 0],
            slices: [
                {source: land + 'from-71.avif?v=cc99b26c', rect: [-11, -3, 16, 16], gutter: 4},
            ],
        },
        {neighbor: 66, neighborOffset: [8, 28],
            slices: [
                {source: land + 'from-66.avif?v=6ff62cf4', rect: [-1, 6, 21, 10], gutter: 4},
                {source: land + 'toward-66.avif?v=af913800', rect: [0, 16, 20, 17], gutter: 4},
            ],
        },
    ],
};
