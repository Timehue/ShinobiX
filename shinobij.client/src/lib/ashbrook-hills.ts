import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/ashbrook-hills/';

export const ashbrookHills: DistrictPainting = {
    sector: 60,
    rect: [-7, -3, 22, 22],
    shadowRect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=95e73296',
    shadows: land + 'shadows.webp?v=1dad3562',
    scenery: [
        // The pack rests on the blocked shoulder of tile 89, beside the inspector on tile 78.
        {source:'/sector-map/waymarker-road/road-pack.avif?v=d1ead113', x:5.37, y:7.25, width:.9904, height:.5885, workPainting:'lavafront-road-gear-v1',
            anchorX:.5366, anchorY:.7341, groundShadow:true},
        {source: land + 'road-station-ruin.avif?v=52e0917a', x: 4, y: 6.72, width: 2.26, height: 2.18,
            anchorX: 0.5, anchorY: 0.985,
            restoration: {id: 'obsidian-waystation', restored: land + 'road-station-restored.avif?v=44b67ca7', weathered: land + 'road-station-weathered.avif?v=7b0631ea'}},
        {source: land + 'north-watch-ruin.avif?v=6530cb0c', x: 2.98, y: 2.72, width: 2.13, height: 2.25,
            anchorX: 0.5, anchorY: 0.985,
            restoration: {id: 'obsidian-north-watch', restored: land + 'north-watch-restored.avif?v=3317ae20', weathered: land + 'north-watch-weathered.avif?v=ebe0fcba'}},
        {source: land + 'charcoal-clamp.avif?v=a8b749bb', x: 11.48, y: 11.65, width: 2.0526, height: 1.3206,
            anchorX: 0.3411, anchorY: 0.8328, groundShadow: true},
    ],
    borders: [
        {neighbor: 58, neighborOffset: [-72, 8],
            slices: [
                {source: land + 'from-58-1.avif?v=fad0714a', rect: [-67, -2, 17, 21], gutter: 4},
                {source: land + 'from-58-2.avif?v=a6086eba', rect: [-52, -2, 19, 14], gutter: 4},
                {source: land + 'toward-58-1.avif?v=115e6bee', rect: [-35, -2, 22, 14], gutter: 4},
                {source: land + 'toward-58-2.avif?v=4628118b', rect: [-15, -2, 11, 14], gutter: 4},
            ],
        },
    ],
};
