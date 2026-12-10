import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/hollow-temple/';

export const hollowTemple: DistrictPainting = {
    sector: 57,
    opaqueInset: 4.5,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=14d51fd4',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'hollow-temple.avif?v=e87d7b54', x: 5.395, y: 0.81, width: 4.378, height: 2.8708,
            anchorX: 0.452, anchorY: 0.9922, groundShadow: true, posts: [0.0146, 0.8894]},
        {source: land + 'hound-west.avif?v=a7a83515', x: 3.49, y: 2.62, width: 1.5646, height: 2.0096,
            anchorX: 0.4508, anchorY: 0.968, groundShadow: true},
        {source: land + 'hound-east.avif?v=62cc9b53', x: 7.52, y: 2.64, width: 1.9522, height: 2.0526,
            anchorX: 0.4404, anchorY: 0.9575, groundShadow: true},
        {source: land + 'west-lantern.avif?v=45e893f5', x: 2.58, y: 3.35, width: 0.7033, height: 1.4498,
            anchorX: 0.6478, anchorY: 0.9642, groundShadow: true},
        {source: land + 'east-lantern.avif?v=8c30f859', x: 9.42, y: 4.41, width: 0.6172, height: 1.6077,
            anchorX: 0.3316, anchorY: 0.9753, groundShadow: true},
        {source: land + 'way-lantern.avif?v=5c54f4b9', x: 8.42, y: 5.55, width: 0.7177, height: 1.4785,
            anchorX: 0.3719, anchorY: 0.783, groundShadow: true},
        {source: land + 'south-lantern.avif?v=df03912d', x: 3.5, y: 6.59, width: 0.5598, height: 1.1053,
            anchorX: 0.2778, anchorY: 0.9364, groundShadow: true},
    ],
    borders: [
        {neighbor: 55, neighborOffset: [-32, -4],
            slices: [
                {source: land + 'from-55.avif?v=fef40cfa', rect: [-27, -5, 19, 17], gutter: 4},
                {source: land + 'toward-55.avif?v=9e2bfceb', rect: [-8, -5, 15, 17], gutter: 4},
            ],
        },
    ],
};
