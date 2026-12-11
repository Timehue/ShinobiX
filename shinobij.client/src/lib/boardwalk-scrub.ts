import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/boardwalk-scrub/';

export const boardwalkScrub: DistrictPainting = {
    sector: 53,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=4080058b',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'wayside-cairn.avif?v=436556a4', x: 8.39, y: 2.72, width: 1.0335, height: 0.9187,
            anchorX: 0.5209, anchorY: 0.8671, groundShadow: true},
        {source: land + 'western-thorns.avif?v=06ced035', x: 1.89, y: 2.76, width: 5.0239, height: 3.244,
            anchorX: 0.5905, anchorY: 0.9658, groundShadow: true, posts: [0.473, 0.7079]},
        {source: land + 'north-thorns.avif?v=0621e4c3', x: 8.8, y: 1.63, width: 5.4258, height: 3.0718,
            anchorX: 0.4446, anchorY: 0.9138, groundShadow: true, posts: [0.2585, 0.6308]},
        {source: land + 'scrub-windbreak.avif?v=be8c9195', x: 1.905, y: 6.9, width: 6.2584, height: 4.0335,
            anchorX: 0.5315, anchorY: 0.8993, groundShadow: true, posts: [0.4444, 0.6185]},
        {source: land + 'lee-thorn.avif?v=54445dda', x: 9.35, y: 9.77, width: 3.6172, height: 2.9713,
            anchorX: 0.5095, anchorY: 0.9693, groundShadow: true},
    ],
    borders: [
        {neighbor: 5, neighborOffset: [-20, -40],
            slices: [
                {source: land + 'from-5.avif?v=2434e165', rect: [-10, -36, 19, 4], gutter: 4},
                {source: land + 'toward-5.avif?v=32288a67', rect: [-21, -32, 18, 12], gutter: 4},
                {source: land + 'crossing-5-3.avif?v=8c4a8988', rect: [-3, -32, 16, 16], gutter: 4},
                {source: land + 'crossing-5-4.avif?v=635f764d', rect: [-3, -16, 16, 15], gutter: 4},
            ],
        },
        {neighbor: 45, neighborOffset: [44, -24],
            slices: [
                {source: land + 'from-45.avif?v=690671fb', rect: [5, -25, 11, 37], gutter: 4},
                {source: land + 'toward-45.avif?v=de4a6c9e', rect: [16, -25, 35, 37], gutter: 4},
            ],
        },
    ],
};
